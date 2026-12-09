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
    // A separate database in the fixture container, so the shared one stays fully migrated.
    private async Task<AppDb> FreshDatabase()
    {
        await using (var admin = fixture.Db())
            await admin.Database.ExecuteSqlRawAsync("DROP DATABASE IF EXISTS migration_test; CREATE DATABASE migration_test;", TestContext.Current.CancellationToken);
        var connection = new NpgsqlConnectionStringBuilder(fixture.Container.GetConnectionString()) { Database = "migration_test" }.ConnectionString;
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
}
