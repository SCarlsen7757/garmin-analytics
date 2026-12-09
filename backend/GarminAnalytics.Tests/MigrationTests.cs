using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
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
    public async Task AFreshDatabaseHasNoCheckpointsUntilTheWorkerNeedsThem()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = await FreshDatabase();
        await db.GetService<IMigrator>().MigrateAsync(null, ct);
        Assert.Empty(await db.SourceCheckpoints.ToListAsync(ct));
    }
}
