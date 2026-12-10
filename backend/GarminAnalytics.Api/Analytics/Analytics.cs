using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class Analytics(AppDb db, LocalCalendar calendar)
{
    // One request can chart a whole page group, such as every sleep stage and its timing.
    public const int MaxMetrics = 12;
    public DateOnly Today => calendar.Today;
    public async Task<SeriesResponse> Series(string ids, DateOnly from, DateOnly to, Bucket bucket, Comparison comparison, CancellationToken ct)
    {
        if (from > to || from < new DateOnly(2000, 1, 1) || to > Today.AddDays(1))
            throw new RequestValidationException("Invalid date range (2000 onwards, through today).");
        var definitions = ids.Split(',').Distinct().Select(Metrics.Get).ToList();
        if (definitions.Count is < 1 or > MaxMetrics)
            throw new RequestValidationException($"Select between 1 and {MaxMetrics} metrics.");
        _ = Metrics.BucketStart(from, bucket);
        var compare = Metrics.ComparisonRange(from, to, comparison);
        var earliest = compare?.From ?? from;
        // Load only what the requested metrics read: their daily readings, and runs when a running metric is asked for.
        var dailyIds = definitions.Where(m => m.Group != MetricGroup.Running && !SleepTimes.Derived(m.Id)).Select(m => m.Id).ToList();
        var readings = dailyIds.Count == 0 ? [] : await db.Metrics.AsNoTracking().Where(x => dailyIds.Contains(x.Metric) && x.Date >= earliest && x.Date <= to).ToListAsync(ct);
        if (definitions.Any(m => SleepTimes.Derived(m.Id)))
            readings.AddRange(SleepTimes.Readings(await db.SleepWindows.AsNoTracking().Where(x => x.Date >= earliest && x.Date <= to).ToListAsync(ct), calendar));
        var runs = definitions.Any(m => m.Group == MetricGroup.Running) ? await db.Activities.AsNoTracking().Where(x => x.Sport == ActivitySports.Running && x.Date >= earliest && x.Date <= to).ToListAsync(ct) : [];
        var byMetric = readings.ToLookup(x => x.Metric);
        return new(from, to, bucket, compare?.From, compare?.To, definitions.Select(m => new MetricSeries(m,
            Metrics.Aggregate(m, from, to, bucket, byMetric[m.Id], runs),
            compare is { } c ? Metrics.Aggregate(m, c.From, c.To, bucket, byMetric[m.Id], runs) : [])).ToList());
    }
    public async Task<Overview> Overview(CancellationToken ct)
    {
        var today = Today;
        var start = today.AddDays(-6);
        var recent = await db.Metrics.AsNoTracking().Where(x => x.Date >= today.AddDays(-30) && x.Date <= today).ToListAsync(ct);
        recent.AddRange(SleepTimes.Readings(await db.SleepWindows.AsNoTracking().Where(x => x.Date >= today.AddDays(-30) && x.Date <= today).ToListAsync(ct), calendar));
        var runs = await db.Activities.AsNoTracking().Where(x => x.Sport == ActivitySports.Running && x.Date >= start && x.Date <= today).ToListAsync(ct);
        var dates = await db.Metrics.Select(x => (DateOnly?)x.Date).MinAsync(ct);
        var runDate = await db.Activities.Select(x => (DateOnly?)x.Date).MinAsync(ct);
        var earliest = dates is null ? runDate : runDate is null ? dates : dates < runDate ? dates : runDate;
        return new(today, start, Metrics.All.Where(x => x.Group != MetricGroup.Running).ToDictionary(x => x.Id,
            x => recent.Where(r => r.Metric == x.Id).OrderByDescending(r => r.Date).Select(r => new Point(r.Date, r.Value, 1)).FirstOrDefault()),
            runs.Sum(x => x.DistanceKm), runs.Sum(x => x.DurationSeconds), runs.Count,
            runs.Any(x => x.ElevationM.HasValue) ? runs.Sum(x => x.ElevationM ?? 0) : null, earliest);
    }
}
