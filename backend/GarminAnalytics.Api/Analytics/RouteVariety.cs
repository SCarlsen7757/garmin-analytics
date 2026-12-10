namespace GarminAnalytics;

// Chooses varied route outlines for the decorative print, so a runner who mostly runs the same route still gets a print
// of different shapes. Outlines are compared on the server only; the comparison form is never sent.
public static class RouteVariety
{
    // Two outlines whose points lie on average closer than this, as a share of their spread, count as the same route.
    public const double SameBelow = 0.25;
    // Only the newest outlines are considered, so a history of one repeated route stays cheap to search.
    public const int MaxCandidates = 300;
    private const int SignaturePoints = 64;
    // Outlines are resampled at this spacing, in the unit square, so long straight legs count as much as busy corners.
    private const double Step = 0.04;

    // The outline's comparison form, and how round it is: 0 for a straight line, 1 for a shape as wide as it is long.
    public sealed record Signature(RoutePoint[] Points, double Roundness);

    // The outline turned back to its true heading, centred and scaled by its spread, so two runs of the same route
    // compare alike whatever their stored angle, direction or length. Null when there is nothing to compare.
    public static Signature? Sign(long activityId, IReadOnlyList<List<double[]>> segments)
    {
        var (sin, cos) = Math.SinCos(-RouteShapes.Angle(activityId));
        var points = new List<RoutePoint>();
        foreach (var segment in segments)
        {
            for (var i = 1; i < segment.Count; i++)
            {
                var (a, b) = (Turn(segment[i - 1]), Turn(segment[i]));
                var steps = Math.Max(1, (int)(RouteShapes.Distance(a, b) / Step));
                for (var k = 0; k < steps; k++)
                    points.Add(new(a.X + (b.X - a.X) * k / steps, a.Y + (b.Y - a.Y) * k / steps));
            }
            if (segment.Count > 1)
                points.Add(Turn(segment[^1]));
        }
        if (points.Count < 2)
            return null;
        double mx = points.Average(p => p.X), my = points.Average(p => p.Y);
        double sxx = points.Average(p => (p.X - mx) * (p.X - mx)), syy = points.Average(p => (p.Y - my) * (p.Y - my));
        var sxy = points.Average(p => (p.X - mx) * (p.Y - my));
        var spread = Math.Sqrt(sxx + syy);
        if (spread < 1e-6)
            return null;
        // The spreads along the shape's main axis and across it.
        double half = (sxx + syy) / 2, gap = Math.Sqrt((sxx - syy) * (sxx - syy) / 4 + sxy * sxy);
        var roundness = Math.Sqrt(Math.Max(half - gap, 0) / (half + gap));
        var every = Math.Max(1, points.Count / SignaturePoints);
        var sample = points.Where((_, i) => i % every == 0).Select(p => new RoutePoint((p.X - mx) / spread, (p.Y - my) / spread)).ToArray();
        return new(sample, roundness);

        RoutePoint Turn(double[] p) => new(p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos);
    }

    // How far apart two outlines lie: the average distance from each point to the other outline, taken both ways.
    public static double Distance(Signature a, Signature b) => (Mean(a.Points, b.Points) + Mean(b.Points, a.Points)) / 2;

    private static double Mean(RoutePoint[] from, RoutePoint[] to)
    {
        var sum = 0d;
        foreach (var p in from)
        {
            var nearest = double.MaxValue;
            foreach (var q in to)
                nearest = Math.Min(nearest, (p.X - q.X) * (p.X - q.X) + (p.Y - q.Y) * (p.Y - q.Y));
            sum += Math.Sqrt(nearest);
        }
        return sum / from.Length;
    }

    // Up to limit items, newest first, skipping any whose outline looks like one already chosen; then ordered from the
    // roundest outline to the straightest, so the print gives its largest places to the routes with the most shape.
    public static List<T> Pick<T>(IEnumerable<T> newestFirst, Func<T, Signature?> sign, int limit)
    {
        var picked = new List<(T Item, Signature Signature)>();
        foreach (var item in newestFirst)
        {
            if (picked.Count == limit)
                break;
            if (sign(item) is { } signature && picked.All(p => Distance(p.Signature, signature) >= SameBelow))
                picked.Add((item, signature));
        }
        return picked.OrderByDescending(p => p.Signature.Roundness).Select(p => p.Item).ToList();
    }
}
