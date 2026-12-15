using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

namespace GarminAnalytics.Tests;

// Upgrades a database that holds data in an older schema, to show that migrations keep the existing rows.
public sealed class MigrationTests(DatabaseFixture fixture) : IClassFixture<DatabaseFixture>
{
    // A new, empty database in the fixture container, so the shared one stays fully migrated.
    private async Task<AppDb> FreshDatabase()
    {
        var name = $"migration_{Guid.NewGuid():N}";
        var create = "CREATE DATABASE " + name;
        await using (var admin = fixture.Db())
            await admin.Database.ExecuteSqlRawAsync(create, TestContext.Current.CancellationToken);
        var connection = new NpgsqlConnectionStringBuilder(fixture.Container.GetConnectionString()) { Database = name }.ConnectionString;
        return new AppDb(new DbContextOptionsBuilder<AppDb>().UseNpgsql(connection).Options);
    }

    [Fact]
    public async Task RunsBecomeActivitiesWithTheirStoredType()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await FreshDatabase();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync("20261209192709_EnumCheckConstraints", ct);
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO "Runs" ("Id", "Name", "Date", "StartedAt", "DistanceKm", "DurationSeconds", "DetailStatus", "DetailVersion")
            VALUES (1, 'Ridge loop', '2026-10-25', '2026-10-25T08:00:00Z', 12, 5400, 'available', 1),
                   (2, 'Easy run', '2026-10-26', '2026-10-26T08:00:00Z', 5, 1500, 'pending', 0);
            INSERT INTO "Laps" ("RunId", "Index", "DistanceKm") VALUES (1, 1, 1);
            INSERT INTO "Samples" ("RunId", "Index", "Timestamp", "HeartRate") VALUES (1, 0, '2026-10-25T08:00:00Z', 120);
            INSERT INTO "Payloads" ("Key", "Json", "RetrievedAt") VALUES ('run/1', '{{"activityType":{{"typeKey":"trail_running"}}}}', '2026-10-25T09:00:00Z');
            """, ct);

        await migrator.MigrateAsync(null, ct);

        var activities = await db.Activities.AsNoTracking().OrderBy(x => x.Id).ToListAsync(ct);
        Assert.Equal([ActivitySports.Running, ActivitySports.Running], activities.Select(x => x.Sport));
        Assert.Equal(["trail_running", null], activities.Select(x => x.TypeKey));
        Assert.Equal([DetailStatus.Available, DetailStatus.Pending], activities.Select(x => x.DetailStatus));
        Assert.Equal(1, Assert.Single(await db.ActivityLaps.ToListAsync(ct)).ActivityId);
        Assert.Equal(120, Assert.Single(await db.ActivitySamples.ToListAsync(ct)).HeartRate);
        Assert.False(db.Database.HasPendingModelChanges());
    }

    [Theory]
    // Health discovery still running: the wellness sources have not started.
    [InlineData(2015, null, false, 150, false, "2015-01-01", false, null, false)]
    // Discovery finished and the wellness backfill was part way through.
    [InlineData(1999, "2020-05-31", false, 900, true, "1999-01-01", true, "2020-05-31", false)]
    // Everything was imported.
    [InlineData(1999, "1999-12-01", true, 900, true, "1999-01-01", true, "1999-12-01", true)]
    public async Task BackfillProgressCarriesOverToSourceCheckpoints(int discoveryYear, string? historyCursor, bool historyComplete, int offset, bool activitiesComplete,
        string dailyCursor, bool dailyComplete, string? wellnessCursor, bool wellnessComplete)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await FreshDatabase();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync("20261209193820_GeneralizeRunsToActivities", ct);
        DateOnly? cursor = historyCursor is null ? null : DateOnly.Parse(historyCursor);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "SyncStates" ("Id", "DiscoveryYear", "HistoryCursor", "HistoryComplete", "ActivityOffset", "ActivitiesComplete", "Phase")
            VALUES (1, {discoveryYear}, {cursor}, {historyComplete}, {offset}, {activitiesComplete}, 'Importing')
            """, ct);

        await migrator.MigrateAsync(null, ct);

        var checkpoints = await db.SourceCheckpoints.AsNoTracking().ToDictionaryAsync(x => x.Source, ct);
        Assert.Equal(["activities:running", "daily-summary", "hrv", "sleep", "weight"], checkpoints.Keys.Order());
        Assert.Equal(offset, checkpoints["activities:running"].Offset);
        Assert.Equal(activitiesComplete, checkpoints["activities:running"].Complete);
        Assert.Equal(DateOnly.Parse(dailyCursor), checkpoints["daily-summary"].Cursor);
        Assert.Equal(dailyComplete, checkpoints["daily-summary"].Complete);
        foreach (var source in new[] { "sleep", "hrv", "weight" })
        {
            Assert.Equal(wellnessCursor is null ? null : DateOnly.Parse(wellnessCursor), checkpoints[source].Cursor);
            Assert.Equal(wellnessComplete, checkpoints[source].Complete);
        }
        Assert.Equal("Importing", (await db.SyncStates.SingleAsync(ct)).Phase);
    }

    [Fact]
    public async Task StoredResponsesAreSplitIntoOnePayloadPerRecord()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await FreshDatabase();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync("20261209194807_SourceCheckpoints", ct);
        // Two overlapping sleep windows (the newer one corrected the 25th), an error body where HRV was expected,
        // and the other shapes the importer stored by URL.
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO "Payloads" ("Key", "Json", "RetrievedAt") VALUES
            ('/sleep-service/sleep/dailySleepSummariesByDate?startDate=2026-10-01&endDate=2026-10-25',
             '[{{"calendarDate":"2026-10-24","sleepTimeSeconds":21600}},{{"calendarDate":"2026-10-25","sleepTimeSeconds":18000}}]', '2026-10-26T06:00:00Z'),
            ('/sleep-service/sleep/dailySleepSummariesByDate?startDate=2026-10-19&endDate=2026-10-26',
             '[{{"calendarDate":"2026-10-25","sleepTimeSeconds":25200,"sleepStartTimestampGMT":"2026-10-24T21:30:00Z","sleepEndTimestampGMT":"2026-10-25T05:30:00Z"}},{{"sleepTimeSeconds":1}}]', '2026-10-27T06:00:00Z'),
            ('/hrv-service/hrv/daily/2026-10-01/2026-10-25', '{{"message":"Service unavailable"}}', '2026-10-26T06:00:00Z'),
            ('/hrv-service/hrv/daily/2026-10-19/2026-10-26', '{{"hrvSummaries":[{{"calendarDate":"2026-10-25","lastNightAvg":48,"weeklyAvg":52,"baseline":{{"balancedLow":45,"balancedUpper":60}},"status":"NONE"}}]}}', '2026-10-27T06:00:00Z'),
            ('/weight-service/weight/range/2026-10-19/2026-10-26', '{{"dailyWeightSummaries":[{{"summaryDate":"2026-10-25","latestWeight":{{"weight":80200}}}}]}}', '2026-10-27T06:00:00Z'),
            ('/usersummary-service/v2/dailysummaries?startDate=2026-01-01&endDate=2026-10-26', '{{"data":[{{"calendarDate":"2026-10-25","heartRate":{{"restingValue":51}}}}]}}', '2026-10-27T06:00:00Z'),
            ('/activitylist-service/activities/search/activities?activityType=running&start=0&limit=50', '[{{"activityId":1}}]', '2026-10-27T06:00:00Z'),
            ('/activity-service/activity/1', '{{"activityId":1}}', '2026-10-27T06:00:00Z'),
            ('run/1', '{{"activityId":1,"activityName":"Ridge loop","startTimeGMT":"2026-10-25T08:00:00Z","startTimeLocal":"2026-10-25T09:00:00","distance":12000,"duration":5400}}', '2026-10-27T06:00:00Z');
            INSERT INTO "Payloads" ("Key", "Json", "File", "RetrievedAt") VALUES ('fit/1', '{{}}', '\x0102', '2026-10-27T06:00:00Z');
            INSERT INTO "Metrics" ("Date", "Metric", "Value") VALUES ('2026-10-25', 'bedtime', 11.5), ('2026-10-25', 'sleep', 7);
            """, ct);

        await migrator.MigrateAsync(null, ct);

        var payloads = await db.Payloads.AsNoTracking().OrderBy(x => x.Key).ToDictionaryAsync(x => x.Key, ct);
        Assert.Equal(["activity/1", "daily-summary/2026-10-25", "fit/1", "hrv/2026-10-25", "sleep/2026-10-24", "sleep/2026-10-25", "weight/2026-10-25"], payloads.Keys);
        Assert.Contains("25200", payloads["sleep/2026-10-25"].Json);
        Assert.Equal(DateTimeOffset.Parse("2026-10-27T06:00:00Z"), payloads["sleep/2026-10-25"].RetrievedAt);
        Assert.Equal("activities:running", payloads["activity/1"].Source);
        Assert.Equal("fit", payloads["fit/1"].Source);
        Assert.Equal([1, 2], payloads["fit/1"].File);
        Assert.All(payloads.Values, x => Assert.Equal(0, x.MapperVersion));
        Assert.Equal(["sleep"], await db.Metrics.Select(x => x.Metric).ToListAsync(ct));

        // The worker's maintenance step then maps every record from storage.
        var store = new ImportStore(db, TimeProvider.System);
        var garmin = new GarminFetcher(db, null!, TimeProvider.System, store);
        var calendar = new LocalCalendar(LocalCalendar.Resolve(LocalCalendar.DefaultZone), TimeProvider.System);
        var history = new ImportHistory(ImportHistory.Earliest);
        var reprocessor = new PayloadReprocessor(db, [new ActivityListSource(ActivitySports.Running, garmin, store, db, calendar, history),
            new DailySummarySource(garmin, store, history), new SleepSource(garmin, store, history), new HrvSource(garmin, store, history), new WeightSource(garmin, store, history)], store, NullLogger<PayloadReprocessor>.Instance);
        while (await reprocessor.RunAsync(ct))
        { }
        var metrics = await db.Metrics.AsNoTracking().ToDictionaryAsync(x => (x.Date, x.Metric), x => x.Value, ct);
        Assert.Equal(7, metrics[(new(2026, 10, 25), "sleep")]);
        Assert.Equal(6, metrics[(new(2026, 10, 24), "sleep")]);
        Assert.Equal(48, metrics[(new(2026, 10, 25), "hrv")]);
        // Garmin's 7-day average and range map from the same record; an unclassified status stays null.
        var status = await db.HrvStatuses.AsNoTracking().SingleAsync(ct);
        Assert.Equal((52d, 45d, 60d), (status.WeeklyAvgMs!.Value, status.BalancedLowMs!.Value, status.BalancedHighMs!.Value));
        Assert.Null(status.Status);
        Assert.Equal(80.2, metrics[(new(2026, 10, 25), "weight")]);
        Assert.Equal(51, metrics[(new(2026, 10, 25), "restingHr")]);
        Assert.Equal(new DateTimeOffset(2026, 10, 24, 21, 30, 0, TimeSpan.Zero), (await db.SleepWindows.SingleAsync(ct)).StartUtc);
        var activity = await db.Activities.SingleAsync(ct);
        Assert.Equal("Ridge loop", activity.Name);
        Assert.Equal(DetailStatus.Pending, activity.DetailStatus);
    }

    [Fact]
    public async Task AFreshDatabaseHasNoCheckpointsUntilTheWorkerNeedsThem()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await FreshDatabase();
        await db.GetService<IMigrator>().MigrateAsync(null, ct);
        Assert.Empty(await db.SourceCheckpoints.ToListAsync(ct));
    }
}
