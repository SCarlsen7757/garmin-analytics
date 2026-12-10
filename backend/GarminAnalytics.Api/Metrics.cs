namespace GarminAnalytics;

public record MetricDefinition(string Id, string Label, string Unit, string Group, string Aggregation);
public record Point(DateOnly Date, double? Value, int Observations);
public record MetricSeries(MetricDefinition Metric, List<Point> Points, List<Point> Comparison);
public record SeriesResponse(DateOnly From, DateOnly To, string Bucket, DateOnly? ComparisonFrom, DateOnly? ComparisonTo, List<MetricSeries> Series);
public record RunDto(long Id, string Name, DateOnly Date, DateTimeOffset StartedAt, double DistanceKm, double DurationSeconds, double? ElevationM, double? AverageHr, double? Pace, string DetailStatus);
public record ActivityPage(List<RunDto> Items, int Total, int Offset, int Limit);
public record RunDetail(RunDto Activity, List<RunLap> Laps, List<RunSample> Samples);
public record Overview(DateOnly Today, DateOnly Last7DaysStart, Dictionary<string, Point?> Latest, double Last7DaysDistanceKm, double Last7DaysDurationSeconds, int Last7DaysRuns, double? Last7DaysElevationM, DateOnly? EarliestDate);
public record AppConfig(string TimeZone);
public record SyncStatus(bool Configured, DateTimeOffset? LastSuccess, string Phase, string? Error, bool Busy, bool HistoryComplete, DateOnly? HistoryCursor, List<Capability> Capabilities);
public record SyncRequest(bool IfStale = false);
public record SyncAccepted(bool Queued);

public static class Metrics
{
    public static readonly MetricDefinition[] All = [
        new("distance", "Running distance", "km", "running", "sum"),
        new("duration", "Time on feet", "h", "running", "sum"),
        new("elevation", "Elevation gain", "m", "running", "sum"),
        new("runs", "Run frequency", "runs", "running", "sum"),
        new("longest", "Longest run", "km", "running", "max"),
        new("pace", "Running pace", "min/km", "running", "weighted"),
        new("runHr", "Running heart rate", "bpm", "running", "weighted"),
        new("sleep", "Sleep duration", "h", "sleep", "mean"),
        new("sleepScore", "Sleep score", "score", "sleep", "mean"),
        new("deep", "Deep sleep", "h", "sleep", "mean"),
        new("light", "Light sleep", "h", "sleep", "mean"),
        new("rem", "REM sleep", "h", "sleep", "mean"),
        new("awake", "Awake during sleep", "h", "sleep", "mean"),
        new("bedtime", "Bedtime (hours after noon)", "h after noon", "sleep", "mean"),
        new("wakeTime", "Wake time", "hour of day", "sleep", "mean"),
        new("restingHr", "Resting heart rate", "bpm", "health", "mean"),
        new("hrv", "Overnight HRV", "ms", "health", "mean"),
        new("stress", "Average stress", "score", "health", "mean"),
        new("bodyBattery", "Body Battery peak", "score", "health", "mean"),
        new("steps", "Steps", "steps", "health", "sum"),
        new("weight", "Weight", "kg", "health", "mean"),
        new("calories", "Calories burned", "kcal", "health", "mean"),
        new("caloriesResting", "Resting calories", "kcal", "health", "mean"),
        new("runCalories", "Calories from runs", "kcal", "running", "sum")
    ];
    public static MetricDefinition Get(string id) => All.FirstOrDefault(x => x.Id == id) ?? throw new ArgumentException("Unknown metric.");
    public static DateOnly Bucket(DateOnly date, string bucket) => bucket switch
    {
        "day" => date,
        "week" => date.AddDays(-(((int)date.DayOfWeek + 6) % 7)),
        "month" => new(date.Year, date.Month, 1),
        _ => throw new ArgumentException("Bucket must be day, week, or month.")
    };
    public static double? Pace(double km, double seconds) => km > 0 ? seconds / 60 / km : null;
    public static RunDto Dto(Run r) => new(r.Id, r.Name, r.Date, r.StartedAt, r.DistanceKm, r.DurationSeconds, r.ElevationM, r.AverageHr, Pace(r.DistanceKm, r.DurationSeconds), r.DetailStatus);
    public static (DateOnly From, DateOnly To)? Comparison(DateOnly from, DateOnly to, string comparison) => comparison switch
    {
        "none" => null,
        "previous" => (from.AddDays(-(to.DayNumber - from.DayNumber + 1)), from.AddDays(-1)),
        "year" => (from.AddYears(-1), to.AddYears(-1)),
        _ => throw new ArgumentException("Comparison must be none, previous, or year.")
    };
    public static List<Point> Aggregate(MetricDefinition metric, DateOnly from, DateOnly to, string bucket, IEnumerable<DailyMetric> readings, IEnumerable<Run> runs)
    {
        var days = readings.Where(x => x.Metric == metric.Id && x.Date >= from && x.Date <= to).ToList();
        var activities = runs.Where(x => x.Date >= from && x.Date <= to).ToList();
        var points = new List<Point>();
        for (var start = Bucket(from, bucket); start <= to; start = bucket == "month" ? start.AddMonths(1) : start.AddDays(bucket == "week" ? 7 : 1))
        {
            var values = days.Where(x => Bucket(x.Date, bucket) == start).Select(x => x.Value).ToList();
            var rs = activities.Where(x => Bucket(x.Date, bucket) == start).ToList();
            double? value = null;
            if (metric.Group == "running" && rs.Count > 0)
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
                value = metric.Aggregation == "sum" ? values.Sum() : values.Average();
            points.Add(new(start, value.HasValue ? Math.Round(value.Value, 3) : null, metric.Group == "running" ? rs.Count : values.Count));
        }
        return points;
    }
}
