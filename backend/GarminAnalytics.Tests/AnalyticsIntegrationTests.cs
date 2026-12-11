using System.Text.Json;
using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace GarminAnalytics.Tests;

// Series and overview figures read from a real database.
public sealed class AnalyticsIntegrationTests(DatabaseFixture database) : IntegrationTest(database)
{
    [Fact]
    public async Task RunningMetricsIgnoreOtherSports()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var d = new DateOnly(2026, 10, 26);
        db.Activities.Add(new() { Id = 1, Name = "Run", Date = d, StartedAt = DateTimeOffset.UtcNow, DistanceKm = 10, DurationSeconds = 3000 });
        db.Activities.Add(new() { Id = 2, Sport = "cycling", Name = "Ride", Date = d, StartedAt = DateTimeOffset.UtcNow, DistanceKm = 40, DurationSeconds = 5400 });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        var clock = new FakeTimeProvider(new(2026, 11, 10, 12, 0, 0, TimeSpan.Zero));
        var result = await new Analytics(db, Calendar(clock)).Series(Analytics.ParseMetrics("distance,runs"), d, d, Bucket.Day, TestContext.Current.CancellationToken);
        Assert.Equal(10, result.Series[0].Points.Single().Value);
        Assert.Equal(1, result.Series[1].Points.Single().Value);
    }
    [Fact]
    public async Task OverviewUsesSevenLocalCalendarDaysIncludingToday()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var today = new DateOnly(2026, 10, 27); // Tuesday: Sunday must still count.
        foreach (var offset in new[] { -7, -6, -2, 0, 1 })
            db.Activities.Add(new() { Id = 100 + offset, Date = today.AddDays(offset), StartedAt = new DateTimeOffset(today.AddDays(offset).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero), DistanceKm = 5, DurationSeconds = 1800, ElevationM = 20 });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        var result = await new Analytics(db, Calendar(new FakeTimeProvider(new DateTimeOffset(2026, 10, 27, 12, 0, 0, TimeSpan.Zero)))).Overview(TestContext.Current.CancellationToken);
        Assert.Equal(today.AddDays(-6), result.Last7DaysStart);
        Assert.Equal(3, result.Last7DaysRuns);
        Assert.Equal(15, result.Last7DaysDistanceKm);
        Assert.Equal(5400, result.Last7DaysDurationSeconds);
        Assert.Equal(60, result.Last7DaysElevationM);
    }
    [Fact]
    public async Task TodayFollowsTheConfiguredZone()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        // 02:00 UTC is still the previous evening in New York.
        var clock = new FakeTimeProvider(new(2026, 10, 27, 2, 0, 0, TimeSpan.Zero));
        Assert.Equal(new DateOnly(2026, 10, 27), (await new Analytics(db, Calendar(clock)).Overview(TestContext.Current.CancellationToken)).Today);
        Assert.Equal(new DateOnly(2026, 10, 26), (await new Analytics(db, Calendar(clock, "America/New_York")).Overview(TestContext.Current.CancellationToken)).Today);
    }
    [Fact]
    public async Task SleepTimesFollowTheConfiguredZone()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var d = new DateOnly(2026, 10, 25);
        await NewImport(db, new FakeClient()).Sleep.RefreshAsync(d, d, TestContext.Current.CancellationToken);
        var clock = new FakeTimeProvider(new(2026, 11, 10, 12, 0, 0, TimeSpan.Zero));
        // One import, read under two zones: the times follow TZ without re-importing.
        // The fixture night runs 21:30–05:30 UTC: 23:30–06:30 in Copenhagen (summer time ends that night)
        // and 17:30–01:30 in New York (UTC-4 in October).
        foreach (var (zone, bedtime, wake) in new[] { (LocalCalendar.DefaultZone, 11.5, 6.5), ("America/New_York", 5.5, 1.5) })
        {
            var series = await new Analytics(db, Calendar(clock, zone)).Series(Analytics.ParseMetrics("bedtime,wakeTime"), d, d, Bucket.Day, TestContext.Current.CancellationToken);
            Assert.Equal(bedtime, series.Series[0].Points.Single().Value);
            Assert.Equal(wake, series.Series[1].Points.Single().Value);
            var overview = await new Analytics(db, Calendar(new FakeTimeProvider(new(2026, 10, 26, 12, 0, 0, TimeSpan.Zero)), zone)).Overview(TestContext.Current.CancellationToken);
            Assert.Equal(bedtime, overview.Latest["bedtime"]?.Value);
        }
    }
    [Fact]
    public async Task SeriesReturnsSeveralMetricsInOneRequest()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var d = new DateOnly(2026, 10, 19); // Monday
        db.Metrics.AddRange(
            new DailyMetric { Date = d, Metric = "sleep", Value = 7 },
            new DailyMetric { Date = d.AddDays(1), Metric = "sleep", Value = 8 },
            new DailyMetric { Date = d, Metric = "hrv", Value = 50 },
            new DailyMetric { Date = d, Metric = "steps", Value = 4000 },
            new DailyMetric { Date = d.AddDays(2), Metric = "steps", Value = 6000 },
            new DailyMetric { Date = d, Metric = "stress", Value = 30 });
        db.Activities.Add(new() { Id = 501, Name = "Run", Date = d.AddDays(3), StartedAt = DateTimeOffset.UtcNow, DistanceKm = 10, DurationSeconds = 3000 });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        var clock = new FakeTimeProvider(new(2026, 11, 10, 12, 0, 0, TimeSpan.Zero));
        var result = await new Analytics(db, Calendar(clock)).Series(Analytics.ParseMetrics("sleep,hrv,steps,distance"), d, d.AddDays(13), Bucket.Week, TestContext.Current.CancellationToken);
        Assert.Equal(["sleep", "hrv", "steps", "distance"], result.Series.Select(s => s.Metric.Id));
        var week = result.Series.ToDictionary(s => s.Metric.Id, s => s.Points[0]);
        Assert.Equal(7.5, week["sleep"].Value);
        Assert.Equal(50, week["hrv"].Value);
        Assert.Equal(10000, week["steps"].Value);
        Assert.Equal(10, week["distance"].Value);
        // The second week has no readings or runs: gaps, not zeros.
        Assert.All(result.Series, s => Assert.Null(s.Points[1].Value));
    }
}
