using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

// Insights over individual runs, computed where the data and the configured calendar live.
public sealed class RunningInsights(AppDb db, LocalCalendar calendar)
{
    public const int MaxStreakWeeks = 520;
    public static readonly string[] Weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    public static readonly string[] StartWindowNames = ["00–04", "04–08", "08–12", "12–16", "16–20", "20–24"];

    public async Task<RunningInsightsResponse> Running(DateOnly from, DateOnly to, Comparison comparison, CancellationToken ct)
    {
        Analytics.ValidateRange(from, to, calendar.Today);
        var compare = Metrics.ComparisonRange(from, to, comparison);
        var current = await Runs(from, to, ct);
        var previous = compare is { } c ? await Runs(c.From, c.To, ct) : [];
        return new(from, to, compare?.From, compare?.To, calendar.IanaId, Period(current), Period(previous),
            WeeklyRhythm(current), StartWindows(current.Select(x => x.StartedAt), calendar.Zone));
    }

    // Consecutive weeks with a run count over the whole history, and the most recent weeks for the strip.
    public async Task<StreakResponse> Streak(int weeks, CancellationToken ct)
    {
        if (weeks is < 1 or > MaxStreakWeeks)
            throw new RequestValidationException($"Weeks must be between 1 and {MaxStreakWeeks}.");
        var dates = await db.Activities.AsNoTracking().Where(x => x.Sport == ActivitySports.Running).Select(x => x.Date).ToListAsync(ct);
        return Streak(dates, calendar.Today, weeks);
    }

    private Task<List<Activity>> Runs(DateOnly from, DateOnly to, CancellationToken ct) =>
        db.Activities.AsNoTracking().Where(x => x.Sport == ActivitySports.Running && x.Date >= from && x.Date <= to)
            .OrderByDescending(x => x.StartedAt).ThenByDescending(x => x.Id).ToListAsync(ct);

    private static double? Positive(double? value) => value is { } v && double.IsFinite(v) && v > 0 ? v : null;

    // Ascent per kilometre, so longer runs are not automatically hillier. Unknown ascent stays unknown.
    private static double? ClimbPerKm(Activity run) =>
        Positive(run.DistanceKm) is { } km && run.ElevationM is { } m && double.IsFinite(m) && m >= 0 ? m / km : null;

    public static RunningPeriod Period(IReadOnlyList<Activity> runs)
    {
        var points = runs.Select(r => new RunPoint(r.Id, r.Name, r.Date, Positive(r.DistanceKm),
            Positive(Metrics.Pace(r.DistanceKm, r.DurationSeconds)), Positive(r.AverageHr), ClimbPerKm(r))).ToList();
        List<RunPair> Pairs(Func<RunPoint, double?> x, Func<RunPoint, double?> y) =>
            points.Where(p => x(p) is not null && y(p) is not null).Select(p => new RunPair(p.Date, p.Name, x(p)!.Value, y(p)!.Value)).ToList();
        return new(points, Pairs(p => p.Pace, p => p.AverageHr), Pairs(p => p.DistanceKm, p => p.Pace), Pairs(p => p.ClimbPerKm, p => p.Pace));
    }

    // Garmin's activity date is already local, so the weekday comes from it directly.
    public static List<WeekdayShare> WeeklyRhythm(IEnumerable<Activity> runs)
    {
        var seconds = new double[7];
        var counts = new int[7];
        foreach (var run in runs.Where(r => double.IsFinite(r.DurationSeconds) && r.DurationSeconds > 0))
        {
            var day = ((int)run.Date.DayOfWeek + 6) % 7;
            seconds[day] += run.DurationSeconds;
            counts[day]++;
        }
        var total = seconds.Sum();
        return [.. Weekdays.Select((name, i) => new WeekdayShare(name, seconds[i], counts[i], total > 0 ? seconds[i] / total * 100 : 0))];
    }

    // Four-hour windows of the local start time, so daylight saving shifts follow the configured zone.
    public static List<StartWindow> StartWindows(IEnumerable<DateTimeOffset> starts, TimeZoneInfo zone)
    {
        var counts = new int[StartWindowNames.Length];
        foreach (var start in starts)
            counts[TimeZoneInfo.ConvertTime(start, zone).Hour / 4]++;
        var total = counts.Sum();
        return [.. StartWindowNames.Select((name, i) => new StartWindow(name, counts[i], total > 0 ? counts[i] * 100.0 / total : 0))];
    }

    // The current week is still open, so only completed weeks can break a streak. Weeks without runs stay null.
    public static StreakResponse Streak(IEnumerable<DateOnly> runDates, DateOnly today, int weeks)
    {
        var current = Metrics.BucketStart(today, Bucket.Week);
        var counts = runDates.Where(d => d <= today).GroupBy(d => Metrics.BucketStart(d, Bucket.Week)).ToDictionary(g => g.Key, g => g.Count());
        var cursor = counts.ContainsKey(current) ? current : current.AddDays(-7);
        var streak = 0;
        for (; counts.ContainsKey(cursor); cursor = cursor.AddDays(-7))
            streak++;
        var strip = Enumerable.Range(0, weeks).Select(i => current.AddDays(-7 * (weeks - 1 - i)))
            .Select(week => new StreakWeek(week, counts.TryGetValue(week, out var n) ? n : null)).ToList();
        return new(current, streak, strip);
    }
}
