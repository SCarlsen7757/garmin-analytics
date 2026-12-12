using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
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
        await db.Database.ExecuteSqlRawAsync("TRUNCATE \"Metrics\", \"Activities\", \"ActivityLaps\", \"ActivitySamples\", \"Payloads\", \"Jobs\", \"SyncStates\", \"SourceCheckpoints\", \"SleepWindows\", \"HrvStatuses\", \"Capabilities\" CASCADE");
    }
}

// The integration test classes share one database and run one at a time, since each clears it first.
[CollectionDefinition(Name)]
public sealed class DatabaseCollection : ICollectionFixture<DatabaseFixture>
{
    public const string Name = "Database";
}
