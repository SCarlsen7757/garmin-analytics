namespace GarminAnalytics;

public enum DailyPage
{
    Sleep,
    Health,
}

// Insights over daily readings. Each is computed from the same day-bucketed series the charts show, so a missing
// reading stays out of every pair, average and bin rather than counting as zero.
public sealed class DailyInsights(Analytics analytics)
{
    public static readonly string[] SleepMetrics = ["bedtime", "wakeTime", "sleep", "light", "deep", "rem", "awake", "stress"];
    public static readonly string[] HealthMetrics = ["hrv", "restingHr", "sleep", "bodyBattery", "stress", "steps", "calories", "caloriesResting", "runCalories"];
    public static readonly string[] SleepStages = ["light", "deep", "rem", "awake"];
    private static readonly string[] ShortWeekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    public async Task<DailyInsightsResponse> Daily(DailyPage page, DateOnly from, DateOnly to, Comparison comparison, CancellationToken ct)
    {
        var series = await analytics.Series(string.Join(',', page == DailyPage.Sleep ? SleepMetrics : HealthMetrics), from, to, Bucket.Day, comparison, ct);
        var readings = series.Series.ToDictionary(s => s.Metric.Id, s => new MetricReadings(s.Points, s.Comparison));
        List<Point> Current(string id) => readings[id].Current;
        if (page == DailyPage.Sleep)
        {
            var sleep = new SleepInsights(
                SleepWindows(Current("bedtime"), Current("wakeTime")),
                SleepWindows(readings["bedtime"].Comparison, readings["wakeTime"].Comparison),
                Composition([.. SleepStages.Select(Current)]),
                StressBeforeSleep(Current("stress"), Current("awake")),
                Distribution(Current("sleep"), readings["sleep"].Comparison, BinWidth(Metrics.Get("sleep"))));
            return new(series.From, series.To, series.ComparisonFrom, series.ComparisonTo, readings, sleep, null);
        }
        var health = new HealthInsights(
            PairReadings(Current("hrv"), Current("restingHr")),
            PairReadings(Current("sleep"), Current("bodyBattery")),
            PairNextDay(Current("stress"), Current("bodyBattery")),
            WeekdayAverage(Current("steps")),
            CalorieSplit(Current("calories"), Current("caloriesResting"), Current("sleep"), Current("runCalories")),
            Distribution(Current("hrv"), readings["hrv"].Comparison, BinWidth(Metrics.Get("hrv"))));
        return new(series.From, series.To, series.ComparisonFrom, series.ComparisonTo, readings, null, health);
    }

    // One metric's distribution, and its pairs with a second metric on the same days.
    public async Task<ExplorerInsightsResponse> Explorer(string metrics, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var ids = metrics.Split(',').Distinct().ToList();
        if (ids.Count is < 1 or > 2)
            throw new RequestValidationException("Select one or two metrics.");
        var series = await analytics.Series(string.Join(',', ids), from, to, Bucket.Day, Comparison.None, ct);
        var first = series.Series[0];
        var second = series.Series.ElementAtOrDefault(1);
        return new(series.From, series.To, series.Series.ToDictionary(s => s.Metric.Id, s => new MetricReadings(s.Points, s.Comparison)),
            second is null ? [] : PairReadings(first.Points, second.Points),
            Distribution(first.Points, [], BinWidth(first.Metric)));
    }

    private static bool Usable(double? value, out double v)
    {
        v = value ?? double.NaN;
        return double.IsFinite(v);
    }

    // Half-hour bins for durations and times of day, finer bins for pace and weight.
    public static double BinWidth(MetricDefinition metric) => metric.DisplayKind switch
    {
        DisplayKind.Hours or DisplayKind.ClockTime or DisplayKind.ClockTimeFromNoon => 0.5,
        DisplayKind.Pace => 0.1,
        _ when metric.Unit == "kg" => 0.1,
        _ => 1,
    };

    public static List<DailyPair> PairReadings(IReadOnlyList<Point> first, IReadOnlyList<Point> second)
    {
        var other = second.GroupBy(p => p.Date).ToDictionary(g => g.Key, g => g.First().Value);
        return [.. first.Where(p => Usable(p.Value, out _) && Usable(other.GetValueOrDefault(p.Date), out _))
            .Select(p => new DailyPair(p.Date, p.Value!.Value, other[p.Date]!.Value))];
    }

    // A reading paired with the second metric on the following day, such as today's stress and tomorrow's recovery.
    public static List<NextDayPair> PairNextDay(IReadOnlyList<Point> first, IReadOnlyList<Point> second)
    {
        var following = second.GroupBy(p => p.Date).ToDictionary(g => g.Key, g => g.First().Value);
        return [.. first.Where(p => Usable(p.Value, out _) && Usable(following.GetValueOrDefault(p.Date.AddDays(1)), out _))
            .Select(p => new NextDayPair(p.Date, p.Date.AddDays(1), p.Value!.Value, following[p.Date.AddDays(1)]!.Value))];
    }

