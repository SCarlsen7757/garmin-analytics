namespace GarminAnalytics;

// One GPS position from an activity file, in degrees; null when the record had no position.
public readonly record struct RouteFix(double? Latitude, double? Longitude);

// A position in metres east (X) and north (Y) of a route's centroid.
public readonly record struct RoutePoint(double X, double Y);

public sealed record SanitizedRoute(List<List<RoutePoint>> Fragments, RoutePoint Start, RoutePoint End);

// Turns an activity's GPS positions into a decorative route outline that carries no location: the ends are trimmed,
// the shape is simplified, rotated by a fixed angle per activity and scaled into [-1, 1]. A distinctive route may
// still be recognizable; this reduces location clues, it does not anonymize.
public static class RouteShapes
{
    // Raise when the algorithm changes, so stored shapes are computed again from the saved FIT files.
    public const int Version = 1;
    public const int MaxPoints = 150;
    // A step longer than this between consecutive positions is a GPS gap or a jump, never part of the route.
    public const double MaxStepMeters = 100;
    public const double MinFragmentMeters = 50;
    public const double MinRouteMeters = 500;
    private const double EarthRadius = 6371008.8;

    // The outline as separate segments of [x, y] pairs, or null when too little route remains to draw honestly.
    public static List<List<double[]>>? Shape(IReadOnlyList<RouteFix> fixes, long activityId, double trimMeters) =>
        Sanitize(fixes, trimMeters) is { } route ? Fit(route.Fragments, Angle(activityId)) : null;

    // The trimmed and simplified fragments in local metres, with the true start and end they keep clear of.
    public static SanitizedRoute? Sanitize(IReadOnlyList<RouteFix> fixes, double trimMeters)
    {
        var segments = Project(fixes);
        if (segments.Count == 0)
            return null;
        var start = segments[0][0];
        var end = segments[^1][^1];
        var fragments = Trim(segments, start, end, trimMeters).Where(f => Length(f) >= MinFragmentMeters).ToList();
        if (fragments.Sum(Length) < MinRouteMeters)
            return null;
        var simplified = Simplify(fragments, start, end, trimMeters);
        return simplified.Count == 0 ? null : new(simplified, start, end);
    }

    // Splits at missing or invalid positions and at jumps, then projects to local metres around the centroid.
    private static List<List<RoutePoint>> Project(IReadOnlyList<RouteFix> fixes)
    {
        var runs = new List<List<(double Lat, double Lon)>>();
        List<(double Lat, double Lon)>? current = null;
        double? previousLon = null;
        foreach (var fix in fixes)
        {
            if (fix is not { Latitude: { } lat, Longitude: { } lon } || !Valid(lat, lon))
            {
                current = null;
                continue;
            }
            // Unwrap longitudes so a route across the antimeridian stays continuous.
            if (previousLon is { } p)
                lon += Math.Round((p - lon) / 360) * 360;
            previousLon = lon;
            if (current is not null && Meters(current[^1], (lat, lon)) > MaxStepMeters)
                current = null;
            if (current is null)
            {
                current = [];
                runs.Add(current);
            }
            current.Add((lat, lon));
        }
        runs.RemoveAll(r => r.Count < 2);
        if (runs.Count == 0)
            return [];
        var lat0 = runs.SelectMany(r => r).Average(x => x.Lat);
        var lon0 = runs.SelectMany(r => r).Average(x => x.Lon);
        var cos = Math.Cos(lat0 * Math.PI / 180);
        return runs.Select(r => r.Select(x => new RoutePoint(
            (x.Lon - lon0) * Math.PI / 180 * EarthRadius * cos,
            (x.Lat - lat0) * Math.PI / 180 * EarthRadius)).ToList()).ToList();
    }

    private static bool Valid(double lat, double lon) =>
        double.IsFinite(lat) && double.IsFinite(lon) && lat is >= -90 and <= 90 && lon is >= -180 and <= 180 && !(lat == 0 && lon == 0);

    private static double Meters((double Lat, double Lon) a, (double Lat, double Lon) b)
    {
        var cos = Math.Cos((a.Lat + b.Lat) / 2 * Math.PI / 180);
        var dx = (b.Lon - a.Lon) * Math.PI / 180 * EarthRadius * cos;
        var dy = (b.Lat - a.Lat) * Math.PI / 180 * EarthRadius;
        return Math.Sqrt(dx * dx + dy * dy);
    }

    // Removes the first and last trimMeters of connected distance and everything within trimMeters of the start or
    // the end, wherever the route passes there. A removed point or edge ends a fragment; fragments are never joined.
    private static List<List<RoutePoint>> Trim(List<List<RoutePoint>> segments, RoutePoint start, RoutePoint end, double trim)
    {
        var total = segments.Sum(Length);
        var fragments = new List<List<RoutePoint>>();
        var travelled = 0d;
        foreach (var segment in segments)
        {
            List<RoutePoint>? current = null;
            for (var i = 0; i < segment.Count; i++)
            {
                if (i > 0)
                    travelled += Distance(segment[i - 1], segment[i]);
                var p = segment[i];
                var keep = travelled >= trim && travelled <= total - trim && Distance(p, start) > trim && Distance(p, end) > trim;
                // An edge between two kept points can still cut through an excluded circle.
                if (keep && current is { Count: > 0 } && !Clear(current[^1], p, start, end, trim))
                    current = null;
                if (!keep)
                {
                    current = null;
                    continue;
                }
                if (current is null)
                {
                    current = [];
                    fragments.Add(current);
                }
                current.Add(p);
            }
        }
        fragments.RemoveAll(f => f.Count < 2);
        return fragments;
    }

