namespace GarminAnalytics;

public record Point(DateOnly Date, double? Value, int Observations);

// Rolling is the trailing average (or, with rollingKind=sum, the trailing total) of Points when the request asks for
// one, and empty otherwise. Each window includes the days before the range.
public record MetricSeries(MetricDefinition Metric, List<Point> Points, List<Point> Comparison, List<Point> Rolling);

public record SeriesResponse(DateOnly From, DateOnly To, Bucket Bucket, DateOnly? ComparisonFrom, DateOnly? ComparisonTo, List<MetricSeries> Series);

// Responses use these records rather than EF entities, so storage can change without changing the API.
public record ActivitySummary(long Id, string Name, DateOnly Date, DateTimeOffset StartedAt, double DistanceKm, double DurationSeconds, double? ElevationM, double? AverageHr, double? Pace, DetailStatus DetailStatus);

public record ActivityPage(List<ActivitySummary> Items, int Total, int Offset, int Limit);

public record LapDto(int Index, double? DistanceKm, double? DurationSeconds, double? AverageHr, double? AverageCadence, double? AscentM, double? DescentM);

public record SampleDto(DateTimeOffset Timestamp, double? DistanceKm, double? HeartRate, double? Pace, double? ElevationM, double? Cadence);

// Route is the activity's decorative outline (see RouteShapes), or null when it has no usable GPS route.
public record ActivityDetail(ActivitySummary Activity, List<LapDto> Laps, List<SampleDto> Samples, RouteShape? Route);

// A route outline without location: segments of [x, y] pairs in [-1, 1], rotated and with the ends trimmed.
public record RouteShape(long Id, DateOnly Date, double DistanceKm, List<List<double[]>> Segments);

public record CapabilityDto(string Name, CapabilityStatus Status, DateTimeOffset CheckedAt);

public record Overview(DateOnly Today, DateOnly Last7DaysStart, Dictionary<string, Point?> Latest, double Last7DaysDistanceKm, double Last7DaysDurationSeconds, int Last7DaysRuns, double? Last7DaysElevationM, DateOnly? EarliestDate);

public record AppConfig(string TimeZone);

// Backfill progress of one import source. Cursor is the source's checkpoint date; Progress is the share of its
// history imported, from 0 to 1, or null when it cannot be told.
public record BackfillProgress(string Source, string Label, DateOnly? Cursor, bool Complete, double? Progress);

// HistoryStart is the first day the import reaches back to (GARMIN_HISTORY_START). Progress is the mean of the
// sources' progress, or null when none can tell theirs.
public record SyncStatus(bool Configured, DateTimeOffset? LastSuccess, string Phase, string? Error, bool Busy, bool HistoryComplete, DateOnly HistoryStart, double? Progress,
    List<BackfillProgress> Backfill, List<CapabilityDto> Capabilities);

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

// A metric's daily readings in the selected period and in the comparison period.
public record MetricReadings(List<Point> Current, List<Point> Comparison);

public record DailyPair(DateOnly Date, double X, double Y);

public record NextDayPair(DateOnly Date, DateOnly NextDate, double X, double Y);

// A night from Start to End in hours after the midnight before it, so a night that crosses midnight runs past 24.
public record SleepSpan(DateOnly Date, double Start, double End);

// Stage hours and shares (light, deep, REM, awake) averaged over nights with every stage recorded.
public record SleepComposition(int Count, List<double> Hours, List<double> Shares);

public record WeekdayAverage(string Name, int Count, double? Mean);

// Average kilocalories per day for sleep, daily living and activities, over days with every reading.
public record CalorieSplit(int Count, List<double> Kcal, List<double> Shares);

// Readings from From (inclusive) to To (exclusive), counted in each period.
public record DistributionBin(double From, double To, int Current, int Comparison);

public record SleepInsights(List<SleepSpan> Windows, List<SleepSpan> ComparisonWindows, SleepComposition Composition, List<NextDayPair> StressBeforeSleep, List<DistributionBin> Distribution);

public record HealthInsights(List<DailyPair> HrvRestingHr, List<DailyPair> SleepBattery, List<NextDayPair> StressNextDayBattery, List<WeekdayAverage> Steps, CalorieSplit Calories, List<DistributionBin> Distribution);

// One of Sleep and Health is set, for the page requested.
public record DailyInsightsResponse(DateOnly From, DateOnly To, DateOnly? ComparisonFrom, DateOnly? ComparisonTo,
    Dictionary<string, MetricReadings> Readings, SleepInsights? Sleep, HealthInsights? Health);

public record ExplorerInsightsResponse(DateOnly From, DateOnly To, Dictionary<string, MetricReadings> Readings, List<DailyPair> Pairs, List<DistributionBin> Distribution);
