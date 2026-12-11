namespace GarminAnalytics;

// Helpers shared by the sleep, health and explorer insights. Each insight is computed from the same day-bucketed
// series the charts show, so a missing reading stays out of every pair, average and bin rather than counting as zero.
public static class DailyReadings
{
    // Each day's reading; a day the API sent twice keeps its first.
    internal static Dictionary<DateOnly, double?> ByDate(IEnumerable<Point> points) => points.GroupBy(p => p.Date).ToDictionary(g => g.Key, g => g.First().Value);

    internal static bool Usable(double? value, out double v)
    {
        v = value ?? double.NaN;
        return double.IsFinite(v);
    }

    // Half-hour bins for durations and times of day, finer bins for pace and weight.
    public static double BinWidth(MetricDefinition metric) => metric.DisplayKind switch
    {
        DisplayKind.Hours or DisplayKind.ClockTime or DisplayKind.ClockTimeFromNoon => 0.5,
        DisplayKind.Pace => 0.1,
        _ when metric.Id == MetricIds.Weight => 0.1,
        _ => 1,
    };

    public static List<DailyPair> PairReadings(IReadOnlyList<Point> first, IReadOnlyList<Point> second)
    {
        var other = ByDate(second);
        return [.. first.Where(p => Usable(p.Value, out _) && Usable(other.GetValueOrDefault(p.Date), out _))
            .Select(p => new DailyPair(p.Date, p.Value!.Value, other[p.Date]!.Value))];
    }

    // Bins of a round width covering the readings. Missing readings never become zeroes.
    public static List<DistributionBin> Distribution(IEnumerable<Point> readings, double minimumWidth = 0)
    {
        List<double> all = [.. readings.Select(p => p.Value ?? double.NaN).Where(double.IsFinite)];
        if (all.Count == 0)
            return [];
        var (min, max) = (all.Min(), all.Max());
        var raw = Math.Max(minimumWidth, (max - min) / Math.Min(10, Math.Max(1, Math.Ceiling(Math.Sqrt(all.Count)))));
        var power = Math.Pow(10, Math.Floor(Math.Log10(raw == 0 ? 1 : raw)));
        var width = new[] { 1, 2, 5, 10 }.Select(n => n * power).Where(n => n >= raw).DefaultIfEmpty(power * 10).First();
        var start = Math.Floor(min / width) * width;
        var counts = new int[(int)Math.Floor((max - start) / width + 1e-9) + 1];
        foreach (var value in all)
            counts[Math.Min(counts.Length - 1, (int)Math.Floor((value - start) / width + 1e-9))]++;
        return [.. counts.Select((count, i) => new DistributionBin(start + i * width, start + (i + 1) * width, count))];
    }
}
