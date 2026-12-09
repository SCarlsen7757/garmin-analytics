using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class Analytics(AppDb db, TimeProvider time)
{
    // Calendar days, weeks and clock times follow the deployment's TZ, Copenhagen when unset.
    public static readonly TimeZoneInfo Zone = ResolveZone(Environment.GetEnvironmentVariable("TZ"));
    public static string ZoneId => IanaId(Zone);
    public static TimeZoneInfo ResolveZone(string? tz)
    {
        var id = string.IsNullOrWhiteSpace(tz) ? "Europe/Copenhagen" : tz.Trim().TrimStart(':');
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(id);
        }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            throw new InvalidOperationException($"TZ '{tz}' is not a known time zone. Use an IANA name such as Europe/Copenhagen.", e);
        }
    }
    // Browsers format with IANA names, so convert Windows ids (e.g. on a Windows dev machine).
    public static string IanaId(TimeZoneInfo zone) => zone.HasIanaId ? zone.Id : TimeZoneInfo.TryConvertWindowsIdToIanaId(zone.Id, out var iana) ? iana : "UTC";
    public DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(time.GetUtcNow(), Zone).DateTime);
    public async Task<SeriesResponse> Series(string ids, DateOnly from, DateOnly to, string bucket, string comparison, CancellationToken ct)
    {
        if (from > to || from < new DateOnly(2000, 1, 1) || to > Today.AddDays(1))
            throw new ArgumentException("Invalid date range (2000 onwards, through today).");
        var definitions = ids.Split(',').Distinct().Select(Metrics.Get).ToList();
        if (definitions.Count is < 1 or > 2)
            throw new ArgumentException("Select one or two metrics.");
        _ = Metrics.Bucket(from, bucket);
        var compare = Metrics.Comparison(from, to, comparison);
        var earliest = compare?.From ?? from;
        var readings = await db.Metrics.AsNoTracking().Where(x => x.Date >= earliest && x.Date <= to).ToListAsync(ct);
        var runs = await db.Runs.AsNoTracking().Where(x => x.Date >= earliest && x.Date <= to).ToListAsync(ct);
        return new(from, to, bucket, compare?.From, compare?.To, definitions.Select(m => new MetricSeries(m,
            Metrics.Aggregate(m, from, to, bucket, readings, runs),
            compare is { } c ? Metrics.Aggregate(m, c.From, c.To, bucket, readings, runs) : [])).ToList());
    }
    public async Task<Overview> Overview(CancellationToken ct)
    {
        var today = Today;
        var start = today.AddDays(-6);
        var recent = await db.Metrics.AsNoTracking().Where(x => x.Date >= today.AddDays(-30) && x.Date <= today).ToListAsync(ct);
        var runs = await db.Runs.AsNoTracking().Where(x => x.Date >= start && x.Date <= today).ToListAsync(ct);
        var dates = await db.Metrics.Select(x => (DateOnly?)x.Date).MinAsync(ct);
        var runDate = await db.Runs.Select(x => (DateOnly?)x.Date).MinAsync(ct);
        var earliest = dates is null ? runDate : runDate is null ? dates : dates < runDate ? dates : runDate;
        return new(today, start, Metrics.All.Where(x => x.Group != "running").ToDictionary(x => x.Id,
            x => recent.Where(r => r.Metric == x.Id).OrderByDescending(r => r.Date).Select(r => new Point(r.Date, r.Value, 1)).FirstOrDefault()),
            runs.Sum(x => x.DistanceKm), runs.Sum(x => x.DurationSeconds), runs.Count,
            runs.Any(x => x.ElevationM.HasValue) ? runs.Sum(x => x.ElevationM ?? 0) : null, earliest);
    }
}
