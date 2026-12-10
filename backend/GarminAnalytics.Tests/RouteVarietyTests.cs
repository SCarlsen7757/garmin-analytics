using GarminAnalytics;
using Xunit;
using static GarminAnalytics.Tests.RouteShapesTests;

namespace GarminAnalytics.Tests;

// Synthetic routes only, drawn in metres around an arbitrary origin.
public class RouteVarietyTests
{
    private const double Trim = 250;
    private static readonly (double, double)[] Corner = [(0, 0), (3000, 0), (3000, 2000)];
    private static readonly (double, double)[] Zigzag = [(0, 0), (800, 1500), (1600, 0), (2400, 1500), (3200, 0)];
    private static readonly (double, double)[] Straight = [(0, 0), (5000, 0)];

    private static RouteShape Run(long id, params (double, double)[] corners) =>
        new(id, new(2026, 10, 1), 5, RouteShapes.Shape(Path(corners), id, Trim)!);

    private static RouteVariety.Signature Sign(RouteShape run) => RouteVariety.Sign(run.Id, run.Segments)!;

    private static double Apart(RouteShape a, RouteShape b) => RouteVariety.Distance(Sign(a), Sign(b));

    [Fact]
    public void TheSameRouteMatchesWhateverItsStoredAngleDirectionOrLength()
    {
        // Each id stores its outline at a different angle; the comparison turns them back first.
        Assert.InRange(Apart(Run(1, Corner), Run(2, Corner)), 0, 0.05);
        Assert.InRange(Apart(Run(1, Corner), Run(3, [.. Corner.Reverse()])), 0, RouteVariety.SameBelow / 2);
        Assert.InRange(Apart(Run(1, Corner), Run(4, (0, 0), (3600, 0), (3600, 2400))), 0, RouteVariety.SameBelow / 2);
    }

    [Fact]
    public void DifferentRoutesStayApart()
    {
        Assert.True(Apart(Run(1, Corner), Run(2, Zigzag)) > RouteVariety.SameBelow);
        Assert.True(Apart(Run(1, Corner), Run(3, Straight)) > RouteVariety.SameBelow);
        Assert.True(Apart(Run(2, Zigzag), Run(3, Straight)) > RouteVariety.SameBelow);
    }

    [Fact]
    public void StraightRoutesAreTheLeastRound()
    {
        Assert.True(Sign(Run(1, Straight)).Roundness < 0.1);
        Assert.True(Sign(Run(2, Corner)).Roundness > Sign(Run(1, Straight)).Roundness);
    }

    [Fact]
    public void PicksTheNewestOfEachShapeAndPutsStraightRoutesLast()
    {
        var newestFirst = new[] { Run(5, Straight), Run(4, Corner), Run(3, Corner), Run(2, Zigzag), Run(1, Straight) };
        var picked = RouteVariety.Pick(newestFirst, Sign, 10).Select(r => r.Id).ToList();
        Assert.Equal(3, picked.Count);
        Assert.Equal([2, 4], picked.Take(2).Order());
        Assert.Equal(5, picked[^1]);
        Assert.Equal(2, RouteVariety.Pick(newestFirst, Sign, 2).Count);
    }

    [Fact]
    public void NothingToCompareIsSkipped()
    {
        Assert.Null(RouteVariety.Sign(1, []));
        Assert.Null(RouteVariety.Sign(1, [[[0.5, 0.5]]]));
        Assert.Null(RouteVariety.Sign(1, [[[0.5, 0.5], [0.5, 0.5]]]));
    }
}
