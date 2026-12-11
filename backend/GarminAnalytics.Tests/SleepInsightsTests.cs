using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class SleepInsightsTests
{
    private static Point P(string date, double? value) => new(DateOnly.Parse(date), value, value is null ? 0 : 1);
    private static List<Point> Days(string start, params double?[] values) =>
        [.. values.Select((v, i) => new Point(DateOnly.Parse(start).AddDays(i), v, v is null ? 0 : 1))];

    [Fact]
    public void StressPairsWithTheNextSleepDateAcrossMonthAndYearBoundaries()
    {
        var pairs = SleepInsights.StressBeforeSleep(
            [P("2025-12-31", 0), P("2026-01-31", 50), P("2026-02-01", null), P("2026-02-02", 30)],
            [P("2026-01-01", 0), P("2026-02-01", 0.5), P("2026-02-02", 1), P("2026-02-03", null)]);
        Assert.Equal([new(new(2025, 12, 31), new(2026, 1, 1), 0, 0), new NextDayPair(new(2026, 1, 31), new(2026, 2, 1), 50, 30)], pairs);
    }

    [Fact]
    public void SleepCompositionUsesOnlyNightsWithEveryStage()
    {
        var sleep = SleepInsights.Composition([Days("2026-10-26", 4, 2, 3), Days("2026-10-26", 2, 1, null), Days("2026-10-26", 1, 1, 1), Days("2026-10-26", 1, 0, 0)]);
        Assert.Equal(2, sleep.Count);
        Assert.Equal([50, 25, 18.75, 6.25], sleep.Shares);
        Assert.Equal([3, 1.5, 1, 0.5], sleep.Hours);
        Assert.Equal(0, SleepInsights.Composition([Days("2026-10-26", 0), Days("2026-10-26", 0), Days("2026-10-26", 0), Days("2026-10-26", 0)]).Count);
    }

    [Fact]
    public void SleepWindowsCrossMidnight() =>
        Assert.Equal([new SleepSpan(new(2026, 10, 1), 23.5, 31), new SleepSpan(new(2026, 10, 2), 25, 32)],
            SleepInsights.SleepWindows([P("2026-10-01", 11.5), P("2026-10-02", 13)], [P("2026-10-01", 7), P("2026-10-02", 8)]));
}
