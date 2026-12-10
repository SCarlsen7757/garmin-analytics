namespace GarminAnalytics;

public record Point(DateOnly Date, double? Value, int Observations);

public record MetricSeries(MetricDefinition Metric, List<Point> Points, List<Point> Comparison);

public record SeriesResponse(DateOnly From, DateOnly To, Bucket Bucket, DateOnly? ComparisonFrom, DateOnly? ComparisonTo, List<MetricSeries> Series);

public record RunDto(long Id, string Name, DateOnly Date, DateTimeOffset StartedAt, double DistanceKm, double DurationSeconds, double? ElevationM, double? AverageHr, double? Pace, DetailStatus DetailStatus);

public record ActivityPage(List<RunDto> Items, int Total, int Offset, int Limit);

public record RunDetail(RunDto Activity, List<RunLap> Laps, List<RunSample> Samples);

public record Overview(DateOnly Today, DateOnly Last7DaysStart, Dictionary<string, Point?> Latest, double Last7DaysDistanceKm, double Last7DaysDurationSeconds, int Last7DaysRuns, double? Last7DaysElevationM, DateOnly? EarliestDate);

public record AppConfig(string TimeZone);

public record SyncStatus(bool Configured, DateTimeOffset? LastSuccess, string Phase, string? Error, bool Busy, bool HistoryComplete, DateOnly? HistoryCursor, List<Capability> Capabilities);

public record SyncRequest(bool IfStale = false);

public record SyncAccepted(bool Queued);
