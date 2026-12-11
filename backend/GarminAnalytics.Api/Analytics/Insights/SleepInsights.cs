using static GarminAnalytics.DailyReadings;

namespace GarminAnalytics;

// Insights for the Sleep page, over the nights in a period.
public sealed class SleepInsights(Analytics analytics)
{
    public static readonly string[] Readings = [MetricIds.Bedtime, MetricIds.WakeTime, MetricIds.Sleep, MetricIds.Light, MetricIds.Deep, MetricIds.Rem, MetricIds.Awake, MetricIds.Stress];
    public static readonly string[] Stages = [MetricIds.Light, MetricIds.Deep, MetricIds.Rem, MetricIds.Awake];

    public async Task<SleepInsightsResponse> Sleep(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var series = await analytics.Series([.. Readings.Select(Metrics.Get)], from, to, Bucket.Day, ct);
        var readings = series.Series.ToDictionary(s => s.Metric.Id, s => s.Points);
        return new(series.From, series.To, readings,
            SleepWindows(readings[MetricIds.Bedtime], readings[MetricIds.WakeTime]),
            Composition([.. Stages.Select(id => readings[id])]),
            StressBeforeSleep(readings[MetricIds.Stress], readings[MetricIds.Awake]),
            Distribution(readings[MetricIds.Sleep], BinWidth(Metrics.Get(MetricIds.Sleep))));
    }

    // Nights from bedtime (hours after noon) to wake time (hour of day), as hours after the previous midnight.
    public static List<SleepSpan> SleepWindows(IReadOnlyList<Point> bedtime, IReadOnlyList<Point> wake) =>
        [.. PairReadings(bedtime, wake).Where(p => p.X is >= 0 and < 24 && p.Y is >= 0 and < 24).Select(p =>
        {
            var start = p.X + 12;
            var end = p.Y + Math.Ceiling((start - p.Y) / 24) * 24;
            return (p.Date, start, end);
        }).Where(w => w.end > w.start && w.end - w.start <= 24).Select(w => new SleepSpan(w.Date, w.start, w.end))];

    // Average stage hours and shares over nights where every stage was recorded.
    public static SleepComposition Composition(IReadOnlyList<List<Point>> stages)
    {
        var maps = stages.Select(ByDate).ToList();
        var nights = (stages.FirstOrDefault() ?? []).Select(point => maps.Select(m => m.GetValueOrDefault(point.Date)).ToList())
            .Where(values => values.All(v => Usable(v, out var x) && x >= 0))
            .Select(values => values.Select(v => v!.Value).ToList())
            .Where(hours => hours.Sum() > 0).ToList();
        var count = Math.Max(1, nights.Count);
        return new(nights.Count,
            [.. stages.Select((_, i) => nights.Sum(n => n[i]) / count)],
            [.. stages.Select((_, i) => nights.Sum(n => n[i] / n.Sum() * 100) / count)]);
    }

    // Daytime stress against minutes awake the night Garmin dates the following day.
    public static List<NextDayPair> StressBeforeSleep(IReadOnlyList<Point> stress, IReadOnlyList<Point> awake)
    {
        var following = ByDate(awake);
        return [.. stress.Where(p => Usable(p.Value, out var s) && s is >= 0 and <= 100
                && Usable(following.GetValueOrDefault(p.Date.AddDays(1)), out var hours) && hours >= 0)
            .Select(p => new NextDayPair(p.Date, p.Date.AddDays(1), p.Value!.Value, following[p.Date.AddDays(1)]!.Value * 60))];
    }
}
