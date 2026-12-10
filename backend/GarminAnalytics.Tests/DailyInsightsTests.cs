using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class DailyInsightsTests
{
    private static Point P(string date, double? value) => new(DateOnly.Parse(date), value, value is null ? 0 : 1);
    private static List<Point> Days(string start, params double?[] values) =>
        [.. values.Select((v, i) => new Point(DateOnly.Parse(start).AddDays(i), v, v is null ? 0 : 1))];

    [Fact]
    public void StressPairsWithTheNextSleepDateAcrossMonthAndYearBoundaries()
    {
        var pairs = DailyInsights.StressBeforeSleep(
            [P("2025-12-31", 0), P("2026-01-31", 50), P("2026-02-01", null), P("2026-02-02", 30)],
            [P("2026-01-01", 0), P("2026-02-01", 0.5), P("2026-02-02", 1), P("2026-02-03", null)]);
        Assert.Equal([new(new(2025, 12, 31), new(2026, 1, 1), 0, 0), new NextDayPair(new(2026, 1, 31), new(2026, 2, 1), 50, 30)], pairs);
    }

    [Fact]
    public void SleepCompositionUsesOnlyNightsWithEveryStage()
    {
        var sleep = DailyInsights.Composition([Days("2026-10-26", 4, 2, 3), Days("2026-10-26", 2, 1, null), Days("2026-10-26", 1, 1, 1), Days("2026-10-26", 1, 0, 0)]);
        Assert.Equal(2, sleep.Count);
        Assert.Equal([50, 25, 18.75, 6.25], sleep.Shares);
        Assert.Equal([3, 1.5, 1, 0.5], sleep.Hours);
        Assert.Equal(0, DailyInsights.Composition([Days("2026-10-26", 0), Days("2026-10-26", 0), Days("2026-10-26", 0), Days("2026-10-26", 0)]).Count);
    }

    [Fact]
    public void TrendHelpersSmoothAndPairWithoutInventingReadings()
    {
        var rolling = Metrics.RollingMean(Days("2026-03-01", 50, null, 60, 70, null), 7);
        Assert.Equal([null, null, null, 60, 60], rolling.Select(p => p.Value));
        // A trailing total adds the readings in its window and leaves a window without any as a gap, not zero.
        Assert.Equal([5, 8, 10, 7, null], Metrics.RollingSum(Days("2026-03-01", 5, 3, 7, null, null), 2).Select(p => p.Value));
        Assert.Equal([new NextDayPair(new(2026, 2, 28), new(2026, 3, 1), 30, 80)],
            DailyInsights.PairNextDay([P("2026-02-28", 30), P("2026-03-02", 40)], [P("2026-03-01", 80), P("2026-03-03", null)]));
        var weekdays = DailyInsights.WeekdayAverage([P("2026-03-02", 8000), P("2026-03-09", 10000), P("2026-03-03", null)]);
        Assert.Equal(new WeekdayAverage("Mon", 2, 9000), weekdays[0]);
        Assert.Null(weekdays[1].Mean);
        Assert.Equal([new DailyPair(new(2026, 10, 1), 10, 30), new DailyPair(new(2026, 10, 3), 0, 20)],
            DailyInsights.PairReadings([P("2026-10-01", 10), P("2026-10-02", null), P("2026-10-03", 0)], [P("2026-10-03", 20), P("2026-10-01", 30), P("2026-10-02", 40)]));
    }

    [Fact]
    public void CalorieSplitEstimatesSleepFromRestingBurnAndKeepsThePartsAddingUp()
    {
        var split = DailyInsights.CalorieSplit(
            [P("2026-03-01", 2400), P("2026-03-02", 2600), P("2026-03-03", null)],
            [P("2026-03-01", 1800), P("2026-03-02", 1800), P("2026-03-03", 1800)],
            [P("2026-03-01", 8), P("2026-03-02", 8), P("2026-03-03", 8)],
            [P("2026-03-02", 400)]);
        Assert.Equal(2, split.Count);
        // Sleep is 600 both days, and day two moves a 400 kcal run out of daily living (1800 and 1600).
        Assert.Equal([600, 1700, 200], split.Kcal);
        Assert.Equal(100, split.Shares.Sum(), 6);
        Assert.Equal(0, DailyInsights.CalorieSplit([P("2026-03-01", 2400)], [], [], []).Count);
    }

    [Fact]
    public void SleepWindowsCrossMidnightAndDistributionsSkipMissingReadings()
    {
        Assert.Equal([new SleepSpan(new(2026, 10, 1), 23.5, 31), new SleepSpan(new(2026, 10, 2), 25, 32)],
            DailyInsights.SleepWindows([P("2026-10-01", 11.5), P("2026-10-02", 13)], [P("2026-10-01", 7), P("2026-10-02", 8)]));
        var bins = DailyInsights.Distribution([P("2026-01-05", null), P("2026-01-01", 0), P("2026-01-02", 5), P("2026-01-03", 10), P("2026-01-04", double.NaN)], [P("2026-01-01", 0), P("2026-01-02", 10)]);
        Assert.Equal(3, bins.Sum(b => b.Current));
        Assert.Equal(2, bins.Sum(b => b.Comparison));
        Assert.Equal(2, DailyInsights.Distribution([P("2026-01-01", 7), P("2026-01-02", 7), P("2026-01-03", null)], []).Sum(b => b.Current));
        Assert.Empty(DailyInsights.Distribution([P("2026-01-01", null)], []));
        Assert.Equal(0.5, DailyInsights.BinWidth(Metrics.Get("sleep")));
        Assert.Equal(0.1, DailyInsights.BinWidth(Metrics.Get("weight")));
        Assert.Equal(1, DailyInsights.BinWidth(Metrics.Get("hrv")));
    }
}
