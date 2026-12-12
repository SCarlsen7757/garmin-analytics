using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using GarminAnalytics;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace GarminAnalytics.Tests;

// Exercises the HTTP contract: status codes, problem details and headers.
public sealed class ApiTests(DatabaseFixture fixture) : IClassFixture<DatabaseFixture>
{
    private WebApplicationFactory<Program> Factory(Action<IServiceCollection>? services = null, string? routeTrim = null) => new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
    {
        if (routeTrim is not null)
            b.UseSetting(RouteShapeOptions.TrimVariable, routeTrim);
        // Production, so tests see what a deployment returns rather than Development defaults.
        b.UseEnvironment("Production");
        b.UseSetting("DATABASE_URL", fixture.Container.GetConnectionString());
        b.UseSetting("DisableWorker", "true");
        b.UseSetting("SkipMigrations", "true");
        b.UseSetting("TZ", LocalCalendar.DefaultZone);
        if (services is not null)
            b.ConfigureTestServices(services);
    });

    // The API writes enums as kebab-case names.
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower) } };

    private static async Task<ProblemDetails> Problem(HttpResponseMessage response, HttpStatusCode status)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        return (await response.Content.ReadFromJsonAsync<ProblemDetails>(TestContext.Current.CancellationToken))!;
    }

    [Theory]
    [InlineData("/api/series?metrics=sleep&from=2026-10-10&to=2026-10-01", "Invalid date range")]
    [InlineData("/api/series?metrics=notAMetric&from=2026-10-01&to=2026-10-10", "Unknown metric")]
    [InlineData("/api/series?metrics=sleep&from=2026-10-01&to=2026-10-10&bucket=year", "Bucket must be day, week, or month.")]
    [InlineData("/api/series?metrics=sleep&from=2026-10-01&to=2026-10-10&bucket=7", "Bucket must be")]
    [InlineData("/api/series?metrics=sleep,deep,light,rem,awake,sleepScore,bedtime,wakeTime,hrv,restingHr,stress,steps,weight&from=2026-10-01&to=2026-10-10", "Select between 1 and 12 metrics")]
    [InlineData("/api/activities?limit=1000", "Invalid pagination")]
    [InlineData("/api/routes?limit=11", "Limit must be between 1 and 10.")]
    [InlineData("/api/routes?limit=0", "Limit must be between 1 and 10.")]
    [InlineData("/api/insights/running?from=2026-10-10&to=2026-10-01", "Invalid date range")]
    [InlineData("/api/insights/streak?weeks=0", "Weeks must be between 1 and 520.")]
    [InlineData("/api/insights/sleep?from=2026-10-10&to=2026-10-01", "Invalid date range")]
    [InlineData("/api/insights/health?from=2026-10-10&to=2026-10-01", "Invalid date range")]
    [InlineData("/api/insights/explorer?metrics=sleep,hrv,steps&from=2026-10-01&to=2026-10-10", "Select one or two metrics.")]
    [InlineData("/api/series?metrics=hrv&from=2026-10-01&to=2026-10-10&bucket=week&rolling=7", "A rolling average needs day buckets")]
    [InlineData("/api/series?metrics=hrv&from=2026-10-01&to=2026-10-10&bucket=day&rolling=90", "A rolling average needs day buckets")]
    [InlineData("/api/series?metrics=hrv&from=2026-10-01&to=2026-10-10&bucket=day&rolling=7&rollingKind=sum", "A rolling total needs metrics that are summed.")]
    [InlineData("/api/series?metrics=distance&from=2026-10-01&to=2026-10-10&bucket=day&rollingKind=sum", "A rolling kind needs a number of rolling days.")]
    [InlineData("/api/series?metrics=distance&from=2026-10-01&to=2026-10-10&bucket=day&rolling=7&rollingKind=median", "RollingKind must be")]
    public async Task InvalidRequestsReturnProblemDetails(string url, string detail)
    {
        await using var factory = Factory();
        var problem = await Problem(await factory.CreateClient().GetAsync(url, TestContext.Current.CancellationToken), HttpStatusCode.BadRequest);
        Assert.Equal(400, problem.Status);
        Assert.Contains(detail, problem.Detail);
    }

    [Fact]
    public async Task UnparsableParametersReturnProblemDetails()
    {
        await using var factory = Factory();
        await Problem(await factory.CreateClient().GetAsync("/api/series?metrics=sleep&from=yesterday&to=2026-10-10", TestContext.Current.CancellationToken), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task EnumsUseLowercaseNamesOnTheWire()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 7, Name = "Run", Date = new(2026, 10, 2), StartedAt = new(2026, 10, 2, 7, 0, 0, TimeSpan.Zero), DistanceKm = 5, DurationSeconds = 1500, DetailStatus = DetailStatus.UnsupportedFormat });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var client = factory.CreateClient();
        var series = await client.GetStringAsync("/api/series?metrics=distance&from=2026-10-01&to=2026-10-10&bucket=month", TestContext.Current.CancellationToken);
        Assert.Contains("\"bucket\":\"month\"", series);
        Assert.Contains("\"group\":\"running\"", series);
        Assert.Contains("\"aggregation\":\"sum\"", series);
        var run = await client.GetStringAsync("/api/activities/7", TestContext.Current.CancellationToken);
        Assert.Contains("\"detailStatus\":\"unsupported-format\"", run);
    }

    [Fact]
    public async Task ActivityDetailSendsLapsAndSamplesWithoutStorageKeys()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            var start = new DateTimeOffset(2026, 10, 2, 7, 0, 0, TimeSpan.Zero);
            db.Activities.Add(new()
            {
                Id = 8,
                Name = "Run",
                Date = new(2026, 10, 2),
                StartedAt = start,
                DistanceKm = 2,
                DurationSeconds = 600,
                DetailStatus = DetailStatus.Available,
                Laps = [new() { Index = 1, DistanceKm = 1, DurationSeconds = 300 }, new() { Index = 2, DistanceKm = 1, DurationSeconds = 300 }],
                Samples = [new() { Index = 0, Timestamp = start, DistanceKm = 0, HeartRate = 120 }, new() { Index = 1, Timestamp = start.AddMinutes(10), DistanceKm = 2, HeartRate = 150 }],
            });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var detail = await factory.CreateClient().GetFromJsonAsync<ActivityDetail>("/api/activities/8", Json, TestContext.Current.CancellationToken);
        Assert.Equal([1, 2], detail!.Laps.Select(x => x.Index));
        Assert.Equal([120.0, 150.0], detail.Samples.Select(x => x.HeartRate!.Value));
        var json = await factory.CreateClient().GetStringAsync("/api/activities/8", TestContext.Current.CancellationToken);
        Assert.DoesNotContain("runId", json);
    }

    [Fact]
    public async Task RoutesSendOnlyCurrentNormalizedRunningOutlines()
    {
        await fixture.Clear();
        const string Segments = "[[[-1,0.25],[0.5,-0.75],[1,0]]]";
        await using (var db = fixture.Db())
        {
            Activity Run(long id, int day, string sport = ActivitySports.Running) => new() { Id = id, Sport = sport, Name = "Run", Date = new(2026, 10, day), StartedAt = new(2026, 10, day, 7, 0, 0, TimeSpan.Zero), DistanceKm = 5, DurationSeconds = 1500, DetailStatus = DetailStatus.Available };
            db.Activities.AddRange(Run(1, 2), Run(2, 3), Run(3, 4, "cycling"), Run(4, 5), Run(5, 6));
            db.ActivityRoutes.AddRange(
                new() { ActivityId = 1, ShapeVersion = RouteShapes.Version, TrimMeters = RouteShapeOptions.DefaultTrimMeters, Segments = Segments },
                new() { ActivityId = 2, ShapeVersion = RouteShapes.Version, TrimMeters = 500, Segments = Segments },
                new() { ActivityId = 3, ShapeVersion = RouteShapes.Version, TrimMeters = RouteShapeOptions.DefaultTrimMeters, Segments = Segments },
                new() { ActivityId = 4, ShapeVersion = RouteShapes.Version, TrimMeters = RouteShapeOptions.DefaultTrimMeters, Segments = null },
                new() { ActivityId = 5, ShapeVersion = RouteShapes.Version - 1, TrimMeters = RouteShapeOptions.DefaultTrimMeters, Segments = Segments });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using (var factory = Factory())
        {
            var client = factory.CreateClient();
            // Only the running outline made by the current algorithm and trim is sent; a cycling, a missing, an older
            // and a differently trimmed outline are not.
            var routes = await client.GetFromJsonAsync<List<RouteShape>>("/api/routes", Json, TestContext.Current.CancellationToken);
            Assert.Equal(1, Assert.Single(routes!).Id);
            Assert.All(routes!.SelectMany(r => r.Segments).SelectMany(s => s).SelectMany(p => p), v => Assert.InRange(v, -1, 1));
            var json = await client.GetStringAsync("/api/routes", TestContext.Current.CancellationToken);
            Assert.DoesNotContain("lat", json, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("lon", json, StringComparison.OrdinalIgnoreCase);
            Assert.NotNull((await client.GetFromJsonAsync<ActivityDetail>("/api/activities/1", Json, TestContext.Current.CancellationToken))!.Route);
            Assert.Null((await client.GetFromJsonAsync<ActivityDetail>("/api/activities/4", Json, TestContext.Current.CancellationToken))!.Route);
            var detail = await client.GetStringAsync("/api/activities/1", TestContext.Current.CancellationToken);
            Assert.DoesNotContain("latitude", detail, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("longitude", detail, StringComparison.OrdinalIgnoreCase);
        }
        // A configured trim distance selects the outlines made with it.
        await using (var factory = Factory(routeTrim: "500"))
        {
            var routes = await factory.CreateClient().GetFromJsonAsync<List<RouteShape>>("/api/routes", Json, TestContext.Current.CancellationToken);
            Assert.Equal(2, Assert.Single(routes!).Id);
        }
    }

    [Fact]
    public async Task RoutesSkipOutlinesThatLookAlikeAndPutStraightOnesLast()
    {
        await fixture.Clear();
        (double, double)[] corner = [(0, 0), (3000, 0), (3000, 2000)], zigzag = [(0, 0), (800, 1500), (1600, 0), (2400, 1500), (3200, 0)], straight = [(0, 0), (5000, 0)];
        await using (var db = fixture.Db())
        {
            void Add(long id, int year, (double, double)[] corners)
            {
                db.Activities.Add(new() { Id = id, Sport = ActivitySports.Running, Name = "Run", Date = new(year, 10, 1), StartedAt = new(year, 10, 1, 7, 0, 0, TimeSpan.Zero), DistanceKm = 5, DurationSeconds = 1500, DetailStatus = DetailStatus.Available });
                var shape = RouteShapes.Shape(RouteShapesTests.Path(corners), id, RouteShapeOptions.DefaultTrimMeters);
                db.ActivityRoutes.Add(new() { ActivityId = id, ShapeVersion = RouteShapes.Version, TrimMeters = RouteShapeOptions.DefaultTrimMeters, Segments = JsonSerializer.Serialize(shape) });
            }
            // Runs years apart all count: the print draws from the whole history.
            Add(1, 2018, straight);
            Add(2, 2020, zigzag);
            Add(3, 2024, corner);
            Add(4, 2025, corner);
            Add(5, 2026, straight);
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var client = factory.CreateClient();
        var routes = (await client.GetFromJsonAsync<List<RouteShape>>("/api/routes", Json, TestContext.Current.CancellationToken))!;
        Assert.Equal([2, 4, 5], routes.Select(r => r.Id).Order());
        Assert.Equal(5, routes[^1].Id);
        Assert.Single((await client.GetFromJsonAsync<List<RouteShape>>("/api/routes?limit=1", Json, TestContext.Current.CancellationToken))!);
    }

    [Fact]
    public async Task ActivitiesCanBeFilteredBySport()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 1, Name = "Run", Date = new(2026, 10, 2), StartedAt = new(2026, 10, 2, 7, 0, 0, TimeSpan.Zero), DistanceKm = 5, DurationSeconds = 1500 });
            db.Activities.Add(new() { Id = 2, Sport = "cycling", Name = "Ride", Date = new(2026, 10, 3), StartedAt = new(2026, 10, 3, 7, 0, 0, TimeSpan.Zero), DistanceKm = 30, DurationSeconds = 3600 });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var client = factory.CreateClient();
        Assert.Equal(2, (await client.GetFromJsonAsync<ActivityPage>("/api/activities", Json, TestContext.Current.CancellationToken))!.Total);
        var running = await client.GetFromJsonAsync<ActivityPage>("/api/activities?sport=running", Json, TestContext.Current.CancellationToken);
        Assert.Equal(1, Assert.Single(running!.Items).Id);
    }

    [Fact]
    public async Task RunningInsightsDescribeRunsOfTheSelectedPeriod()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 1, Name = "Morning", Date = new(2026, 10, 5), StartedAt = new(2026, 10, 5, 5, 0, 0, TimeSpan.Zero), DistanceKm = 10, DurationSeconds = 3000, AverageHr = 150, ElevationM = 50 });
            db.Activities.Add(new() { Id = 2, Name = "Earlier", Date = new(2026, 9, 30), StartedAt = new(2026, 9, 30, 16, 0, 0, TimeSpan.Zero), DistanceKm = 5, DurationSeconds = 1800 });
            db.Activities.Add(new() { Id = 3, Sport = "cycling", Name = "Ride", Date = new(2026, 10, 6), StartedAt = new(2026, 10, 6, 7, 0, 0, TimeSpan.Zero), DistanceKm = 30, DurationSeconds = 3600 });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var insights = (await factory.CreateClient().GetFromJsonAsync<RunningInsightsResponse>("/api/insights/running?from=2026-10-01&to=2026-10-07", Json, TestContext.Current.CancellationToken))!;
        // The run before the period and the ride are left out.
        var run = Assert.Single(insights.Period.Runs);
        Assert.Equal((1L, 5.0, 5.0), (run.Id, run.Pace!.Value, run.ClimbPerKm!.Value));
        Assert.Equal((5.0, 150.0), (insights.Period.HeartRate.Single().X, insights.Period.HeartRate.Single().Y));
        // 05:00 UTC is 06:00 in Copenhagen.
        Assert.Equal(1, insights.StartWindows[1].Count);
        Assert.Equal(100, insights.Rhythm[0].Share);
    }

    [Fact]
    public async Task SleepAndHealthInsightsPairReadingsAndLeaveGapsOut()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            var d = new DateOnly(2026, 10, 5);
            db.Metrics.AddRange(
                new DailyMetric { Date = d, Metric = "hrv", Value = 50 }, new DailyMetric { Date = d, Metric = "restingHr", Value = 52 },
                new DailyMetric { Date = d.AddDays(1), Metric = "hrv", Value = 60 },
                new DailyMetric { Date = d, Metric = "stress", Value = 30 }, new DailyMetric { Date = d.AddDays(1), Metric = "bodyBattery", Value = 80 });
            db.HrvStatuses.AddRange(new HrvStatus { Date = d, WeeklyAvgMs = 40, BalancedLowMs = 45, BalancedHighMs = 60, Status = HrvStatusKind.Unbalanced },
                new HrvStatus { Date = d.AddDays(1), WeeklyAvgMs = 50 });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var client = factory.CreateClient();
        var health = (await client.GetFromJsonAsync<HealthInsightsResponse>("/api/insights/health?from=2026-10-05&to=2026-10-11", Json, TestContext.Current.CancellationToken))!;
        Assert.Equal(new DailyPair(new(2026, 10, 5), 50, 52), Assert.Single(health.HrvRestingHr));
        Assert.Equal(new DateOnly(2026, 10, 6), Assert.Single(health.StressNextDayBattery).NextDate);
        // The two recorded nights are one group, too few for a box, and no run history makes every night unknown.
        var hrv = health.Hrv;
        Assert.Null(hrv.SpreadBucket);
        Assert.Equal(new HrvSpreadBucket(new(2026, 10, 5), new(2026, 10, 6), 2, null), Assert.Single(hrv.Spread));
        Assert.Equal(new HrvBandDays(1, 1, 0, 0), hrv.Band);
        Assert.Equal(new HrvStatusDay(new(2026, 10, 5), 40, 45, 60, HrvStatusKind.Unbalanced), hrv.Status[0]);
        Assert.All(hrv.AfterRun, g => Assert.Equal(0, g.Nights));
        Assert.Equal(HealthInsights.Readings.Order(), health.Readings.Keys.Order());
        Assert.Equal(7, health.Readings["hrv"].Count);
        Assert.Null(health.Readings["hrv"][2].Value);

        // The stress reading pairs with no awake minutes the next night, so the sleep insights stay empty.
        var sleep = (await client.GetFromJsonAsync<SleepInsightsResponse>("/api/insights/sleep?from=2026-10-05&to=2026-10-11", Json, TestContext.Current.CancellationToken))!;
        Assert.Equal(SleepInsights.Readings.Order(), sleep.Readings.Keys.Order());
        Assert.Empty(sleep.StressBeforeSleep);
        Assert.Empty(sleep.Windows);
        Assert.Equal(0, sleep.Composition.Count);
        Assert.Empty(sleep.Distribution);
        Assert.Equal(7, sleep.Readings["stress"].Count);

        var explorer = (await client.GetFromJsonAsync<ExplorerInsightsResponse>("/api/insights/explorer?metrics=hrv,restingHr&from=2026-10-05&to=2026-10-11", Json, TestContext.Current.CancellationToken))!;
        Assert.Single(explorer.Pairs);
        Assert.Equal(2, explorer.Distribution.Sum(b => b.Count));

        var series = (await client.GetFromJsonAsync<SeriesResponse>("/api/series?metrics=hrv&from=2026-10-05&to=2026-10-11&bucket=day&rolling=7", Json, TestContext.Current.CancellationToken))!;
        // Two readings never reach the three a rolling average needs.
        Assert.All(Assert.Single(series.Series).Rolling, p => Assert.Null(p.Value));
    }

    [Fact]
    public async Task RollingTotalsReadTheDaysBeforeTheRangeAndLeaveEmptyWindowsAsGaps()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            Activity Run(long id, DateOnly date, double km) =>
                new() { Id = id, Name = "Run", Date = date, StartedAt = new DateTimeOffset(date.ToDateTime(new(7, 0)), TimeSpan.Zero), DistanceKm = km, DurationSeconds = 1500 };
            // One run before the range, one at its start, and none in the last week.
            db.Activities.AddRange(Run(1, new(2026, 9, 28), 4), Run(2, new(2026, 10, 2), 6));
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var factory = Factory();
        var series = (await factory.CreateClient().GetFromJsonAsync<SeriesResponse>("/api/series?metrics=distance&from=2026-10-01&to=2026-10-10&bucket=day&rolling=7&rollingKind=sum", Json, TestContext.Current.CancellationToken))!;
        var rolling = Assert.Single(series.Series).Rolling;
        Assert.Equal(10, rolling.Count);
        Assert.Equal(new DateOnly(2026, 10, 1), rolling[0].Date);
        // 1 Oct already counts the run on 28 Sep, which is before the range.
        Assert.Equal(4, rolling[0].Value);
        Assert.Equal(10, rolling[1].Value);
        Assert.Equal(6, rolling[4].Value);
        // From 9 Oct the window holds no runs, so it is a gap rather than zero.
        Assert.Equal([6, null, null], rolling[^3..].Select(p => p.Value));
    }

    [Fact]
    public async Task StreakListsTheRequestedWeeks()
    {
        await fixture.Clear();
        await using var factory = Factory();
        var streak = (await factory.CreateClient().GetFromJsonAsync<StreakResponse>("/api/insights/streak?weeks=3", Json, TestContext.Current.CancellationToken))!;
        Assert.Equal(0, streak.Streak);
        Assert.Equal(3, streak.Weeks.Count);
        Assert.Equal(streak.CurrentWeek, streak.Weeks[^1].Date);
        Assert.All(streak.Weeks, w => Assert.Null(w.Runs));
    }

    [Fact]
    public async Task ContractExposesNoEntities()
    {
        await using var factory = Factory();
        var contract = await factory.CreateClient().GetStringAsync("/openapi/v1.json", TestContext.Current.CancellationToken);
        foreach (var entity in new[] { "Activity", "ActivityLap", "ActivitySample", "Capability", "SyncJob", "SyncState", "DailyMetric", "RawPayload", "HrvStatus" })
            Assert.DoesNotContain($"\"#/components/schemas/{entity}\"", contract);
    }

    [Fact]
    public async Task MetricsSayHowTheirValuesAreShown()
    {
        await using var factory = Factory();
        using var metrics = JsonDocument.Parse(await factory.CreateClient().GetStringAsync("/api/metrics", TestContext.Current.CancellationToken));
        var display = metrics.RootElement.EnumerateArray().ToDictionary(x => x.GetProperty("id").GetString()!, x => x.GetProperty("displayKind").GetString());
        Assert.Equal("pace", display["pace"]);
        Assert.Equal("hours", display["sleep"]);
        Assert.Equal("clock-time-from-noon", display["bedtime"]);
        Assert.Equal("clock-time", display["wakeTime"]);
        Assert.Equal("number", display["steps"]);
        // How a value is calculated stays in the backend.
        var first = metrics.RootElement[0];
        Assert.False(first.TryGetProperty("fromActivities", out _));
        Assert.False(first.TryGetProperty("sport", out _));
    }

    [Fact]
    public async Task UnknownActivityIsNotFound()
    {
        await fixture.Clear();
        await using var factory = Factory();
        var response = await factory.CreateClient().GetAsync("/api/activities/404", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // Starts normally, then fails once the test turns it on.
    private sealed class FailingClock : TimeProvider
    {
        public bool Fail;
        public override DateTimeOffset GetUtcNow() => Fail ? throw new InvalidOperationException("internal detail that must stay private") : DateTimeOffset.UtcNow;
    }

    [Fact]
    public async Task UnexpectedErrorsHideTheirMessage()
    {
        var clock = new FailingClock();
        await using var factory = Factory(s => s.AddSingleton<TimeProvider>(clock));
        var client = factory.CreateClient();
        clock.Fail = true;
        var response = await client.GetAsync("/api/overview", TestContext.Current.CancellationToken);
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.DoesNotContain("internal detail", body);
    }

    [Fact]
    public async Task ResponsesAreNotCached()
    {
        await using var factory = Factory();
        var response = await factory.CreateClient().GetAsync("/api/config", TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        Assert.True(response.Headers.CacheControl?.NoStore);
    }
}
