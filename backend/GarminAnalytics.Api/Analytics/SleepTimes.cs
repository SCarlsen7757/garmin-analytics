namespace GarminAnalytics;

// Bedtime and wake time are not stored: they are derived from sleep windows when read, in the configured time zone,
// so changing TZ re-derives every night without re-importing.
public static class SleepTimes
{
    public const string Bedtime = "bedtime";
    public const string WakeTime = "wakeTime";

    public static bool Derived(string metric) => metric is Bedtime or WakeTime;

    public static IEnumerable<DailyMetric> Readings(IEnumerable<SleepWindow> windows, LocalCalendar calendar)
    {
        foreach (var window in windows)
        {
            // Hours after noon, so a bedtime either side of midnight averages sensibly.
            if (window.StartUtc is { } start)
                yield return new() { Date = window.Date, Metric = Bedtime, Value = (calendar.ToLocal(start).TimeOfDay.TotalHours + 12) % 24 };
            if (window.EndUtc is { } end)
                yield return new() { Date = window.Date, Metric = WakeTime, Value = calendar.ToLocal(end).TimeOfDay.TotalHours };
        }
    }
}
