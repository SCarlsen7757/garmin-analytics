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

// The sync worker, its jobs and the system status.
public sealed class SyncTests(DatabaseFixture database) : IntegrationTest(database)
{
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
}
