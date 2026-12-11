using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class AnalyticsTests
{
    // The importers and insights name metrics through MetricIds, so every id there must be a metric and back.
    [Fact]
    public void MetricIdsMatchTheRegisteredMetrics()
    {
        var ids = typeof(MetricIds).GetFields().Where(f => f.IsLiteral).Select(f => (string)f.GetRawConstantValue()!).ToList();
        Assert.Equal(Metrics.All.Select(m => m.Id).Order(), ids.Order());
        Assert.Equal(ids.Count, ids.Distinct().Count());
        Assert.All(DailyInsights.SleepMetrics.Concat(DailyInsights.HealthMetrics).Concat(DailyInsights.SleepStages), id => Assert.Contains(id, ids));
    }
    [Theory]
    [InlineData(80200, 80.2)]
    [InlineData(80.2, 80.2)]
    public void WeightNormalizesProviderGramAndKgValues(double input, double expected) => Assert.Equal(expected, WeightSource.WeightKg(input));
    [Theory]
    [InlineData("2026-10-25", "2026-10-19")]
    [InlineData("2026-10-26", "2026-10-26")]
    [InlineData("2026-01-01", "2025-12-29")]
    public void WeeksStartOnMonday(string date, string expected) => Assert.Equal(DateOnly.Parse(expected), Metrics.BucketStart(DateOnly.Parse(date), Bucket.Week));
    [Fact]
    public void PaceUsesTotalTimeAndDistance()
    {
        var d = new DateOnly(2026, 10, 19);
        var runs = new[] { new Activity { Date = d, DistanceKm = 1, DurationSeconds = 300 }, new Activity { Date = d, DistanceKm = 9, DurationSeconds = 3600 } };
        var point = Metrics.Aggregate(Metrics.Get("pace"), d, d, Bucket.Day, [], runs).Single();
        Assert.Equal(6.5, point.Value);
        Assert.Null(Metrics.Pace(0, 100));
    }
    [Fact]
    public void MissingDaysRemainNullAndHealthMeansIgnoreGaps()
    {
        var d = new DateOnly(2026, 10, 19);
        var readings = new[] { new DailyMetric { Date = d, Metric = "hrv", Value = 40 }, new DailyMetric { Date = d.AddDays(2), Metric = "hrv", Value = 60 } };
        Assert.Null(Metrics.Aggregate(Metrics.Get("hrv"), d, d.AddDays(2), Bucket.Day, readings, [])[1].Value);
        var week = Metrics.Aggregate(Metrics.Get("hrv"), d, d.AddDays(6), Bucket.Week, readings, []).Single();
        Assert.Equal(50, week.Value);
        Assert.Equal(2, week.Observations);
    }
    [Fact]
    public void RunCaloriesSumPerDayAndStayMissingWithoutReadings()
    {
        var d = new DateOnly(2026, 10, 19);
        var runs = new[] { new Activity { Date = d, Calories = 300 }, new Activity { Date = d, Calories = 150 }, new Activity { Date = d.AddDays(1) } };
        var days = Metrics.Aggregate(Metrics.Get("runCalories"), d, d.AddDays(2), Bucket.Day, [], runs);
        Assert.Equal(450, days[0].Value);
        Assert.Null(days[1].Value);
        Assert.Null(days[2].Value);
    }
    [Fact]
    public void MonthlyTotalsAndLongestRunHaveDifferentAggregations()
    {
        var d = new DateOnly(2026, 10, 19);
        var runs = new[] { new Activity { Date = d, DistanceKm = 5 }, new Activity { Date = d.AddDays(2), DistanceKm = 15 } };
        Assert.Equal(20, Metrics.Aggregate(Metrics.Get("distance"), d, d.AddDays(6), Bucket.Month, [], runs).Single().Value);
        Assert.Equal(15, Metrics.Aggregate(Metrics.Get("longest"), d, d.AddDays(6), Bucket.Month, [], runs).Single().Value);
    }
    [Theory]
    [InlineData("2026-03-29T00:30:00Z", 1)]
    [InlineData("2026-03-29T01:30:00Z", 3)]
    [InlineData("2026-10-25T00:30:00Z", 2)]
    [InlineData("2026-10-25T01:30:00Z", 2)]
    public void CopenhagenHandlesDst(string utc, int hour) => Assert.Equal(hour, TimeZoneInfo.ConvertTime(DateTimeOffset.Parse(utc), LocalCalendar.Resolve("Europe/Copenhagen")).Hour);
    [Theory]
    [InlineData(null, "Europe/Copenhagen")]
    [InlineData("", "Europe/Copenhagen")]
    [InlineData("America/New_York", "America/New_York")]
    [InlineData(":Asia/Tokyo", "Asia/Tokyo")]
    [InlineData("UTC", "UTC")]
    public void ZoneFollowsTz(string? tz, string expected) => Assert.Equal(expected, new LocalCalendar(LocalCalendar.Resolve(tz), TimeProvider.System).IanaId);
    [Theory]
    [InlineData(null, true)]
    [InlineData("America/New_York", true)]
    [InlineData("Not/AZone", false)]
    public void StartupValidationNamesAnUnknownTz(string? tz, bool valid)
    {
        var result = new AppOptionsValidator().Validate(null, new AppOptions { TimeZone = tz });
        Assert.Equal(valid, result.Succeeded);
        if (!valid)
            Assert.Contains("Not/AZone", result.FailureMessage);
    }
    [Fact]
    public void UnknownTzIsRejected() => Assert.Contains("Not/AZone", Assert.Throws<InvalidOperationException>(() => LocalCalendar.Resolve("Not/AZone")).Message);
    [Fact]
    public void AMetricIsAddedByItsRegistryEntryAlone()
    {
        // A metric of another sport: its entry alone says which activities it reads and how a bucket is reduced.
        var rides = new MetricDefinition("rideDistance", "Riding distance", "km", MetricGroup.Running, Aggregation.Sum, DisplayKind.Number)
        {
            Sport = "cycling",
            FromActivities = xs => xs.Sum(x => x.DistanceKm)
        };
        var d = new DateOnly(2026, 10, 19);
        List<Activity> activities = [
            new() { Date = d, Sport = "cycling", DistanceKm = 40 },
            new() { Date = d.AddDays(1), Sport = "cycling", DistanceKm = 25 },
            new() { Date = d, DistanceKm = 10 }];
        var week = Metrics.Aggregate(rides, d, d.AddDays(6), Bucket.Week, [], activities).Single();
        Assert.Equal(65, week.Value);
        Assert.Equal(2, week.Observations);
        // A metric derived from sleep windows, read in the configured zone.
        var midpoint = new MetricDefinition("sleepMidpoint", "Sleep midpoint", "hour of day", MetricGroup.Sleep, Aggregation.Mean, DisplayKind.ClockTime)
        {
            FromSleepWindow = (w, calendar) => w.StartUtc is { } s && w.EndUtc is { } e ? calendar.ToLocal(s + (e - s) / 2).TimeOfDay.TotalHours : null
        };
        var calendar = new LocalCalendar(LocalCalendar.Resolve("UTC"), TimeProvider.System);
        var readings = Metrics.FromSleepWindows([midpoint], [new() { Date = d, StartUtc = new(2026, 10, 18, 23, 0, 0, TimeSpan.Zero), EndUtc = new(2026, 10, 19, 7, 0, 0, TimeSpan.Zero) }, new() { Date = d.AddDays(1) }], calendar).ToList();
        Assert.Equal(3, Metrics.Aggregate(midpoint, d, d.AddDays(1), Bucket.Day, readings, [])[0].Value);
        Assert.Null(Metrics.Aggregate(midpoint, d, d.AddDays(1), Bucket.Day, readings, [])[1].Value);
    }
}
