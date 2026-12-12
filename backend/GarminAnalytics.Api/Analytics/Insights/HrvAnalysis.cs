namespace GarminAnalytics;

// HRV insights for the Health page. The nightly average is personal and drifts with fitness, so these describe
// its spread over time, Garmin's 7-day average against Garmin's own balanced range, and nights against the
// recent personal median rather than pooling every night into one histogram.
public static class HrvAnalysis
{
    // Fewer nights than this give dots without a box, since quartiles of a handful of nights mislead.
    public const int MinimumBoxNights = 5;
    // A night is compared with the median of the nights in the 28 calendar days before it, if at least 14 were recorded.
    public const int ReferenceDays = 28;
    public const int MinimumReferenceNights = 14;

    // Short spans are one group; up to about six months group by Monday-start week, and longer spans by month.
    public static Bucket? SpreadBucket(DateOnly from, DateOnly to) => (to.DayNumber - from.DayNumber + 1) switch
    {
        <= 13 => null,
        <= 182 => Bucket.Week,
        _ => Bucket.Month,
    };

    // The recorded nights of the range in buckets. The buckets cover only the span from the first to the last recorded
    // night, so years of history from before a watch measured HRV do not squeeze the chart; a bucket without
    // readings inside that span stays listed, so it shows as a gap.
    public static (Bucket? Bucket, List<HrvSpreadBucket> Spread) Spread(IReadOnlyList<Point> nights, DateOnly from, DateOnly to)
    {
        var recorded = nights.Where(p => p.Date >= from && p.Date <= to && p.Value is { } v && double.IsFinite(v)).Select(p => p.Date).ToList();
        if (recorded.Count == 0)
            return (null, []);
        var (first, last) = (recorded.Min(), recorded.Max());
        var bucket = SpreadBucket(first, last);
        var groups = new List<(DateOnly From, DateOnly To)>();
        if (bucket is not { } b)
            groups.Add((first, last));
        else
            for (var start = Metrics.BucketStart(first, b); start <= last; start = Next(start, b))
            {
                var end = Next(start, b).AddDays(-1);
                groups.Add((start < first ? first : start, end > last ? last : end));
            }
        return (bucket, [.. groups.Select(g =>
        {
            var values = Values(nights.Where(p => p.Date >= g.From && p.Date <= g.To));
            return new HrvSpreadBucket(g.From, g.To, values.Count, Box(values));
        })]);
    }

    // Days whose Garmin 7-day average falls below, within or above that day's balanced range. Days without a
    // baseline, such as during Garmin's onboarding, are left out.
    public static HrvBandDays BandDays(IEnumerable<HrvStatus> days)
    {
        var eligible = days.Where(d => d is { WeeklyAvgMs: not null, BalancedLowMs: not null, BalancedHighMs: not null }).ToList();
        var below = eligible.Count(d => d.WeeklyAvgMs < d.BalancedLowMs);
        var above = eligible.Count(d => d.WeeklyAvgMs > d.BalancedHighMs);
        return new(eligible.Count, below, eligible.Count - below - above, above);
    }

    public static List<HrvStatusDay> StatusDays(IEnumerable<HrvStatus> days) =>
        [.. days.OrderBy(d => d.Date).Select(d => new HrvStatusDay(d.Date, d.WeeklyAvgMs, d.BalancedLowMs, d.BalancedHighMs, d.Status))];

    // Each night from `from` through `to` as its difference from the prior 28-day median, grouped by whether a
    // run was recorded the day before. Before the first imported run, a day without one is unknown and left out.
    // `hrv` and `runs` are day points that reach back at least 28 days before `from`.
    public static List<HrvRunGroup> AfterRun(IReadOnlyList<Point> hrv, IReadOnlyList<Point> runs, DateOnly? earliestRun, DateOnly from, DateOnly to)
    {
        var nights = hrv.Where(p => p.Value is { } v && double.IsFinite(v)).ToDictionary(p => p.Date, p => p.Value!.Value);
        var runDays = runs.Where(p => p.Value > 0).Select(p => p.Date).ToHashSet();
        var groups = new Dictionary<HrvRunContext, List<HrvDelta>> { [HrvRunContext.AfterRun] = [], [HrvRunContext.NoRun] = [] };
        foreach (var (date, value) in nights.Where(n => n.Key >= from && n.Key <= to).OrderBy(n => n.Key))
        {
            var previous = date.AddDays(-1);
            HrvRunContext? context = runDays.Contains(previous) ? HrvRunContext.AfterRun
                : earliestRun is { } first && previous >= first ? HrvRunContext.NoRun : null;
            if (context is null)
                continue;
            var reference = Enumerable.Range(1, ReferenceDays).Select(i => date.AddDays(-i))
                .Where(nights.ContainsKey).Select(d => nights[d]).Order().ToList();
            if (reference.Count < MinimumReferenceNights)
                continue;
            groups[context.Value].Add(new(date, value - Quantile(reference, 0.5)));
        }
        return [.. groups.Select(g => new HrvRunGroup(g.Key, g.Value.Count, Box([.. g.Value.Select(d => d.DeltaMs).Order()]), g.Value))];
    }

    // Quartiles by linear interpolation, and whiskers at the furthest readings within 1.5 IQR of the box.
    public static HrvBox? Box(IReadOnlyList<double> sorted)
    {
        if (sorted.Count < MinimumBoxNights)
            return null;
        var (q1, median, q3) = (Quantile(sorted, 0.25), Quantile(sorted, 0.5), Quantile(sorted, 0.75));
        var fence = 1.5 * (q3 - q1);
        return new(sorted.First(v => v >= q1 - fence), q1, median, q3, sorted.Last(v => v <= q3 + fence));
    }

    public static double Quantile(IReadOnlyList<double> sorted, double q)
    {
        var position = (sorted.Count - 1) * q;
        var lower = (int)Math.Floor(position);
        var upper = Math.Min(lower + 1, sorted.Count - 1);
        return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
    }

    private static List<double> Values(IEnumerable<Point> points) =>
        [.. points.Select(p => p.Value ?? double.NaN).Where(double.IsFinite).Order()];

    private static DateOnly Next(DateOnly start, Bucket bucket) => bucket == Bucket.Week ? start.AddDays(7) : start.AddMonths(1);
}