    // Douglas-Peucker per fragment, at the smallest tolerance that meets the point budget. A simplified edge is only
    // accepted when it stays clear of the excluded ends; if the budget still cannot be met, the shortest fragments go.
    private static List<List<RoutePoint>> Simplify(List<List<RoutePoint>> fragments, RoutePoint start, RoutePoint end, double trim)
    {
        var extent = Math.Max(1, fragments.SelectMany(f => f).Max(p => Math.Max(Math.Abs(p.X), Math.Abs(p.Y))));
        var tolerance = extent * 0.002;
        List<List<RoutePoint>> result = [];
        for (var attempt = 0; attempt < 16; attempt++, tolerance *= 1.6)
        {
            result = fragments.Select(f => Reduce(f, tolerance, start, end, trim)).ToList();
            if (result.Sum(f => f.Count) <= MaxPoints)
                return result;
        }
        var ordered = result.OrderByDescending(Length).ToList();
        var kept = new List<List<RoutePoint>>();
        var count = 0;
        foreach (var fragment in ordered)
        {
            if (count + fragment.Count > MaxPoints)
                continue;
            kept.Add(fragment);
            count += fragment.Count;
        }
        // Restore route order so segments read as the run went.
        return result.Where(kept.Contains).ToList();
    }

    private static List<RoutePoint> Reduce(List<RoutePoint> points, double tolerance, RoutePoint start, RoutePoint end, double trim)
    {
        var keep = new bool[points.Count];
        keep[0] = keep[^1] = true;
        var stack = new Stack<(int From, int To)>();
        stack.Push((0, points.Count - 1));
        while (stack.Count > 0)
        {
            var (from, to) = stack.Pop();
            if (to - from < 2)
                continue;
            var farthest = from + 1;
            var max = -1d;
            for (var i = from + 1; i < to; i++)
            {
                var d = SegmentDistance(points[i], points[from], points[to]);
                if (d > max)
                {
                    max = d;
                    farthest = i;
                }
            }
            if (max <= tolerance && Clear(points[from], points[to], start, end, trim))
                continue;
            keep[farthest] = true;
            stack.Push((from, farthest));
            stack.Push((farthest, to));
        }
        return points.Where((_, i) => keep[i]).ToList();
    }

    private static bool Clear(RoutePoint a, RoutePoint b, RoutePoint start, RoutePoint end, double trim) =>
        SegmentDistance(start, a, b) > trim && SegmentDistance(end, a, b) > trim;

    // Rotates, then fits the combined bounds uniformly into [-1, 1] around the origin.
    private static List<List<double[]>>? Fit(List<List<RoutePoint>> fragments, double angle)
    {
        var (sin, cos) = Math.SinCos(angle);
        var rotated = fragments.Select(f => f.Select(p => new RoutePoint(p.X * cos - p.Y * sin, p.X * sin + p.Y * cos)).ToList()).ToList();
        var all = rotated.SelectMany(f => f).ToList();
        double minX = all.Min(p => p.X), maxX = all.Max(p => p.X), minY = all.Min(p => p.Y), maxY = all.Max(p => p.Y);
        var size = Math.Max(maxX - minX, maxY - minY);
        if (size < 1)
            return null;
        double cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, scale = 2 / size;
        return rotated.Select(f => f.Select(p => new[]
        {
            Math.Clamp(Math.Round((p.X - cx) * scale, 3), -1, 1),
            Math.Clamp(Math.Round((p.Y - cy) * scale, 3), -1, 1),
        }).ToList()).ToList();
    }

    // A fixed angle per activity, so the outline stays recognizable to its owner across visits but does not point north.
    public static double Angle(long activityId)
    {
        var z = unchecked((ulong)activityId + 0x9E3779B97F4A7C15UL);
        z = unchecked((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL);
        z = unchecked((z ^ (z >> 27)) * 0x94D049BB133111EBUL);
        z ^= z >> 31;
        return z / (double)ulong.MaxValue * 2 * Math.PI;
    }

    private static double Length(List<RoutePoint> points)
    {
        var sum = 0d;
        for (var i = 1; i < points.Count; i++)
            sum += Distance(points[i - 1], points[i]);
        return sum;
    }

    public static double Distance(RoutePoint a, RoutePoint b) => Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y));

    public static double SegmentDistance(RoutePoint p, RoutePoint a, RoutePoint b)
    {
        double dx = b.X - a.X, dy = b.Y - a.Y, lengthSquared = dx * dx + dy * dy;
        if (lengthSquared == 0)
            return Distance(p, a);
        var t = Math.Clamp(((p.X - a.X) * dx + (p.Y - a.Y) * dy) / lengthSquared, 0, 1);
        return Distance(p, new(a.X + t * dx, a.Y + t * dy));
    }
}
