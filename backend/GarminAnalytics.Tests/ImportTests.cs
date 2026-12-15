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

// Importing Garmin records: storage, checkpoints, capabilities and the history start.
public sealed class ImportTests(DatabaseFixture database) : IntegrationTest(database)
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
        Assert.All(payloads, x => Assert.Equal(x.Source == "hrv" ? 2 : 1, x.MapperVersion));
        // Garmin's 7-day average and balanced range sit beside the nightly reading, under the same date.
        var hrv = await db.HrvStatuses.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal((d, 52, 45, 60, HrvStatusKind.Balanced), (hrv.Date, hrv.WeeklyAvgMs, hrv.BalancedLowMs, hrv.BalancedHighMs, hrv.Status));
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
