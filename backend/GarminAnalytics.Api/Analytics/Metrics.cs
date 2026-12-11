using System.Text.Json.Serialization;

namespace GarminAnalytics;

public enum MetricGroup
{
    Running,
    Sleep,
    Health,
}

public enum Aggregation
{
    Sum,
    Mean,
    Max,
    Weighted,
}

// Monday-start weeks and calendar months, in the configured time zone.
public enum Bucket
{
    Day,
    Week,
    Month,
}

// How a rolling series reduces its trailing window: the mean of the readings, or their total for summed metrics.
public enum RollingKind
{
    Mean,
    Sum,
}

// How the frontend shows a value: Hours as a duration (7h 30m), Pace as minutes and seconds per km, ClockTime as a
// time of day, and ClockTimeFromNoon as a time of day stored as hours after noon, so evening and early-morning
// times average together.
public enum DisplayKind
{
    Number,
    Hours,
    Pace,
    ClockTime,
    ClockTimeFromNoon,
}

// One chartable metric. Values come from one of three places: daily readings stored under Id (the default), a
// reducer over the activities of one sport in a bucket, or a value derived from each night's sleep window. Adding a
// metric is one entry in Metrics.All.
public sealed record MetricDefinition(string Id, string Label, string Unit, MetricGroup Group, Aggregation Aggregation, DisplayKind DisplayKind)
{
    // The sport whose activities FromActivities reduces.
    [JsonIgnore] public string? Sport { get; init; }
    // The value of a bucket from its activities; called only for buckets with at least one activity.
    [JsonIgnore] public Func<IReadOnlyList<Activity>, double?>? FromActivities { get; init; }
    // The value of one night, under Garmin's sleep date, in the configured time zone.
    [JsonIgnore] public Func<SleepWindow, LocalCalendar, double?>? FromSleepWindow { get; init; }
    [JsonIgnore] public bool Stored => FromActivities is null && FromSleepWindow is null;
}