    // Daytime stress against minutes awake the night Garmin dates the following day.
    public static List<NextDayPair> StressBeforeSleep(IReadOnlyList<Point> stress, IReadOnlyList<Point> awake)
    {
        var following = awake.GroupBy(p => p.Date).ToDictionary(g => g.Key, g => g.First().Value);
        return [.. stress.Where(p => Usable(p.Value, out var s) && s is >= 0 and <= 100
                && Usable(following.GetValueOrDefault(p.Date.AddDays(1)), out var hours) && hours >= 0)
            .Select(p => new NextDayPair(p.Date, p.Date.AddDays(1), p.Value!.Value, following[p.Date.AddDays(1)]!.Value * 60))];
    }

    // Average stage hours and shares over nights where every stage was recorded.
    public static SleepComposition Composition(IReadOnlyList<List<Point>> stages)
    {
        var maps = stages.Select(s => s.GroupBy(p => p.Date).ToDictionary(g => g.Key, g => g.First().Value)).ToList();
        var nights = (stages.FirstOrDefault() ?? []).Select(point => maps.Select(m => m.GetValueOrDefault(point.Date)).ToList())
            .Where(values => values.All(v => Usable(v, out var x) && x >= 0))
            .Select(values => values.Select(v => v!.Value).ToList())
            .Where(hours => hours.Sum() > 0).ToList();
        var count = Math.Max(1, nights.Count);
        return new(nights.Count,
            [.. stages.Select((_, i) => nights.Sum(n => n[i]) / count)],
            [.. stages.Select((_, i) => nights.Sum(n => n[i] / n.Sum() * 100) / count)]);
    }

    public static List<WeekdayAverage> WeekdayAverage(IEnumerable<Point> readings)
    {
        var totals = new double[7];
        var counts = new int[7];
        foreach (var p in readings)
        {
            if (!Usable(p.Value, out var v) || v < 0)
                continue;
            var day = ((int)p.Date.DayOfWeek + 6) % 7;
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
        static Dictionary<DateOnly, double?> Lookup(IEnumerable<Point> points) => points.GroupBy(p => p.Date).ToDictionary(g => g.Key, g => g.First().Value);
        var (restingBy, sleepBy, runsBy) = (Lookup(resting), Lookup(sleep), Lookup(runs));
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

    // Nights from bedtime (hours after noon) to wake time (hour of day), as hours after the previous midnight.
    public static List<SleepSpan> SleepWindows(IReadOnlyList<Point> bedtime, IReadOnlyList<Point> wake) =>
        [.. PairReadings(bedtime, wake).Where(p => p.X is >= 0 and < 24 && p.Y is >= 0 and < 24).Select(p =>
        {
            var start = p.X + 12;
            var end = p.Y + Math.Ceiling((start - p.Y) / 24) * 24;
            return (p.Date, start, end);
        }).Where(w => w.end > w.start && w.end - w.start <= 24).Select(w => new SleepSpan(w.Date, w.start, w.end))];

    // Both periods share bin edges, so they compare directly. Missing readings never become zeroes.
    public static List<DistributionBin> Distribution(IEnumerable<Point> current, IEnumerable<Point> previous, double minimumWidth = 0)
    {
        static List<double> Clean(IEnumerable<Point> points) => [.. points.Select(p => p.Value ?? double.NaN).Where(double.IsFinite)];
        var groups = new[] { Clean(current), Clean(previous) };
        var all = groups.SelectMany(g => g).ToList();
        if (all.Count == 0)
            return [];
        var (min, max) = (all.Min(), all.Max());
        var raw = Math.Max(minimumWidth, (max - min) / Math.Min(10, Math.Max(1, Math.Ceiling(Math.Sqrt(all.Count)))));
        var power = Math.Pow(10, Math.Floor(Math.Log10(raw == 0 ? 1 : raw)));
        var width = new[] { 1, 2, 5, 10 }.Select(n => n * power).Where(n => n >= raw).DefaultIfEmpty(power * 10).First();
        var start = Math.Floor(min / width) * width;
        var bins = Enumerable.Range(0, (int)Math.Floor((max - start) / width + 1e-9) + 1).Select(i => new double[] { start + i * width, start + (i + 1) * width, 0, 0 }).ToList();
        for (var group = 0; group < 2; group++)
            foreach (var value in groups[group])
                bins[Math.Min(bins.Count - 1, (int)Math.Floor((value - start) / width + 1e-9))][2 + group]++;
        return [.. bins.Select(b => new DistributionBin(b[0], b[1], (int)b[2], (int)b[3]))];
    }
}
