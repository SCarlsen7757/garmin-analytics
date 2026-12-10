using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class RunningInsightsTests
{
    private static Activity Run(string date, double km = 5, double seconds = 1500, double? elevation = null, double? hr = null, string name = "Run") =>
        new() { Name = name, Date = DateOnly.Parse(date), DistanceKm = km, DurationSeconds = seconds, ElevationM = elevation, AverageHr = hr };

    [Fact]
    public void StartWindowsFollowTheConfiguredZoneAcrossDaylightSaving()
    {
        DateTimeOffset[] starts =
        [
            new(2026, 7, 1, 6, 0, 0, TimeSpan.Zero), // 08:00 during daylight saving.
            new(2026, 1, 1, 6, 0, 0, TimeSpan.Zero), // 07:00 during winter.
            new(2026, 7, 1, 22, 0, 0, TimeSpan.Zero), // Midnight the next local day.
        ];
        var local = RunningInsights.StartWindows(starts, LocalCalendar.Resolve("Europe/Copenhagen"));
        Assert.Equal([1, 1, 1, 0, 0, 0], local.Select(w => w.Count));
        Assert.Equal(100, local.Sum(w => w.Share), 6);
        Assert.Equal([0, 2, 0, 0, 0, 1], RunningInsights.StartWindows(starts, TimeZoneInfo.Utc).Select(w => w.Count));
        Assert.All(RunningInsights.StartWindows([], TimeZoneInfo.Utc), w => Assert.Equal(0, w.Share));
    }

    [Fact]
    public void WeeklyRhythmUsesTheActivityDateAndSkipsRunsWithoutDuration()
    {
        var rhythm = RunningInsights.WeeklyRhythm([Run("2026-10-26", seconds: 1800), Run("2026-10-26", seconds: 1800), Run("2026-10-25", seconds: 3600), Run("2026-10-27", seconds: 0)]);
        Assert.Equal(new WeekdayShare("Monday", 3600, 2, 50), rhythm[0]);
        Assert.Equal(50, rhythm[6].Share);
        Assert.Equal(0, rhythm[1].Runs);
        Assert.All(RunningInsights.WeeklyRhythm([]), d => Assert.Equal(0, d.Share));
    }

    [Fact]
    public void PacePairsLeaveOutRunsWithMissingReadings()
    {
        var period = RunningInsights.Period(
        [
            Run("2026-10-01", 5, 1800, 0, 150, "Flat"),
            Run("2026-10-02", 10, 4200, 150, null, "Hills"),
            Run("2026-10-03", 8, 2880, null, 0, "Unknown ascent"),
            Run("2026-10-04", 0, 600, 20, 140, "Invalid"),
        ]);
        Assert.Equal([(0.0, 6.0), (15.0, 7.0)], period.Climbing.Select(p => (p.X, p.Y)));
        Assert.Equal([5.0, 10.0, 8.0], period.Distance.Select(p => p.X));
        Assert.Equal(("Flat", 6.0, 150.0), period.HeartRate.Select(p => (p.Name, p.X, p.Y)).Single());
        // Every run is still listed, with its missing readings as nulls rather than zeroes.
        var invalid = period.Runs.Single(r => r.Name == "Invalid");
        Assert.Null(invalid.DistanceKm);
        Assert.Null(invalid.Pace);
        Assert.Null(period.Runs.Single(r => r.Name == "Unknown ascent").AverageHr);
    }

    [Fact]
    public void StreaksCrossYearBoundariesAndAllowAnUnfinishedCurrentWeek()
    {
        DateOnly[] runs = [new(2025, 12, 22), new(2025, 12, 23), new(2025, 12, 30)];
        var streak = RunningInsights.Streak(runs, new(2026, 1, 6), 4);
        Assert.Equal(new DateOnly(2026, 1, 5), streak.CurrentWeek);
        Assert.Equal(2, streak.Streak);
        Assert.Equal([new(new(2025, 12, 15), null), new(new(2025, 12, 22), 2), new(new(2025, 12, 29), 1), new StreakWeek(new(2026, 1, 5), null)], streak.Weeks);
        Assert.Equal(3, RunningInsights.Streak([.. runs, new(2026, 1, 5)], new(2026, 1, 6), 4).Streak);
        Assert.Equal(0, RunningInsights.Streak(runs, new(2026, 1, 12), 4).Streak);
        Assert.Equal(0, RunningInsights.Streak([], new(2026, 1, 6), 1).Streak);
    }
}