public static class Metrics
{
    public static readonly MetricDefinition[] All = [
        Running(MetricIds.Distance, "Running distance", "km", Aggregation.Sum, rs => rs.Sum(x => x.DistanceKm)),
        Running(MetricIds.Duration, "Time on feet", "h", Aggregation.Sum, rs => rs.Sum(x => x.DurationSeconds) / 3600, DisplayKind.Hours),
        Running(MetricIds.Elevation, "Elevation gain", "m", Aggregation.Sum, rs => rs.Any(x => x.ElevationM.HasValue) ? rs.Sum(x => x.ElevationM ?? 0) : null),
        Running(MetricIds.Runs, "Run frequency", "runs", Aggregation.Sum, rs => rs.Count),
        Running(MetricIds.Longest, "Longest run", "km", Aggregation.Max, rs => rs.Max(x => x.DistanceKm)),
        // Distance-weighted: total time over total distance.
        Running(MetricIds.Pace, "Running pace", "min/km", Aggregation.Weighted, rs => Pace(rs.Sum(x => x.DistanceKm), rs.Sum(x => x.DurationSeconds)), DisplayKind.Pace),
        // Duration-weighted, over runs with heart rate data.
        Running(MetricIds.RunHr, "Running heart rate", "bpm", Aggregation.Weighted, rs =>
        {
            var hr = rs.Where(x => x.AverageHr.HasValue && x.DurationSeconds > 0).ToList();
            return hr.Count > 0 ? hr.Sum(x => x.AverageHr!.Value * x.DurationSeconds) / hr.Sum(x => x.DurationSeconds) : null;
        }),
        new(MetricIds.Sleep, "Sleep duration", "h", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.Hours),
        new(MetricIds.SleepScore, "Sleep score", "score", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.Deep, "Deep sleep", "h", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.Hours),
        new(MetricIds.Light, "Light sleep", "h", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.Hours),
        new(MetricIds.Rem, "REM sleep", "h", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.Hours),
        new(MetricIds.Awake, "Awake during sleep", "h", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.Hours),
        new(MetricIds.Bedtime, "Bedtime (hours after noon)", "h after noon", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.ClockTimeFromNoon)
        {
            FromSleepWindow = (w, calendar) => w.StartUtc is { } start ? (calendar.ToLocal(start).TimeOfDay.TotalHours + 12) % 24 : null
        },
        new(MetricIds.WakeTime, "Wake time", "hour of day", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.ClockTime)
        {
            FromSleepWindow = (w, calendar) => w.EndUtc is { } end ? calendar.ToLocal(end).TimeOfDay.TotalHours : null
        },
        new(MetricIds.RestingHr, "Resting heart rate", "bpm", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.Hrv, "Overnight HRV", "ms", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.Stress, "Average stress", "score", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.BodyBattery, "Body Battery peak", "score", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.Steps, "Steps", "steps", MetricGroup.Health, Aggregation.Sum, DisplayKind.Number),
        new(MetricIds.Weight, "Weight", "kg", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.Calories, "Calories burned", "kcal", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        new(MetricIds.CaloriesResting, "Resting calories", "kcal", MetricGroup.Health, Aggregation.Mean, DisplayKind.Number),
        Running(MetricIds.RunCalories, "Calories from runs", "kcal", Aggregation.Sum, rs => rs.Any(x => x.Calories.HasValue) ? rs.Sum(x => x.Calories ?? 0) : null)
    ];

    private static MetricDefinition Running(string id, string label, string unit, Aggregation aggregation, Func<IReadOnlyList<Activity>, double?> reduce, DisplayKind display = DisplayKind.Number) =>
        new(id, label, unit, MetricGroup.Running, aggregation, display) { Sport = ActivitySports.Running, FromActivities = reduce };

    // Daily readings of the derived metrics, from the nights that have the instants they need.
    public static IEnumerable<DailyMetric> FromSleepWindows(IEnumerable<MetricDefinition> metrics, IReadOnlyList<SleepWindow> windows, LocalCalendar calendar) =>
        from metric in metrics
        where metric.FromSleepWindow is not null
        from window in windows
        let value = metric.FromSleepWindow!(window, calendar)
        where value is not null
        select new DailyMetric { Date = window.Date, Metric = metric.Id, Value = value.Value };

    public static MetricDefinition Get(string id) => All.FirstOrDefault(x => x.Id == id) ?? throw new RequestValidationException("Unknown metric.");
    public static DateOnly BucketStart(DateOnly date, Bucket bucket) => bucket switch
    {
        Bucket.Day => date,
        Bucket.Week => date.WeekStart,
        Bucket.Month => new(date.Year, date.Month, 1),
        _ => throw new RequestValidationException("Bucket must be day, week, or month.")
    };
    public static double? Pace(double km, double seconds) => km > 0 ? seconds / 60 / km : null;
    // Trailing mean over the last window buckets. It needs minimum real readings, so a lone value after a long gap
    // does not pose as a trend, and missing readings stay out of the mean rather than counting as zero.
    public static List<Point> RollingMean(IReadOnlyList<Point> points, int window, int minimum = 3) =>
        Trailing(points, window, values => values.Count >= minimum ? values.Average() : null);
    // Trailing total over the last window buckets, for summed metrics. A window without any reading stays a null gap
    // rather than a zero, as an empty running week does.
    public static List<Point> RollingSum(IReadOnlyList<Point> points, int window) =>
        Trailing(points, window, values => values.Count > 0 ? values.Sum() : null);
    // Reduces the real readings of each point's trailing window, the point included; the count is how many there were.
    private static List<Point> Trailing(IReadOnlyList<Point> points, int window, Func<List<double>, double?> reduce) =>
        [.. points.Select((point, index) =>
        {
            List<double> values = [.. points.Skip(Math.Max(0, index - window + 1)).Take(Math.Min(window, index + 1)).Select(p => p.Value).OfType<double>().Where(double.IsFinite)];
            return new Point(point.Date, reduce(values), values.Count);
        })];
    public static ActivitySummary Summary(Activity r) => new(r.Id, r.Name, r.Date, r.StartedAt, r.DistanceKm, r.DurationSeconds, r.ElevationM, r.AverageHr, Pace(r.DistanceKm, r.DurationSeconds), r.DetailStatus);
    public static List<Point> Aggregate(MetricDefinition metric, DateOnly from, DateOnly to, Bucket bucket, IEnumerable<DailyMetric> readings, IEnumerable<Activity> activities)
    {
        // Group once by bucket start, then walk the buckets so empty ones stay null gaps.
        var days = readings.Where(x => x.Metric == metric.Id && x.Date >= from && x.Date <= to)
            .GroupBy(x => BucketStart(x.Date, bucket)).ToDictionary(g => g.Key, g => g.Select(x => x.Value).ToList());
        var sessions = metric.FromActivities is null ? [] : activities.Where(x => x.Sport == metric.Sport && x.Date >= from && x.Date <= to)
            .GroupBy(x => BucketStart(x.Date, bucket)).ToDictionary(g => g.Key, g => g.ToList());
        var points = new List<Point>();
        for (var start = BucketStart(from, bucket); start <= to; start = bucket == Bucket.Month ? start.AddMonths(1) : start.AddDays(bucket == Bucket.Week ? 7 : 1))
        {
            double? value = null;
            int count;
            if (metric.FromActivities is { } reduce)
            {
                var bucketActivities = sessions.GetValueOrDefault(start) ?? [];
                count = bucketActivities.Count;
                if (count > 0)
                    value = reduce(bucketActivities);
            }
            else
            {
                var values = days.GetValueOrDefault(start) ?? [];
                count = values.Count;
                if (count > 0)
                    value = metric.Aggregation switch
                    {
                        Aggregation.Sum => values.Sum(),
                        Aggregation.Max => values.Max(),
                        _ => values.Average()
                    };
            }
            points.Add(new(start, value.HasValue ? Math.Round(value.Value, 3) : null, count));
        }
        return points;
    }
}
