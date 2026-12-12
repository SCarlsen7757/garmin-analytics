using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class DailyReadingsTests
{
    private static Point P(string date, double? value) => new(DateOnly.Parse(date), value, value is null ? 0 : 1);
    private static List<Point> Days(string start, params double?[] values) =>
        [.. values.Select((v, i) => new Point(DateOnly.Parse(start).AddDays(i), v, v is null ? 0 : 1))];

    [Fact]
    public void TrendHelpersSmoothAndPairWithoutInventingReadings()
    {
        var rolling = Metrics.RollingMean(Days("2026-03-01", 50, null, 60, 70, null), 7);
        Assert.Equal([null, null, null, 60, 60], rolling.Select(p => p.Value));
        // A trailing total adds the readings in its window and leaves a window without any as a gap, not zero.
        Assert.Equal([5, 8, 10, 7, null], Metrics.RollingSum(Days("2026-03-01", 5, 3, 7, null, null), 2).Select(p => p.Value));
        Assert.Equal([new DailyPair(new(2026, 10, 1), 10, 30), new DailyPair(new(2026, 10, 3), 0, 20)],
            DailyReadings.PairReadings([P("2026-10-01", 10), P("2026-10-02", null), P("2026-10-03", 0)], [P("2026-10-03", 20), P("2026-10-01", 30), P("2026-10-02", 40)]));
    }

    [Fact]
    public void DistributionsSkipMissingReadings()
    {
        var bins = DailyReadings.Distribution([P("2026-01-05", null), P("2026-01-01", 0), P("2026-01-02", 5), P("2026-01-03", 10), P("2026-01-04", double.NaN)]);
        Assert.Equal(3, bins.Sum(b => b.Count));
        Assert.Equal(2, DailyReadings.Distribution([P("2026-01-01", 7), P("2026-01-02", 7), P("2026-01-03", null)]).Sum(b => b.Count));
        Assert.Empty(DailyReadings.Distribution([P("2026-01-01", null)]));
        Assert.Equal(0.5, DailyReadings.BinWidth(Metrics.Get("sleep")));
        Assert.Equal(0.1, DailyReadings.BinWidth(Metrics.Get("weight")));
        Assert.Equal(1, DailyReadings.BinWidth(Metrics.Get("hrv")));
    }
}
