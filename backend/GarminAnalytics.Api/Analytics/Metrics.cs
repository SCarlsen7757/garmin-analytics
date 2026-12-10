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

public enum Comparison
{
    None,
    Previous,
    Year,
}

public record MetricDefinition(string Id, string Label, string Unit, MetricGroup Group, Aggregation Aggregation);

public static class Metrics
{
    public static readonly MetricDefinition[] All = [
        new("distance", "Running distance", "km", MetricGroup.Running, Aggregation.Sum),
        new("duration", "Time on feet", "h", MetricGroup.Running, Aggregation.Sum),
        new("elevation", "Elevation gain", "m", MetricGroup.Running, Aggregation.Sum),
        new("runs", "Run frequency", "runs", MetricGroup.Running, Aggregation.Sum),
        new("longest", "Longest run", "km", MetricGroup.Running, Aggregation.Max),
        new("pace", "Running pace", "min/km", MetricGroup.Running, Aggregation.Weighted),
        new("runHr", "Running heart rate", "bpm", MetricGroup.Running, Aggregation.Weighted),
        new("sleep", "Sleep duration", "h", MetricGroup.Sleep, Aggregation.Mean),
        new("sleepScore", "Sleep score", "score", MetricGroup.Sleep, Aggregation.Mean),
        new("deep", "Deep sleep", "h", MetricGroup.Sleep, Aggregation.Mean),
        new("light", "Light sleep", "h", MetricGroup.Sleep, Aggregation.Mean),
        new("rem", "REM sleep", "h", MetricGroup.Sleep, Aggregation.Mean),
        new("awake", "Awake during sleep", "h", MetricGroup.Sleep, Aggregation.Mean),
        new("bedtime", "Bedtime (hours after noon)", "h after noon", MetricGroup.Sleep, Aggregation.Mean),
        new("wakeTime", "Wake time", "hour of day", MetricGroup.Sleep, Aggregation.Mean),
        new("restingHr", "Resting heart rate", "bpm", MetricGroup.Health, Aggregation.Mean),
        new("hrv", "Overnight HRV", "ms", MetricGroup.Health, Aggregation.Mean),
        new("stress", "Average stress", "score", MetricGroup.Health, Aggregation.Mean),
        new("bodyBattery", "Body Battery peak", "score", MetricGroup.Health, Aggregation.Mean),
        new("steps", "Steps", "steps", MetricGroup.Health, Aggregation.Sum),
        new("weight", "Weight", "kg", MetricGroup.Health, Aggregation.Mean),
        new("calories", "Calories burned", "kcal", MetricGroup.Health, Aggregation.Mean),
        new("caloriesResting", "Resting calories", "kcal", MetricGroup.Health, Aggregation.Mean),
        new("runCalories", "Calories from runs", "kcal", MetricGroup.Running, Aggregation.Sum)
    ];
    public static MetricDefinition Get(string id) => All.FirstOrDefault(x => x.Id == id) ?? throw new RequestValidationException("Unknown metric.");
    public static DateOnly BucketStart(DateOnly date, Bucket bucket) => bucket switch
    {
        Bucket.Day => date,
        Bucket.Week => date.AddDays(-(((int)date.DayOfWeek + 6) % 7)),
        Bucket.Month => new(date.Year, date.Month, 1),
        _ => throw new RequestValidationException("Bucket must be day, week, or month.")
    };
    public static double? Pace(double km, double seconds) => km > 0 ? seconds / 60 / km : null;
    public static ActivitySummary Summary(Activity r) => new(r.Id, r.Name, r.Date, r.StartedAt, r.DistanceKm, r.DurationSeconds, r.ElevationM, r.AverageHr, Pace(r.DistanceKm, r.DurationSeconds), r.DetailStatus);
    public static (DateOnly From, DateOnly To)? ComparisonRange(DateOnly from, DateOnly to, Comparison comparison) => comparison switch
    {
        Comparison.None => null,
        Comparison.Previous => (from.AddDays(-(to.DayNumber - from.DayNumber + 1)), from.AddDays(-1)),
        Comparison.Year => (from.AddYears(-1), to.AddYears(-1)),
        _ => throw new RequestValidationException("Comparison must be none, previous, or year.")
    };
    public static List<Point> Aggregate(MetricDefinition metric, DateOnly from, DateOnly to, Bucket bucket, IEnumerable<DailyMetric> readings, IEnumerable<Activity> runs)
    {
        // Group once by bucket start, then walk the buckets so empty ones stay null gaps.
        var days = readings.Where(x => x.Metric == metric.Id && x.Date >= from && x.Date <= to)
            .GroupBy(x => BucketStart(x.Date, bucket)).ToDictionary(g => g.Key, g => g.Select(x => x.Value).ToList());
        var activities = runs.Where(x => x.Date >= from && x.Date <= to)
            .GroupBy(x => BucketStart(x.Date, bucket)).ToDictionary(g => g.Key, g => g.ToList());
        var points = new List<Point>();
        for (var start = BucketStart(from, bucket); start <= to; start = bucket == Bucket.Month ? start.AddMonths(1) : start.AddDays(bucket == Bucket.Week ? 7 : 1))
        {
            var values = days.GetValueOrDefault(start) ?? [];
            var rs = activities.GetValueOrDefault(start) ?? [];
            double? value = null;
            if (metric.Group == MetricGroup.Running && rs.Count > 0)
            {
                var hr = rs.Where(x => x.AverageHr.HasValue && x.DurationSeconds > 0).ToList();
                value = metric.Id switch
                {
                    "distance" => rs.Sum(x => x.DistanceKm),
                    "duration" => rs.Sum(x => x.DurationSeconds) / 3600,
                    "runs" => rs.Count,
                    "longest" => rs.Max(x => x.DistanceKm),
                    "runCalories" => rs.Any(x => x.Calories.HasValue) ? rs.Sum(x => x.Calories ?? 0) : null,
                    "elevation" => rs.Any(x => x.ElevationM.HasValue) ? rs.Sum(x => x.ElevationM ?? 0) : null,
                    "pace" => Pace(rs.Sum(x => x.DistanceKm), rs.Sum(x => x.DurationSeconds)),
                    "runHr" => hr.Count > 0 ? hr.Sum(x => x.AverageHr!.Value * x.DurationSeconds) / hr.Sum(x => x.DurationSeconds) : null,
                    _ => null
                };
            }
            else if (values.Count > 0)
                value = metric.Aggregation == Aggregation.Sum ? values.Sum() : values.Average();
            points.Add(new(start, value.HasValue ? Math.Round(value.Value, 3) : null, metric.Group == MetricGroup.Running ? rs.Count : values.Count));
        }
        return points;
    }
}
