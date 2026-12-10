using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class Analytics(AppDb db, LocalCalendar calendar)
{
    // One request can chart a whole page group, such as every sleep stage and its timing.
    public const int MaxMetrics = 12;
    public DateOnly Today => calendar.Today;
    public static void ValidateRange(DateOnly from, DateOnly to, DateOnly today)
    {
        if (from > to || from < new DateOnly(2000, 1, 1) || to > today.AddDays(1))
            throw new RequestValidationException("Invalid date range (2000 onwards, through today).");
    }
    public const int MaxRollingDays = 28;
    public async Task<SeriesResponse> Series(string ids, DateOnly from, DateOnly to, Bucket bucket, Comparison comparison, CancellationToken ct, int? rolling = null, RollingKind? rollingKind = null)
    {
        ValidateRange(from, to, Today);
        if (rolling is { } days && (bucket != Bucket.Day || days is < 2 or > MaxRollingDays))
            throw new RequestValidationException($"A rolling average needs day buckets and 2 to {MaxRollingDays} days.");
        if (rollingKind is not null && rolling is null)
            throw new RequestValidationException("A rolling kind needs a number of rolling days.");
        var definitions = ids.Split(',').Distinct().Select(Metrics.Get).ToList();
        if (definitions.Count is < 1 or > MaxMetrics)
            throw new RequestValidationException($"Select between 1 and {MaxMetrics} metrics.");
        if (rollingKind == RollingKind.Sum && definitions.Any(m => m.Aggregation != Aggregation.Sum))
            throw new RequestValidationException("A rolling total needs metrics that are summed.");
        _ = Metrics.BucketStart(from, bucket);
        var compare = Metrics.ComparisonRange(from, to, comparison);
        // A rolling window reads the days before the range too, so its first days cover a full window.
        var rollingFrom = from.AddDays(-((rolling ?? 1) - 1));
        var earliest = compare is { } range && range.From < rollingFrom ? range.From : rollingFrom;
        // Load only what the requested metrics read: their stored readings, sleep windows, and activities of their sports.
        var storedIds = definitions.Where(m => m.Stored).Select(m => m.Id).ToList();
        var readings = storedIds.Count == 0 ? [] : await db.Metrics.AsNoTracking().Where(x => storedIds.Contains(x.Metric) && x.Date >= earliest && x.Date <= to).ToListAsync(ct);
        if (definitions.Any(m => m.FromSleepWindow is not null))
            readings.AddRange(Metrics.FromSleepWindows(definitions, await db.SleepWindows.AsNoTracking().Where(x => x.Date >= earliest && x.Date <= to).ToListAsync(ct), calendar));
        var sports = definitions.Where(m => m.FromActivities is not null).Select(m => m.Sport).Distinct().ToList();
        var runs = sports.Count == 0 ? [] : await db.Activities.AsNoTracking().Where(x => sports.Contains(x.Sport) && x.Date >= earliest && x.Date <= to).ToListAsync(ct);
        var byMetric = readings.ToLookup(x => x.Metric);
        return new(from, to, bucket, compare?.From, compare?.To, definitions.Select(m =>
        {
            var points = Metrics.Aggregate(m, from, to, bucket, byMetric[m.Id], runs);
            return new MetricSeries(m, points,
                compare is { } c ? Metrics.Aggregate(m, c.From, c.To, bucket, byMetric[m.Id], runs) : [],
                rolling is { } window ? Rolling(Metrics.Aggregate(m, rollingFrom, to, bucket, byMetric[m.Id], runs), window, rollingKind ?? RollingKind.Mean) : []);
        }).ToList());
    }
    // Reduces each trailing window over the history before the range, then keeps only the range's own days.
    static List<Point> Rolling(List<Point> points, int window, RollingKind kind) =>
        [.. (kind == RollingKind.Sum ? Metrics.RollingSum(points, window) : Metrics.RollingMean(points, window)).Skip(window - 1)];
    public async Task<Overview> Overview(CancellationToken ct)
    {
        var today = Today;
        var start = today.AddDays(-6);
        var recent = await db.Metrics.AsNoTracking().Where(x => x.Date >= today.AddDays(-30) && x.Date <= today).ToListAsync(ct);
        recent.AddRange(Metrics.FromSleepWindows(Metrics.All, await db.SleepWindows.AsNoTracking().Where(x => x.Date >= today.AddDays(-30) && x.Date <= today).ToListAsync(ct), calendar));
        var runs = await db.Activities.AsNoTracking().Where(x => x.Sport == ActivitySports.Running && x.Date >= start && x.Date <= today).ToListAsync(ct);
        var dates = await db.Metrics.Select(x => (DateOnly?)x.Date).MinAsync(ct);
        var runDate = await db.Activities.Select(x => (DateOnly?)x.Date).MinAsync(ct);
        var earliest = dates is null ? runDate : runDate is null ? dates : dates < runDate ? dates : runDate;
        return new(today, start, Metrics.All.Where(x => x.FromActivities is null).ToDictionary(x => x.Id,
            x => recent.Where(r => r.Metric == x.Id).OrderByDescending(r => r.Date).Select(r => new Point(r.Date, r.Value, 1)).FirstOrDefault()),
            runs.Sum(x => x.DistanceKm), runs.Sum(x => x.DurationSeconds), runs.Count,
            runs.Any(x => x.ElevationM.HasValue) ? runs.Sum(x => x.ElevationM ?? 0) : null, earliest);
    }
}
