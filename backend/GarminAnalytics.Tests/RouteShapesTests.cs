using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

// Synthetic routes only: paths are drawn in metres around an arbitrary origin, never a real location.
public class RouteShapesTests
{
    private const double Trim = 250;
    private const double OriginLat = 10, OriginLon = 20;

    // Positions every few metres along straight legs through the given corners, in metres east and north of the origin.
    public static List<RouteFix> Path(params (double X, double Y)[] corners) => Path(OriginLat, OriginLon, corners);

    public static List<RouteFix> Path(double lat0, double lon0, params (double X, double Y)[] corners)
    {
        var fixes = new List<RouteFix>();
        for (var i = 1; i < corners.Length; i++)
        {
            var (a, b) = (corners[i - 1], corners[i]);
            var steps = Math.Max(1, (int)(Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y)) / 4));
            for (var s = i == 1 ? 0 : 1; s <= steps; s++)
                fixes.Add(At(lat0, lon0, a.X + (b.X - a.X) * s / steps, a.Y + (b.Y - a.Y) * s / steps));
        }
        return fixes;
    }

    private static RouteFix At(double lat0, double lon0, double x, double y)
    {
        var lat = lat0 + y / 6371008.8 * 180 / Math.PI;
        var lon = lon0 + x / (6371008.8 * Math.Cos(lat0 * Math.PI / 180)) * 180 / Math.PI;
        return new(lat, lon > 180 ? lon - 360 : lon);
    }

    // A loop of the given radius, starting and ending at its southern point.
    private static (double X, double Y)[] Circle(double radius, double cx, double cy, int laps = 1, double startAngle = -Math.PI / 2) =>
        Enumerable.Range(0, 72 * laps + 1).Select(i => (cx + radius * Math.Cos(startAngle + i * Math.PI / 36), cy + radius * Math.Sin(startAngle + i * Math.PI / 36))).ToArray();

    private static void AssertClearOfEnds(SanitizedRoute route)
    {
        foreach (var fragment in route.Fragments)
        {
            Assert.True(fragment.Count >= 2);
            for (var i = 1; i < fragment.Count; i++)
            {
                Assert.True(RouteShapes.SegmentDistance(route.Start, fragment[i - 1], fragment[i]) > Trim);
                Assert.True(RouteShapes.SegmentDistance(route.End, fragment[i - 1], fragment[i]) > Trim);
            }
        }
    }

    [Fact]
    public void ALoopThatPassesHomeKeepsNoPointOrEdgeNearIt()
    {
        // Two laps of a loop that starts, passes and ends at the same point.
        var route = RouteShapes.Sanitize(Path(Circle(600, 0, 600, laps: 2)), Trim)!;
        AssertClearOfEnds(route);
        // Passing home mid-run removes that stretch, so the laps stay apart rather than being joined.
        Assert.True(route.Fragments.Count >= 2);
    }

    [Fact]
    public void GapsInPositionsAreNeverBridged()
    {
        var fixes = Path((0, 0), (2000, 0));
        fixes.AddRange(Enumerable.Repeat(new RouteFix(null, null), 5));
        fixes.AddRange(Path((2300, 0), (4500, 0)));
        var route = RouteShapes.Sanitize(fixes, Trim)!;
        foreach (var fragment in route.Fragments)
        {
            var xs = fragment.Select(p => p.X - route.Start.X).ToList();
            Assert.False(xs.Min() < 2000 + 1 && xs.Max() > 2300 - 1, "A fragment spans the gap.");
        }
    }

    [Fact]
    public void AJumpBetweenConsecutivePositionsSplitsTheRoute()
    {
        var fixes = Path((0, 0), (2000, 0));
        fixes.AddRange(Path((2400, 0), (4500, 0)));
        var route = RouteShapes.Sanitize(fixes, Trim)!;
        Assert.Equal(2, route.Fragments.Count);
    }

    [Fact]
    public void SimplifiedEdgesNeverCutThroughTheExcludedEnds()
    {
        // Out from home, many laps around it just outside the trim radius, then away: simplification wants to cut
        // straight across the circle and must not.
        var corners = new List<(double X, double Y)> { (0, 0), (0, -320) };
        corners.AddRange(Circle(320, 0, 0, laps: 12));
        corners.Add((0, -2500));
        var route = RouteShapes.Sanitize(Path([.. corners]), Trim)!;
        AssertClearOfEnds(route);
        Assert.True(route.Fragments.Sum(f => f.Count) <= RouteShapes.MaxPoints);
    }

    [Fact]
    public void ARouteAcrossTheAntimeridianStaysContinuous()
    {
        var route = RouteShapes.Sanitize(Path(0, 179.99, (-1500, 0), (1500, 0), (1500, 800)), Trim)!;
        Assert.Single(route.Fragments);
    }

    [Fact]
    public void ShortZeroExtentAndMissingRoutesHaveNoShape()
    {
        Assert.Null(RouteShapes.Shape(Path((0, 0), (900, 0)), 1, Trim)); // 400 m left after trimming both ends.
        Assert.Null(RouteShapes.Shape(Enumerable.Repeat(new RouteFix(OriginLat, OriginLon), 500).ToList(), 1, Trim));
        Assert.Null(RouteShapes.Shape([], 1, Trim));
        Assert.Null(RouteShapes.Shape(Enumerable.Repeat(new RouteFix(null, null), 500).ToList(), 1, Trim));
        Assert.Null(RouteShapes.Shape(Enumerable.Repeat(new RouteFix(0, 0), 500).ToList(), 1, Trim));
    }

    [Fact]
    public void ShapesFitTheUnitSquareWithinThePointBudget()
    {
        // A long zigzag with thousands of positions.
        var corners = Enumerable.Range(0, 60).Select(i => (i * 150d, i % 2 == 0 ? 0d : 900d)).ToArray();
        var shape = RouteShapes.Shape(Path(corners), 42, Trim)!;
        var points = shape.SelectMany(s => s).ToList();
        Assert.True(points.Count <= RouteShapes.MaxPoints);
        Assert.All(points, p => Assert.InRange(p[0], -1, 1));
        Assert.All(points, p => Assert.InRange(p[1], -1, 1));
        // The longer side fills the square.
        Assert.Equal(1, Math.Max(points.Max(p => Math.Abs(p[0])), points.Max(p => Math.Abs(p[1]))), 2);
    }

    [Fact]
    public void ShapesKeepTheirProportions()
    {
        var fixes = Path((0, 0), (3000, 0), (3000, 1000), (1000, 1000));
        var route = RouteShapes.Sanitize(fixes, Trim)!;
        var shape = RouteShapes.Shape(fixes, 9, Trim)!;
        var input = route.Fragments.SelectMany(f => f).ToList();
        var output = shape.SelectMany(s => s).Select(p => new RoutePoint(p[0], p[1])).ToList();
        Assert.Equal(input.Count, output.Count);
        var scale = RouteShapes.Distance(output[0], output[^1]) / RouteShapes.Distance(input[0], input[^1]);
        for (var i = 1; i < input.Count; i++)
            Assert.InRange(RouteShapes.Distance(output[i - 1], output[i]) / RouteShapes.Distance(input[i - 1], input[i]) / scale, 0.99, 1.01);
    }

    [Fact]
    public void RotationIsFixedPerActivity()
    {
        var fixes = Path((0, 0), (3000, 0), (3000, 1000));
        var first = RouteShapes.Shape(fixes, 7, Trim)!;
        var again = RouteShapes.Shape(fixes, 7, Trim)!;
        var other = RouteShapes.Shape(fixes, 8, Trim)!;
        Assert.Equal(first.SelectMany(s => s).SelectMany(p => p), again.SelectMany(s => s).SelectMany(p => p));
        Assert.NotEqual(first.SelectMany(s => s).SelectMany(p => p), other.SelectMany(s => s).SelectMany(p => p));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("100", true)]
    [InlineData("2000", true)]
    [InlineData("99", false)]
    [InlineData("2001", false)]
    [InlineData("far", false)]
    public void TrimDistanceIsValidated(string? value, bool valid)
    {
        var result = new RouteShapeOptionsValidator().Validate(null, new() { Trim = value });
        Assert.Equal(valid, result.Succeeded);
    }
}
