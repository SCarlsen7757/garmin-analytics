namespace GarminAnalytics;

public record Point(DateOnly Date, double? Value, int Observations);

// Rolling is the trailing average (or, with rollingKind=sum, the trailing total) of Points when the request asks for
// one, and empty otherwise. Each window includes the days before the range.
public record MetricSeries(MetricDefinition Metric, List<Point> Points, List<Point> Rolling);

public record SeriesResponse(DateOnly From, DateOnly To, Bucket Bucket, List<MetricSeries> Series);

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

// The period's runs, with the pairs each scatter plots: pace vs heart rate, distance vs pace, climbing vs pace.
public record RunningPeriod(List<RunPoint> Runs, List<RunPair> HeartRate, List<RunPair> Distance, List<RunPair> Climbing);

public record WeekdayShare(string Name, double Seconds, int Runs, double Share);

public record StartWindow(string Name, int Count, double Share);

public record RunningInsightsResponse(DateOnly From, DateOnly To, string TimeZone, RunningPeriod Period, List<WeekdayShare> Rhythm, List<StartWindow> StartWindows);

public record StreakWeek(DateOnly Date, int? Runs);

public record StreakResponse(DateOnly CurrentWeek, int Streak, List<StreakWeek> Weeks);

public record DailyPair(DateOnly Date, double X, double Y);

public record NextDayPair(DateOnly Date, DateOnly NextDate, double X, double Y);

// A night from Start to End in hours after the midnight before it, so a night that crosses midnight runs past 24.
public record SleepSpan(DateOnly Date, double Start, double End);

// Stage hours and shares (light, deep, REM, awake) averaged over nights with every stage recorded.
public record SleepComposition(int Count, List<double> Hours, List<double> Shares);

public record WeekdayAverage(string Name, int Count, double? Mean);

// Average kilocalories per day for sleep, daily living and activities, over days with every reading.
public record CalorieSplit(int Count, List<double> Kcal, List<double> Shares);

// How many readings fall from From (inclusive) to To (exclusive).
public record DistributionBin(double From, double To, int Count);

// Readings holds each metric's daily readings in the period, for the charts that show them alongside the insights.
public record SleepInsightsResponse(DateOnly From, DateOnly To, Dictionary<string, List<Point>> Readings, List<SleepSpan> Windows, SleepComposition Composition, List<NextDayPair> StressBeforeSleep, List<DistributionBin> Distribution);

// Quartiles and Tukey whiskers (the furthest readings within 1.5 IQR of the box).
public record HrvBox(double LowerWhisker, double Q1, double Median, double Q3, double UpperWhisker);

// Recorded nights from From through To (inclusive). Box is null below five nights.
public record HrvSpreadBucket(DateOnly From, DateOnly To, int Nights, HrvBox? Box);

// Days whose Garmin 7-day average fell below, within or above that day's balanced range, out of the days with one.
public record HrvBandDays(int Eligible, int Below, int Within, int Above);

public record HrvStatusDay(DateOnly Date, double? WeeklyAvgMs, double? BalancedLowMs, double? BalancedHighMs, HrvStatusKind? Status);

public enum HrvRunContext
{
    AfterRun,
    NoRun,
}

// A night's HRV minus the median of the 28 days before it.
public record HrvDelta(DateOnly Date, double DeltaMs);

public record HrvRunGroup(HrvRunContext Context, int Nights, HrvBox? Box, List<HrvDelta> Points);

// Spread covers the recorded nights from the first to the last; SpreadBucket is null when that span is one group.
public record HrvInsights(Bucket? SpreadBucket, List<HrvSpreadBucket> Spread, List<HrvStatusDay> Status, HrvBandDays Band, List<HrvRunGroup> AfterRun);

public record HealthInsightsResponse(DateOnly From, DateOnly To, Dictionary<string, List<Point>> Readings, List<DailyPair> HrvRestingHr, List<DailyPair> SleepBattery, List<NextDayPair> StressNextDayBattery, List<WeekdayAverage> Steps, CalorieSplit Calories, HrvInsights Hrv);

public record ExplorerInsightsResponse(DateOnly From, DateOnly To, Dictionary<string, List<Point>> Readings, List<DailyPair> Pairs, List<DistributionBin> Distribution);
