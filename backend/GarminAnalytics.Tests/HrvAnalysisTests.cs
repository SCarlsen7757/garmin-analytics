using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class HrvAnalysisTests
{
    private static Point P(string date, double? value) => new(DateOnly.Parse(date), value, value is null ? 0 : 1);
    private static List<Point> Days(string start, params double?[] values) =>
        [.. values.Select((v, i) => new Point(DateOnly.Parse(start).AddDays(i), v, v is null ? 0 : 1))];

    [Fact]
    public void HrvBoxUsesInterpolatedQuartilesAndTukeyWhiskers()
    {
        // Q1 46.5, median 51, Q3 58.5: the upper fence is 76.5, so 90 lies beyond the whisker.
        Assert.Equal(new HrvBox(40, 46.5, 51, 58.5, 60), HrvAnalysis.Box([40, 45, 47, 50, 52, 58, 60, 90]));
        Assert.Null(HrvAnalysis.Box([40, 45, 50, 55]));
        Assert.Equal(2.5, HrvAnalysis.Quantile([1, 2, 3, 4], 0.5));
    }

    [Fact]
    public void HrvSpreadGroupsByRangeLengthAndKeepsEmptyBucketsAsGaps()
    {
        Assert.Null(HrvAnalysis.SpreadBucket(new(2026, 10, 1), new(2026, 10, 13)));
        Assert.Equal(Bucket.Week, HrvAnalysis.SpreadBucket(new(2026, 10, 1), new(2026, 10, 14)));
        Assert.Equal(Bucket.Week, HrvAnalysis.SpreadBucket(new(2026, 1, 1), new(2026, 7, 1)));
        Assert.Equal(Bucket.Month, HrvAnalysis.SpreadBucket(new(2026, 1, 1), new(2026, 7, 2)));

        // From a Thursday: a partial first week with two nights, a full week with five, an empty week, and a last
        // week whose one night ends the span.
        var nights = Days("2026-10-01", [50, null, 48, null, 51, 52, 49, 47, 53, null, .. Enumerable.Repeat<double?>(null, 9), 55]);
        var (bucket, spread) = HrvAnalysis.Spread(nights, new(2026, 10, 1), new(2026, 10, 31));
        Assert.Equal(Bucket.Week, bucket);
        Assert.Equal([(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 4), 2), (new(2026, 10, 5), new(2026, 10, 11), 5), (new(2026, 10, 12), new(2026, 10, 18), 0), (new(2026, 10, 19), new(2026, 10, 20), 1)],
            spread.Select(b => (b.From, b.To, b.Nights)));
        Assert.Null(spread[0].Box);
        Assert.Equal(51, spread[1].Box!.Median);
        Assert.Null(spread[2].Box);

        // Years of range before the first night do not become empty buckets: two weeks of nights are two weekly groups.
        var (recent, groups) = HrvAnalysis.Spread(Days("2026-10-05", [.. Enumerable.Repeat<double?>(50, 14)]), new(2016, 1, 1), new(2026, 12, 31));
        Assert.Equal(Bucket.Week, recent);
        Assert.Equal([new DateOnly(2026, 10, 5), new DateOnly(2026, 10, 12)], groups.Select(g => g.From));
        var (none, empty) = HrvAnalysis.Spread(Days("2026-10-05", null, null), new(2026, 10, 1), new(2026, 10, 31));
        Assert.Null(none);
        Assert.Empty(empty);
    }

    [Fact]
    public void HrvBandDaysLeaveOutDaysWithoutABaseline()
    {
        var d = new DateOnly(2026, 10, 1);
        var band = HrvAnalysis.BandDays([
            new HrvStatus { Date = d, WeeklyAvgMs = 40, BalancedLowMs = 45, BalancedHighMs = 60 },
            new HrvStatus { Date = d.AddDays(1), WeeklyAvgMs = 45, BalancedLowMs = 45, BalancedHighMs = 60 },
            new HrvStatus { Date = d.AddDays(2), WeeklyAvgMs = 61, BalancedLowMs = 45, BalancedHighMs = 60 },
            new HrvStatus { Date = d.AddDays(3), WeeklyAvgMs = 50 },
        ]);
        Assert.Equal(new HrvBandDays(3, 1, 1, 1), band);
    }

    [Fact]
    public void HrvAfterRunComparesWithThePriorMedianAndLeavesUnknownDaysOut()
    {
        // 28 reference nights at 50 ms through 2026-10-28, then three nights to classify.
        var hrv = Days("2026-10-01", [.. Enumerable.Repeat<double?>(50, 28), 56, 44, 47]);
        var runs = new List<Point> { P("2026-10-28", 1), P("2026-10-29", null) };
        var groups = HrvAnalysis.AfterRun(hrv, runs, new(2026, 10, 15), new(2026, 10, 29), new(2026, 10, 31));
        var after = groups.Single(g => g.Context == HrvRunContext.AfterRun);
        var rest = groups.Single(g => g.Context == HrvRunContext.NoRun);
        Assert.Equal([new HrvDelta(new(2026, 10, 29), 6)], after.Points);
        // The reference windows of the 30th and 31st include the nights just classified, but their median stays 50.
        Assert.Equal([new HrvDelta(new(2026, 10, 30), -6), new HrvDelta(new(2026, 10, 31), -3)], rest.Points);
        Assert.Null(rest.Box);

        // Before the first imported run a day without one is unknown, and too few prior nights give no reference.
        Assert.Empty(HrvAnalysis.AfterRun(hrv, [], new(2026, 11, 1), new(2026, 10, 29), new(2026, 10, 31)).SelectMany(g => g.Points));
        Assert.Empty(HrvAnalysis.AfterRun(hrv, runs, new(2026, 10, 1), new(2026, 10, 10), new(2026, 10, 14)).SelectMany(g => g.Points));
    }
}
