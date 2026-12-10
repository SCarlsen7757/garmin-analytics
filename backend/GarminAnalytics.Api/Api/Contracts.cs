namespace GarminAnalytics;

public record Point(DateOnly Date, double? Value, int Observations);

public record MetricSeries(MetricDefinition Metric, List<Point> Points, List<Point> Comparison);

public record SeriesResponse(DateOnly From, DateOnly To, Bucket Bucket, DateOnly? ComparisonFrom, DateOnly? ComparisonTo, List<MetricSeries> Series);

// Responses use these records rather than EF entities, so storage can change without changing the API.
public record ActivitySummary(long Id, string Name, DateOnly Date, DateTimeOffset StartedAt, double DistanceKm, double DurationSeconds, double? ElevationM, double? AverageHr, double? Pace, DetailStatus DetailStatus);

public record ActivityPage(List<ActivitySummary> Items, int Total, int Offset, int Limit);

public record LapDto(int Index, double? DistanceKm, double? DurationSeconds, double? AverageHr, double? AverageCadence, double? AscentM, double? DescentM);

public record SampleDto(DateTimeOffset Timestamp, double? DistanceKm, double? HeartRate, double? Pace, double? ElevationM, double? Cadence);

public record ActivityDetail(ActivitySummary Activity, List<LapDto> Laps, List<SampleDto> Samples);

public record CapabilityDto(string Name, CapabilityStatus Status, DateTimeOffset CheckedAt);

public record Overview(DateOnly Today, DateOnly Last7DaysStart, Dictionary<string, Point?> Latest, double Last7DaysDistanceKm, double Last7DaysDurationSeconds, int Last7DaysRuns, double? Last7DaysElevationM, DateOnly? EarliestDate);

public record AppConfig(string TimeZone);

// Backfill progress of one import source; Cursor is the oldest date it has reached, for date sources.
public record BackfillProgress(string Source, string Label, DateOnly? Cursor, bool Complete);

public record SyncStatus(bool Configured, DateTimeOffset? LastSuccess, string Phase, string? Error, bool Busy, bool HistoryComplete, List<BackfillProgress> Backfill, List<CapabilityDto> Capabilities);

public record SyncRequest(bool IfStale = false);

public record SyncAccepted(bool Queued);

// One run as the running insights see it: readings that are missing or not positive are null.
public record RunPoint(long Id, string Name, DateOnly Date, double? DistanceKm, double? Pace, double? AverageHr, double? ClimbPerKm);

public record RunPair(DateOnly Date, string Name, double X, double Y);

// Runs in one period, with the pairs each scatter plots: pace vs heart rate, distance vs pace, climbing vs pace.
public record RunningPeriod(List<RunPoint> Runs, List<RunPair> HeartRate, List<RunPair> Distance, List<RunPair> Climbing);

public record WeekdayShare(string Name, double Seconds, int Runs, double Share);

public record StartWindow(string Name, int Count, double Share);

public record RunningInsightsResponse(DateOnly From, DateOnly To, DateOnly? ComparisonFrom, DateOnly? ComparisonTo, string TimeZone,
    RunningPeriod Current, RunningPeriod Comparison, List<WeekdayShare> Rhythm, List<StartWindow> StartWindows);

public record StreakWeek(DateOnly Date, int? Runs);

public record StreakResponse(DateOnly CurrentWeek, int Streak, List<StreakWeek> Weeks);
