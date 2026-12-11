using System.Text.Json;
using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Testcontainers.PostgreSql;
using Xunit;

namespace GarminAnalytics.Tests;

public sealed class DatabaseFixture : IAsyncLifetime
{
    public readonly PostgreSqlContainer Container = new PostgreSqlBuilder("postgres:19-alpine").Build();
    public async ValueTask InitializeAsync()
    {
        await Container.StartAsync();
        await using var db = Db();
        await db.Database.MigrateAsync();
    }
    public ValueTask DisposeAsync() => Container.DisposeAsync();
    public AppDb Db() => new(new DbContextOptionsBuilder<AppDb>().UseNpgsql(Container.GetConnectionString()).Options);
    public async Task Clear()
    {
        await using var db = Db();
        await db.Database.ExecuteSqlRawAsync("TRUNCATE \"Metrics\", \"Activities\", \"ActivityLaps\", \"ActivitySamples\", \"Payloads\", \"Jobs\", \"SyncStates\", \"SourceCheckpoints\", \"SleepWindows\", \"Capabilities\" CASCADE");
    }
}
public class IntegrationTests(DatabaseFixture fixture) : IClassFixture<DatabaseFixture>
{
    [Fact]
    public async Task ActivitiesKeepTheirSportAndGarminType()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var client = new FakeClient { ActivityList = """[{"activityId":321,"activityName":"Ridge loop","activityType":{"typeKey":"trail_running"},"startTimeGMT":"2026-10-25T08:00:00Z","startTimeLocal":"2026-10-25T09:00:00","distance":12000,"duration":5400}]""" };
        await NewImport(db, client).Running.Page(0, null, TestContext.Current.CancellationToken);
        Assert.Contains("activityType=running", client.ActivityPath);
        var activity = await db.Activities.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal(ActivitySports.Running, activity.Sport);
        Assert.Equal("trail_running", activity.TypeKey);
    }

    [Fact]
    public async Task DetailsReadASavedFitFileWithoutDownloadingIt()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var activity = new Activity { Id = 654, Name = "Run", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow };
        db.Activities.Add(activity);
        db.Payloads.Add(new() { Key = "fit/654", Json = "{}", File = [1, 2, 3], RetrievedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        var client = new FakeClient();
        await NewImport(db, client).Details.Details(activity, TestContext.Current.CancellationToken);
        Assert.Equal(0, client.Downloads);
        // The saved bytes are not a FIT file, which proves they were the ones read.
        Assert.Equal(DetailStatus.UnsupportedFormat, activity.DetailStatus);
    }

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
    public async Task EnumsAreStoredAsKebabCaseNamesAndConstrained()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        db.Activities.Add(new() { Id = 1, Name = "Run", Date = new(2026, 10, 2), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.UnsupportedFormat });
        db.Capabilities.Add(new() { Name = "sleep", Status = CapabilityStatus.AvailableNoData, CheckedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        var ct = TestContext.Current.CancellationToken;
        Assert.Equal("unsupported-format", await db.Database.SqlQuery<string>($"SELECT \"DetailStatus\" AS \"Value\" FROM \"Activities\"").SingleAsync(ct));
        Assert.Equal("available-no-data", await db.Database.SqlQuery<string>($"SELECT \"Status\" AS \"Value\" FROM \"Capabilities\"").SingleAsync(ct));
        var error = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlRawAsync("UPDATE \"Activities\" SET \"DetailStatus\" = 'done'", ct));
        Assert.Equal("CK_Activities_DetailStatus", error.ConstraintName);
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

    private static readonly IOptions<GarminOptions> Garmin = Options.Create(new GarminOptions { ApiKey = "fixture" });
    private static LocalCalendar Calendar(TimeProvider? time = null, string zone = LocalCalendar.DefaultZone) => new(LocalCalendar.Resolve(zone), time ?? TimeProvider.System);
    private static Import NewImport(AppDb db, IGarminClient client, ImportHistory? history = null) => new(db, client, history ?? new(ImportHistory.Earliest));
    // The import sources over one database context, as the worker's scope would build them.
    private sealed class Import
    {
        public readonly ActivityListSource Running;
        public readonly DailySummarySource Health;
        public readonly SleepSource Sleep;
        public readonly HrvSource Hrv;
        public readonly WeightSource Weight;
        public readonly DetailImporter Details;
        public readonly PayloadReprocessor Reprocessor;
        public Import(AppDb db, IGarminClient client, ImportHistory history)
        {
            var store = new ImportStore(db, TimeProvider.System);
            var garmin = new GarminFetcher(db, client, TimeProvider.System, store);
            Running = new(ActivitySports.Running, garmin, store, db, Calendar(), history);
            Health = new(garmin, store, history);
            Sleep = new(garmin, store, history);
            Hrv = new(garmin, store, history);
            Weight = new(garmin, store, history);
            Details = new(db, garmin, store, Options.Create(new RouteShapeOptions()), NullLogger<DetailImporter>.Instance);
            Reprocessor = new(db, [Running, Health, Sleep, Hrv, Weight], store, NullLogger<PayloadReprocessor>.Instance);
        }
        public async Task Wellness(DateOnly from, DateOnly to, CancellationToken ct)
        {
            await Sleep.RefreshAsync(from, to, ct);
            await Hrv.RefreshAsync(from, to, ct);
            await Weight.RefreshAsync(from, to, ct);
        }
    }
    private ServiceProvider Services(IGarminClient client, SystemTelemetry? telemetry = null, Action<IServiceCollection>? configure = null)
    {
        var services = new ServiceCollection().AddLogging().AddSingleton(TimeProvider.System).AddSingleton(Garmin).AddSingleton(Calendar())
            .AddSingleton(client).AddDbContext<AppDb>(o => o.UseNpgsql(fixture.Container.GetConnectionString()))
            .AddScoped<Analytics>().AddScoped<SyncCoordinator>().AddImportSources();
        if (telemetry is not null)
            services.AddSingleton(telemetry);
        configure?.Invoke(services);
        return services.BuildServiceProvider();
    }
    // Marks the history of every built-in source as imported, except the ones named.
    private static void CompleteHistory(AppDb db, params string[] except)
    {
        foreach (var source in new[] { "activities:running", "daily-summary", "sleep", "hrv", "weight" }.Except(except))
            db.SourceCheckpoints.Add(new() { Source = source, Complete = true, LastSuccess = DateTimeOffset.UtcNow });
    }
    // A mapper that cannot read its records; the import carries on without them.
    private sealed class BrokenMapper : IPayloadMapper
    {
        public string Name => "broken";
        public int MapperVersion => 1;
        public Task MapAsync(JsonElement row, CancellationToken ct) => throw new InvalidOperationException("Unreadable");
    }
    // Stands in for a newly added kind of Garmin data: three steps of history.
    private sealed class FakeSource : IImportSource
    {
        public int Steps;
        public string Name => "fake";
        public string Label => "Fake";
        public int Priority => 0;
        public Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct) => Task.CompletedTask;
        public Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
        {
            Steps++;
            checkpoint.Offset++;
            checkpoint.Complete = checkpoint.Offset == 3;
            return Task.CompletedTask;
        }
        public string Describe(SourceCheckpoint checkpoint) => $"{checkpoint.Offset} steps";
    }
    private static SyncWorker Worker(ServiceProvider services, IOptions<GarminOptions>? garmin = null) =>
        new(services.GetRequiredService<IServiceScopeFactory>(), garmin ?? Garmin, Calendar(), TimeProvider.System, services.GetRequiredService<ILogger<SyncWorker>>(), new SystemTelemetry(TimeProvider.System));
    private sealed class FakeClient : IGarminClient
    {
        public bool FailHrv;
        public bool EmptyHrv;
        public bool DenyWeight;
        public int ActivityCalls;
        public int Downloads;
        public string? ActivityPath;
        public string? ActivityList;
        public readonly List<string> Paths = [];
        public Task<byte[]?> Download(long id, CancellationToken ct)
        {
            Downloads++;
            return Task.FromResult<byte[]?>(null);
        }
        public Task<JsonElement?> Json(string path, CancellationToken ct)
        {
            Paths.Add(path);
            if (path.Contains("hrv") && EmptyHrv)
                return Task.FromResult<JsonElement?>(null);
            if (path.Contains("hrv") && FailHrv)
                throw new GarminException(429, "Limited", TimeSpan.FromSeconds(60));
            if (path.Contains("weight") && DenyWeight)
                throw new GarminException(403, "Unavailable");
            var json = "[]";
            if (path.Contains("dailysummaries"))
                json = """{"data":[{"calendarDate":"2026-10-25","heartRate":{"restingValue":51},"stress":{"avgLevel":-1},"movement":{"steps":{"value":8000}}}]}""";
            if (path.Contains("sleep"))
                json = """[{"calendarDate":"2026-10-25","sleepTimeSeconds":25200,"sleepStartTimestampGMT":"2026-10-24T21:30:00Z","sleepEndTimestampGMT":"2026-10-25T05:30:00Z","sleepScores":{"overall":{"value":80}}}]""";
            if (path.Contains("hrv"))
                json = """{"hrvSummaries":[{"calendarDate":"2026-10-25","lastNightAvg":48}]}""";
            if (path.Contains("weight"))
                json = """{"dailyWeightSummaries":[{"summaryDate":"2026-10-25","latestWeight":{"weight":80200}}]}""";
            if (path.Contains("activitylist"))
            {
                ActivityCalls++;
                ActivityPath = path;
                json = ActivityList ?? """[{"activityId":123,"activityName":"Fixture run","startTimeGMT":"2026-10-25T08:00:00Z","startTimeLocal":"2026-10-25T09:00:00","distance":5000,"duration":1800,"averageHR":140}]""";
            }
            return Task.FromResult<JsonElement?>(JsonDocument.Parse(json).RootElement.Clone());
        }
    }
    [Fact]
    public async Task NewPendingFilesAreProcessedAfterHistoryWasComplete()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.SyncStates.Add(new() { LastSuccess = DateTimeOffset.UtcNow });
            CompleteHistory(db);
            db.Activities.Add(new() { Id = 992, Name = "Pending file", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var services = Services(new FakeClient());
        using var worker = Worker(services);
        await worker.Tick(TestContext.Current.CancellationToken);
        await using var check = fixture.Db();
        Assert.Equal(DetailStatus.Unavailable, (await check.Activities.SingleAsync(TestContext.Current.CancellationToken)).DetailStatus);
        // The System page notes the activity Garmin had no file for.
        await using var scope = services.CreateAsyncScope();
        Assert.Equal("1 without a readable file", await scope.ServiceProvider.GetRequiredService<ActivityFileSource>().NoteAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task OlderDetailsAreReReadFromTheSavedFitFile()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 993, Name = "Imported earlier", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.Available });
            db.ActivityLaps.Add(new() { ActivityId = 993, Index = 1, DistanceKm = 1, DurationSeconds = 300, AverageHr = 140 });
            db.Payloads.Add(new() { Key = "fit/993", File = FitTests.SyntheticFit(), RetrievedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using (var db = fixture.Db())
        {
            var importer = NewImport(db, new FakeClient()).Details;
            Assert.True(await importer.RefreshDetails(TestContext.Current.CancellationToken));
            Assert.False(await importer.RefreshDetails(TestContext.Current.CancellationToken));
        }
        await using var check = fixture.Db();
        var lap = await check.ActivityLaps.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal(171, lap.AverageCadence);
        Assert.Equal(12, lap.AscentM);
        Assert.Equal(169, (await check.ActivitySamples.SingleAsync(TestContext.Current.CancellationToken)).Cadence);
        Assert.Equal(FitReader.Version, (await check.Activities.SingleAsync(TestContext.Current.CancellationToken)).DetailVersion);
    }

    [Fact]
    public async Task RouteOutlinesAreComputedFromSavedFitFilesAndAgainWhenTheTrimChanges()
    {
        await fixture.Clear();
        var ct = TestContext.Current.CancellationToken;
        await using (var db = fixture.Db())
        {
            db.Activities.Add(new() { Id = 801, Name = "Loop", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.Available, DetailVersion = FitReader.Version });
            db.Activities.Add(new() { Id = 802, Name = "Treadmill", Date = new(2026, 10, 24), StartedAt = DateTimeOffset.UtcNow, DetailStatus = DetailStatus.Available, DetailVersion = FitReader.Version });
            db.Payloads.Add(new() { Key = "fit/801", File = FitTests.GpsFit(RouteShapesTests.Path((0, 0), (3000, 0), (3000, 1000))), RetrievedAt = DateTimeOffset.UtcNow });
            db.Payloads.Add(new() { Key = "fit/802", File = FitTests.SyntheticFit(), RetrievedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(ct);
        }
        await using (var db = fixture.Db())
        {
            var details = NewImport(db, new FakeClient()).Details;
            Assert.True(await details.RefreshRoutes(ct));
            Assert.False(await details.RefreshRoutes(ct));
        }
        await using (var check = fixture.Db())
        {
            var routes = await check.ActivityRoutes.OrderBy(x => x.ActivityId).ToListAsync(ct);
            Assert.Equal([801L, 802L], routes.Select(x => x.ActivityId));
            Assert.All(routes, r => Assert.Equal((RouteShapes.Version, RouteShapeOptions.DefaultTrimMeters), (r.ShapeVersion, r.TrimMeters)));
            Assert.NotNull(routes[0].Segments);
            // A run without GPS is recorded as having no outline, so it is not tried again.
            Assert.Null(routes[1].Segments);
        }
        await using (var db = fixture.Db())
        {
            var store = new ImportStore(db, TimeProvider.System);
            var details = new DetailImporter(db, new GarminFetcher(db, new FakeClient(), TimeProvider.System, store), store, Options.Create(new RouteShapeOptions { Trim = "400" }), NullLogger<DetailImporter>.Instance);
            Assert.True(await details.RefreshRoutes(ct));
            Assert.False(await details.RefreshRoutes(ct));
        }
        await using var after = fixture.Db();
        Assert.All(await after.ActivityRoutes.ToListAsync(ct), r => Assert.Equal(400, r.TrimMeters));
    }

    [Fact]
    public async Task SystemStatusExposesOnlyOperationalDataAndDoesNotCreateJobs()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        db.SyncStates.Add(new());
        CompleteHistory(db, "sleep");
        db.SourceCheckpoints.Add(new() { Source = "sleep", Cursor = new(2026, 9, 1), LastSuccess = DateTimeOffset.UtcNow });
        db.Activities.Add(new() { Id = 991, Name = "Private route name", Date = new(2026, 10, 25), StartedAt = DateTimeOffset.UtcNow, DistanceKm = 12.345, DetailStatus = DetailStatus.Pending });
        db.Metrics.Add(new() { Date = new(2026, 10, 25), Metric = "restingHr", Value = 53.21 });
        db.Jobs.Add(new() { RequestedAt = DateTimeOffset.UtcNow.AddMinutes(-2), CompletedAt = DateTimeOffset.UtcNow, Status = JobStatus.Completed });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        await using var services = Services(new FakeClient());
        await using var scope = services.CreateAsyncScope();
        var status = await SystemEndpoints.Read(db, scope.ServiceProvider.GetRequiredService<ImportProgress>(), new ImportHistory(ImportHistory.Earliest), new SystemTelemetry(TimeProvider.System), Garmin, Options.Create(new AppOptions()), TimeProvider.System, TestContext.Current.CancellationToken);
        Assert.Equal(ServiceState.Connected, status.Database);
        Assert.Equal(6, status.Checkpoints.Count);
        Assert.Equal(CheckpointState.InProgress, status.Checkpoints.Single(x => x.Name == "Sleep").Status);
        Assert.Null(status.Checkpoints.Single(x => x.Name == "Activity files").Note);
        Assert.Equal(CheckpointState.Pending, status.Checkpoints.Single(x => x.Name == "Activity files").Status);
        // One activity, its file still pending; sleep has reached September of this year out of history back to 2000.
        Assert.Equal(0, status.Checkpoints.Single(x => x.Name == "Activity files").Progress);
        Assert.InRange(status.Checkpoints.Single(x => x.Name == "Sleep").Progress!.Value, 0.001, 0.2);
        Assert.Equal(1, status.Checkpoints.Single(x => x.Name == "HRV").Progress);
        Assert.InRange(status.ImportProgress!.Value, 0.5, 0.99);
        Assert.Equal(ImportHistory.Earliest, status.HistoryStart);
        Assert.Null(status.NextRetry);
        Assert.Equal(1, await db.Jobs.CountAsync(TestContext.Current.CancellationToken));
        var json = JsonSerializer.Serialize(status);
        Assert.DoesNotContain("Private route name", json);
        Assert.DoesNotContain("12.345", json);
        Assert.DoesNotContain("53.21", json);
        Assert.DoesNotContain("fixture", json);
    }

    [Fact]
    public async Task ImportsAreIdempotentAndSleepKeepsGarminDate()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var importer = NewImport(db, new FakeClient());
        var d = new DateOnly(2026, 10, 25);
        for (var i = 0; i < 2; i++)
        {
            await importer.Health.RefreshAsync(d, d, TestContext.Current.CancellationToken);
            await importer.Wellness(d, d, TestContext.Current.CancellationToken);
            await importer.Running.Page(0, null, TestContext.Current.CancellationToken);
        }
        Assert.Equal(1, await db.Activities.CountAsync(TestContext.Current.CancellationToken));
        Assert.Equal(7, (await db.Metrics.SingleAsync(x => x.Metric == "sleep", TestContext.Current.CancellationToken)).Value);
        Assert.All(await db.Metrics.ToListAsync(TestContext.Current.CancellationToken), x => Assert.Equal(d, x.Date));
        Assert.False(await db.Metrics.AnyAsync(x => x.Metric == "stress", TestContext.Current.CancellationToken));
        Assert.Equal(80.2, (await db.Metrics.SingleAsync(x => x.Metric == "weight", TestContext.Current.CancellationToken)).Value);
        // Bedtime is not stored: the night's instants are, under Garmin's date.
        Assert.False(await db.Metrics.AnyAsync(x => x.Metric == "bedtime", TestContext.Current.CancellationToken));
        var window = await db.SleepWindows.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal(d, window.Date);
        Assert.Equal(new DateTimeOffset(2026, 10, 24, 21, 30, 0, TimeSpan.Zero), window.StartUtc);
        // Each record is stored on its own, keyed by what it describes, with the mapper version that read it.
        var payloads = await db.Payloads.OrderBy(x => x.Key).Select(x => new { x.Key, x.Source, x.MapperVersion }).ToListAsync(TestContext.Current.CancellationToken);
        Assert.Equal(["activity/123", "daily-summary/2026-10-25", "hrv/2026-10-25", "sleep/2026-10-25", "weight/2026-10-25"], payloads.Select(x => x.Key));
        Assert.Equal("activities:running", payloads[0].Source);
        Assert.All(payloads, x => Assert.Equal(1, x.MapperVersion));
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
    public async Task StoredPayloadsAreMappedAgainAfterTheMapperChanges()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            // Stored by an older mapper, and a value that mapper got wrong.
            db.Payloads.Add(new()
            {
                Key = "sleep/2026-10-25",
                Source = "sleep",
                MapperVersion = 0,
                RetrievedAt = DateTimeOffset.UtcNow,
                Json = """{"calendarDate":"2026-10-25","sleepTimeSeconds":25200,"sleepStartTimestampGMT":"2026-10-24T21:30:00Z","sleepEndTimestampGMT":"2026-10-25T05:30:00Z"}"""
            });
            db.Payloads.Add(new()
            {
                Key = "weight/2026-10-25",
                Source = "weight",
                MapperVersion = 0,
                RetrievedAt = DateTimeOffset.UtcNow,
                Json = """{"summaryDate":"2026-10-25","latestWeight":{"weight":80200}}"""
            });
            db.Metrics.Add(new() { Date = new(2026, 10, 25), Metric = "weight", Value = 80200 });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using (var db = fixture.Db())
        {
            db.Payloads.Add(new() { Key = "broken/1", Source = "broken", MapperVersion = 0, RetrievedAt = DateTimeOffset.UtcNow, Json = "{}" });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        // No API key: re-mapping needs no Garmin access, so the worker still does it.
        var client = new FakeClient();
        await using var services = Services(client, configure: s => s.AddScoped<IPayloadMapper, BrokenMapper>());
        using var worker = Worker(services, garmin: Options.Create(new GarminOptions()));
        // One batch per tick: sleep, weight, then the record a mapper cannot read.
        for (var i = 0; i < 3; i++)
            await worker.Tick(TestContext.Current.CancellationToken);
        await using var check = fixture.Db();
        Assert.Equal(7, (await check.Metrics.SingleAsync(x => x.Metric == "sleep", TestContext.Current.CancellationToken)).Value);
        Assert.Equal(80.2, (await check.Metrics.SingleAsync(x => x.Metric == "weight", TestContext.Current.CancellationToken)).Value);
        Assert.NotNull((await check.SleepWindows.SingleAsync(TestContext.Current.CancellationToken)).EndUtc);
        Assert.All(await check.Payloads.ToListAsync(TestContext.Current.CancellationToken), x => Assert.Equal(1, x.MapperVersion));
        Assert.Null(client.ActivityPath);
        Assert.False(await NewImport(check, client).Reprocessor.RunAsync(TestContext.Current.CancellationToken));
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
    [Fact]
    public async Task PartialFailureCanResumeWithoutDuplicates()
    {
        await fixture.Clear();
        var client = new FakeClient { FailHrv = true };
        var d = new DateOnly(2026, 10, 25);
        await using (var db = fixture.Db())
        {
            var importer = NewImport(db, client);
            await Assert.ThrowsAsync<GarminException>(() => importer.Wellness(d, d, TestContext.Current.CancellationToken));
            Assert.True(await db.Metrics.AnyAsync(x => x.Metric == "sleep", TestContext.Current.CancellationToken));
        }
        client.FailHrv = false;
        await using (var db = fixture.Db())
        {
            await NewImport(db, client).Wellness(d, d, TestContext.Current.CancellationToken);
            Assert.Equal(1, await db.Metrics.CountAsync(x => x.Metric == "sleep", TestContext.Current.CancellationToken));
            Assert.True(await db.Metrics.AnyAsync(x => x.Metric == "hrv", TestContext.Current.CancellationToken));
        }
    }
    [Fact]
    public async Task MissingPermissionRecordsCapabilityWithoutFailingOtherMetrics()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        await NewImport(db, new FakeClient { DenyWeight = true }).Wellness(new(2026, 10, 25), new(2026, 10, 25), TestContext.Current.CancellationToken);
        Assert.Equal(CapabilityStatus.Unavailable, (await db.Capabilities.FindAsync(["weight"], TestContext.Current.CancellationToken))!.Status);
        Assert.True(await db.Metrics.AnyAsync(x => x.Metric == "sleep", TestContext.Current.CancellationToken));
    }
    [Fact]
    public async Task ConcurrentRequestsCoalesceAndFreshPageLoadsDoNotSync()
    {
        await fixture.Clear();
        var requested = await Task.WhenAll(Enumerable.Range(0, 8).Select(async _ => { await using var db = fixture.Db(); return await new SyncCoordinator(db, TimeProvider.System, Garmin, new ImportProgress(db, [], Calendar()), new(ImportHistory.Earliest)).Request(false, TestContext.Current.CancellationToken); }));
        Assert.Single(requested, x => x);
        await using var check = fixture.Db();
        var job = await check.Jobs.SingleAsync(TestContext.Current.CancellationToken);
        job.Status = JobStatus.Completed;
        job.CompletedAt = DateTimeOffset.UtcNow;
        (await check.SyncStates.SingleAsync(TestContext.Current.CancellationToken)).LastSuccess = DateTimeOffset.UtcNow;
        await check.SaveChangesAsync(TestContext.Current.CancellationToken);
        Assert.False(await new SyncCoordinator(check, TimeProvider.System, Garmin, new ImportProgress(check, [], Calendar()), new(ImportHistory.Earliest)).Request(true, TestContext.Current.CancellationToken));
    }
    [Fact]
    public async Task InterruptedJobIsRecoveredAndBackfillCheckpointPersists()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.SyncStates.Add(new());
            CompleteHistory(db, "sleep", "hrv", "weight");
            foreach (var source in new[] { "sleep", "hrv", "weight" })
                db.SourceCheckpoints.Add(new() { Source = source, Cursor = new(2026, 9, 30) });
            db.Jobs.Add(new() { Status = JobStatus.Running, RequestedAt = DateTimeOffset.UtcNow, NotBefore = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        var services = Services(new FakeClient());
        using var worker = Worker(services);
        await worker.Tick(TestContext.Current.CancellationToken);
        await worker.Tick(TestContext.Current.CancellationToken);
        await using var check = fixture.Db();
        Assert.NotNull((await check.Jobs.FirstAsync(TestContext.Current.CancellationToken)).CompletedAt);
        var cursors = await check.SourceCheckpoints.ToDictionaryAsync(x => x.Source, x => x.Cursor, TestContext.Current.CancellationToken);
        // The second tick takes one 31-day step of sleep; HRV and weight wait their turn.
        Assert.Equal(new DateOnly(2026, 8, 30), cursors["sleep"]);
        Assert.Equal(new DateOnly(2026, 9, 30), cursors["hrv"]);
        Assert.Equal(new DateOnly(2026, 9, 30), cursors["weight"]);
        await services.DisposeAsync();
    }

    [Fact]
    public async Task ARegisteredSourceIsBackfilledWithoutWorkerChanges()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.SyncStates.Add(new() { LastSuccess = DateTimeOffset.UtcNow });
            CompleteHistory(db);
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        var fake = new FakeSource();
        await using var services = Services(new FakeClient(), configure: s => s.AddSingleton<IImportSource>(fake));
        using var worker = Worker(services);
        for (var i = 0; i < 5; i++)
            await worker.Tick(TestContext.Current.CancellationToken);
        Assert.Equal(3, fake.Steps);
        await using var check = fixture.Db();
        var checkpoint = await check.SourceCheckpoints.SingleAsync(x => x.Source == "fake", TestContext.Current.CancellationToken);
        Assert.True(checkpoint.Complete);
        Assert.Equal("Up to date", (await check.SyncStates.SingleAsync(TestContext.Current.CancellationToken)).Phase);
    }

    [Fact]
    public async Task AFailedStepKeepsItsCheckpointAndOthersKeepTheirProgress()
    {
        await fixture.Clear();
        await using (var db = fixture.Db())
        {
            db.SyncStates.Add(new() { LastSuccess = DateTimeOffset.UtcNow });
            CompleteHistory(db, "sleep", "hrv", "weight");
            // Sleep and weight stepped recently, so HRV is next.
            db.SourceCheckpoints.Add(new() { Source = "sleep", Cursor = new(2026, 8, 30), LastSuccess = DateTimeOffset.UtcNow });
            db.SourceCheckpoints.Add(new() { Source = "hrv", Cursor = new(2026, 9, 30) });
            db.SourceCheckpoints.Add(new() { Source = "weight", Cursor = new(2026, 8, 30), LastSuccess = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }
        await using var services = Services(new FakeClient { FailHrv = true });
        using var worker = Worker(services);
        await worker.Tick(TestContext.Current.CancellationToken);
        await using var check = fixture.Db();
        var checkpoints = await check.SourceCheckpoints.ToDictionaryAsync(x => x.Source, TestContext.Current.CancellationToken);
        Assert.Equal(new DateOnly(2026, 9, 30), checkpoints["hrv"].Cursor);
        Assert.NotNull(checkpoints["hrv"].Error);
        Assert.Equal(new DateOnly(2026, 8, 30), checkpoints["sleep"].Cursor);
        Assert.Equal(new DateOnly(2026, 8, 30), checkpoints["weight"].Cursor);
        // Garmin's Retry-After decides when the worker tries again.
        var job = await check.Jobs.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal(JobStatus.Queued, job.Status);
        Assert.True(job.NotBefore > DateTimeOffset.UtcNow.AddSeconds(30));
        // System shows the failed source as retrying and when the next attempt is due.
        await using var scope = services.CreateAsyncScope();
        var status = await SystemEndpoints.Read(check, scope.ServiceProvider.GetRequiredService<ImportProgress>(), new ImportHistory(ImportHistory.Earliest), new SystemTelemetry(TimeProvider.System), Garmin, Options.Create(new AppOptions()), TimeProvider.System, TestContext.Current.CancellationToken);
        Assert.Equal(CheckpointState.Retrying, status.Checkpoints.Single(x => x.Name == "HRV").Status);
        Assert.Equal(job.NotBefore, status.NextRetry);
    }

    [Fact]
    public async Task AnEmptyHistoryWindowDoesNotHideACapabilityThatReturnedData()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var client = new FakeClient { EmptyHrv = true };
        var hrv = NewImport(db, client).Hrv;
        await hrv.RefreshAsync(new(2007, 1, 1), new(2007, 1, 31), TestContext.Current.CancellationToken);
        Assert.Equal(CapabilityStatus.AvailableNoData, (await db.Capabilities.SingleAsync(TestContext.Current.CancellationToken)).Status);
        client.EmptyHrv = false;
        await hrv.RefreshAsync(new(2026, 10, 25), new(2026, 10, 25), TestContext.Current.CancellationToken);
        client.EmptyHrv = true;
        await hrv.RefreshAsync(new(2007, 1, 1), new(2007, 1, 31), TestContext.Current.CancellationToken);
        Assert.Equal(CapabilityStatus.Available, (await db.Capabilities.SingleAsync(TestContext.Current.CancellationToken)).Status);
    }

    [Fact]
    public async Task DailySummariesStartAtTheHistoryStartWithinItsYear()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var client = new FakeClient();
        var import = NewImport(db, client, new(new(2020, 5, 1)));
        var checkpoint = new SourceCheckpoint { Source = "daily-summary", Cursor = new(2020, 1, 1) };
        await import.Health.BackfillStepAsync(checkpoint, new(2026, 12, 10), TestContext.Current.CancellationToken);
        Assert.Contains("startDate=2020-05-01&endDate=2020-12-31", client.Paths.Single());
        Assert.True(checkpoint.Complete);
        Assert.False(await import.Health.HasWorkAsync(checkpoint, TestContext.Current.CancellationToken));
        Assert.Equal("Imported back to 2020-05-01", import.Health.Describe(checkpoint));
        // An earlier start reopens the source at the year it stopped before.
        Assert.True(await NewImport(db, client, new(new(2018, 1, 1))).Health.HasWorkAsync(checkpoint, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task TheActivityListStopsAtTheHistoryStartAndResumesWhenItMovesEarlier()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var client = new FakeClient
        {
            ActivityList = """
                [{"activityId":3,"startTimeGMT":"2026-10-25T08:00:00Z","startTimeLocal":"2026-10-25T09:00:00","distance":5000,"duration":1800},
                 {"activityId":2,"startTimeGMT":"2020-05-01T08:00:00Z","startTimeLocal":"2020-05-01T09:00:00","distance":5000,"duration":1800},
                 {"activityId":1,"startTimeGMT":"2019-03-01T08:00:00Z","startTimeLocal":"2019-03-01T09:00:00","distance":5000,"duration":1800}]
                """,
        };
        var checkpoint = new SourceCheckpoint { Source = "activities:running" };
        var running = NewImport(db, client, new(new(2020, 1, 1))).Running;
        await running.BackfillStepAsync(checkpoint, new(2026, 12, 10), TestContext.Current.CancellationToken);
        Assert.Equal([2L, 3L], await db.Activities.Select(x => x.Id).OrderBy(x => x).ToListAsync(TestContext.Current.CancellationToken));
        Assert.Equal(2, checkpoint.Offset);
        Assert.Equal(new DateOnly(2020, 1, 1), checkpoint.Cursor);
        Assert.True(checkpoint.Complete);
        Assert.False(await running.HasWorkAsync(checkpoint, TestContext.Current.CancellationToken));
        // An earlier start resumes at the first activity left out, and the list running out closes it for good.
        var earlier = NewImport(db, client, new(new(2018, 1, 1))).Running;
        Assert.True(await earlier.HasWorkAsync(checkpoint, TestContext.Current.CancellationToken));
        Assert.Equal(0.78, (await earlier.ProgressAsync(checkpoint, true, new(2026, 12, 10), TestContext.Current.CancellationToken))!.Value, 2);
        await earlier.BackfillStepAsync(checkpoint, new(2026, 12, 10), TestContext.Current.CancellationToken);
        Assert.Contains("start=2&", client.ActivityPath);
        Assert.Equal(ImportHistory.Earliest, checkpoint.Cursor);
        Assert.False(await NewImport(db, client, new(ImportHistory.Earliest)).Running.HasWorkAsync(checkpoint, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task WindowSourcesFollowTheHistoryStartAndReportProgress()
    {
        await fixture.Clear();
        await using var db = fixture.Db();
        var today = new DateOnly(2026, 12, 10);
        var later = NewImport(db, new FakeClient(), new(new(2016, 12, 10))).Sleep;
        var halfway = new SourceCheckpoint { Source = "sleep", Cursor = new(2021, 12, 9) };
        Assert.Equal(0.5, (await later.ProgressAsync(halfway, true, today, TestContext.Current.CancellationToken))!.Value, 2);
        var done = new SourceCheckpoint { Source = "sleep", Cursor = new(2016, 12, 9), Complete = true };
        Assert.False(await later.HasWorkAsync(done, TestContext.Current.CancellationToken));
        Assert.Equal("Imported back to 2016-12-10", later.Describe(done));
        // A start moved earlier reopens it, and its progress falls to the share already imported.
        var earlier = NewImport(db, new FakeClient(), new(new(2006, 12, 10))).Sleep;
        Assert.True(await earlier.HasWorkAsync(done, TestContext.Current.CancellationToken));
        Assert.Equal(0.5, (await earlier.ProgressAsync(done, true, today, TestContext.Current.CancellationToken))!.Value, 2);
    }
}
