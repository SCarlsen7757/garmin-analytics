using static GarminAnalytics.DailyReadings;

namespace GarminAnalytics;

// Insights for the Health page, over the days in a period.
public sealed class HealthInsights(Analytics analytics)
{
    public static readonly string[] Readings = [MetricIds.Hrv, MetricIds.RestingHr, MetricIds.Sleep, MetricIds.BodyBattery, MetricIds.Stress, MetricIds.Steps, MetricIds.Calories, MetricIds.CaloriesResting, MetricIds.RunCalories];
    private static readonly string[] ShortWeekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    public async Task<HealthInsightsResponse> Health(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var series = await analytics.Series([.. Readings.Select(Metrics.Get)], from, to, Bucket.Day, ct);
        var readings = series.Series.ToDictionary(s => s.Metric.Id, s => s.Points);
        return new(series.From, series.To, readings,
            PairReadings(readings[MetricIds.Hrv], readings[MetricIds.RestingHr]),
            PairReadings(readings[MetricIds.Sleep], readings[MetricIds.BodyBattery]),
            PairNextDay(readings[MetricIds.Stress], readings[MetricIds.BodyBattery]),
            WeekdayAverage(readings[MetricIds.Steps]),
            CalorieSplit(readings[MetricIds.Calories], readings[MetricIds.CaloriesResting], readings[MetricIds.Sleep], readings[MetricIds.RunCalories]),
            Distribution(readings[MetricIds.Hrv], BinWidth(Metrics.Get(MetricIds.Hrv))));
    }

    // A reading paired with the second metric on the following day, such as today's stress and tomorrow's recovery.
    public static List<NextDayPair> PairNextDay(IReadOnlyList<Point> first, IReadOnlyList<Point> second)
    {
        var following = ByDate(second);
        return [.. first.Where(p => Usable(p.Value, out _) && Usable(following.GetValueOrDefault(p.Date.AddDays(1)), out _))
            .Select(p => new NextDayPair(p.Date, p.Date.AddDays(1), p.Value!.Value, following[p.Date.AddDays(1)]!.Value))];
    }

    public static List<WeekdayAverage> WeekdayAverage(IEnumerable<Point> readings)
    {
        var totals = new double[7];
        var counts = new int[7];
        foreach (var p in readings)
        {
            if (!Usable(p.Value, out var v) || v < 0)
                continue;
            var day = p.Date.MondayIndex;
            totals[day] += v;
            counts[day]++;
        }
        return [.. ShortWeekdays.Select((name, i) => new WeekdayAverage(name, counts[i], counts[i] > 0 ? totals[i] / counts[i] : null))];
    }

    // Where a day's calories go. Garmin does not report burn by period, so sleep is estimated as the resting (BMR)
    // burn for the hours slept. Activities are recorded runs (a day with none burns 0 there), and everything else
    // is daily living: resting burn while awake plus everyday movement.
    public static CalorieSplit CalorieSplit(IReadOnlyList<Point> total, IReadOnlyList<Point> resting, IReadOnlyList<Point> sleep, IReadOnlyList<Point> runs)
    {
        var (restingBy, sleepBy, runsBy) = (ByDate(resting), ByDate(sleep), ByDate(runs));
        var days = new List<double[]>();
        foreach (var p in total)
        {
            if (!Usable(p.Value, out var kcal) || kcal <= 0 || !Usable(restingBy.GetValueOrDefault(p.Date), out var bmr) || bmr < 0
                || !Usable(sleepBy.GetValueOrDefault(p.Date), out var hours) || hours is < 0 or > 24)
                continue;
            var asleep = bmr * (hours / 24);
            var run = Math.Min(runsBy.GetValueOrDefault(p.Date) ?? 0, kcal - asleep);
            var activities = double.IsFinite(run) && run >= 0 ? run : 0;
            days.Add([asleep, Math.Max(0, kcal - asleep - activities), activities]);
        }
        var mean = Enumerable.Range(0, 3).Select(i => days.Sum(d => d[i]) / Math.Max(1, days.Count)).ToList();
        var sum = mean.Sum();
        return new(days.Count, mean, [.. mean.Select(v => sum > 0 ? v / sum * 100 : 0)]);
    }
}
