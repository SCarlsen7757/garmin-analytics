using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class HealthInsightsTests
{
    private static Point P(string date, double? value) => new(DateOnly.Parse(date), value, value is null ? 0 : 1);

    [Fact]
    public void NextDayPairsAndWeekdayAveragesLeaveMissingReadingsOut()
    {
        Assert.Equal([new NextDayPair(new(2026, 2, 28), new(2026, 3, 1), 30, 80)],
            HealthInsights.PairNextDay([P("2026-02-28", 30), P("2026-03-02", 40)], [P("2026-03-01", 80), P("2026-03-03", null)]));
        var weekdays = HealthInsights.WeekdayAverage([P("2026-03-02", 8000), P("2026-03-09", 10000), P("2026-03-03", null)]);
        Assert.Equal(new WeekdayAverage("Mon", 2, 9000), weekdays[0]);
        Assert.Null(weekdays[1].Mean);
    }

    [Fact]
    public void CalorieSplitEstimatesSleepFromRestingBurnAndKeepsThePartsAddingUp()
    {
        var split = HealthInsights.CalorieSplit(
            [P("2026-03-01", 2400), P("2026-03-02", 2600), P("2026-03-03", null)],
            [P("2026-03-01", 1800), P("2026-03-02", 1800), P("2026-03-03", 1800)],
            [P("2026-03-01", 8), P("2026-03-02", 8), P("2026-03-03", 8)],
            [P("2026-03-02", 400)]);
        Assert.Equal(2, split.Count);
        // Sleep is 600 both days, and day two moves a 400 kcal run out of daily living (1800 and 1600).
        Assert.Equal([600, 1700, 200], split.Kcal);
        Assert.Equal(100, split.Shares.Sum(), 6);
        Assert.Equal(0, HealthInsights.CalorieSplit([P("2026-03-01", 2400)], [], [], []).Count);
    }
}
