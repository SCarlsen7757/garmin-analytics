using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public sealed class SyncWorker(IServiceScopeFactory scopes, IOptions<GarminOptions> garmin, LocalCalendar calendar, TimeProvider time, ILogger<SyncWorker> logger, SystemTelemetry? telemetry = null) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var heartbeat = new Timer(_ => telemetry?.Heartbeat(), null, TimeSpan.Zero, TimeSpan.FromSeconds(5));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Tick(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception e)
            {
                logger.LogWarning("Sync paused after {ExceptionType}; retrying safely.", e.GetType().Name);
            }
            await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
        }
    }
    public async Task Tick(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        await db.Database.OpenConnectionAsync(ct);
        var acquired = await db.Database.SqlQuery<bool>($"SELECT pg_try_advisory_lock({AdvisoryLocks.SyncWorker}) AS \"Value\"").SingleAsync(ct);
        if (!acquired)
            return;
        try
        {
            var coordinator = scope.ServiceProvider.GetRequiredService<SyncCoordinator>();
            var details = scope.ServiceProvider.GetRequiredService<DetailImporter>();
            var reprocessor = scope.ServiceProvider.GetRequiredService<PayloadReprocessor>();
            var progress = scope.ServiceProvider.GetRequiredService<ImportProgress>();
            // Re-reading saved FIT files and re-mapping stored payloads need no Garmin access, so they also run without an API key.
            if (await details.RefreshDetails(ct) || await reprocessor.RunAsync(ct) || !garmin.Value.Configured)
                return;
            var state = await coordinator.State(ct);
            var today = calendar.Today;
            await coordinator.Request(true, ct);
            var job = await db.Jobs.Where(x => x.CompletedAt == null).OrderBy(x => x.Id).FirstOrDefaultAsync(ct);
            if (job is not null && job.NotBefore > time.GetUtcNow())
                return;
            var sources = await progress.Read(track: true, ct);
            // Lowest priority first; among equals, the source stepped least recently, so sleep, HRV and weight take turns.
            var next = sources.Where(x => x.HasWork).OrderBy(x => x.Source.Priority).ThenBy(x => x.Checkpoint.LastSuccess ?? DateTimeOffset.MinValue).FirstOrDefault();
            if (job is null && next is null)
                return;
            telemetry?.Begin(state.Phase);
            SourceProgress? active = null;
            async Task Phase(string phase)
            {
                state.Phase = phase;
                telemetry?.Phase(phase);
                await db.SaveChangesAsync(ct);
            }
            try
            {
                if (job is not null)
                {
                    job.Status = JobStatus.Running;
                    await Phase("Refreshing the latest seven days");
                    foreach (var source in sources)
                    {
                        active = source;
                        await source.Source.RefreshAsync(today.AddDays(-6), today, ct);
                    }
                    active = null;
                    job.CompletedAt = time.GetUtcNow();
                    job.Status = JobStatus.Completed;
                    state.LastSuccess = time.GetUtcNow();
                }
                else
                {
                    active = next!;
                    await Phase($"{next!.Source.Label} · {next.Source.Describe(next.Checkpoint)}");
                    await next.Source.BackfillStepAsync(next.Checkpoint, today, ct);
                    next.Checkpoint.LastSuccess = time.GetUtcNow();
                    next.Checkpoint.Error = null;
                    active = null;
                    // Keep the newest activities detailed while other history is still backfilling.
                    if (sources.FirstOrDefault(x => x.Source is ActivityFileSource) is { Source: ActivityFileSource files } queue && queue != next && await files.HasWorkAsync(queue.Checkpoint, ct))
                    {
                        active = queue;
                        await Phase($"{files.Label} · {files.Describe(queue.Checkpoint)}");
                        await files.ImportNewestAsync(ct);
                        active = null;
                    }
                }
                state.Error = null;
                var idle = true;
                foreach (var source in sources)
                    idle &= !await source.Source.HasWorkAsync(source.Checkpoint, ct);
                if (idle)
                    state.Phase = "Up to date";
                await db.SaveChangesAsync(ct);
                telemetry?.End("completed");
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                telemetry?.End("interrupted");
                throw;
            }
            catch (Exception e)
            {
                telemetry?.Retry();
                telemetry?.End("failed");
                state.Error = e is GarminException ge ? ge.Message : "Import paused. A network or data error occurred, and it will retry automatically.";
                state.Phase = "Waiting to retry";
                // The failed source keeps its checkpoint where it was, so the step is retried rather than skipped.
                if (active is not null)
                    active.Checkpoint.Error = state.Error;
                if (job is null || job.CompletedAt is not null)
                {
                    job = new SyncJob { RequestedAt = time.GetUtcNow() };
                    db.Jobs.Add(job);
                }
                job.Status = JobStatus.Queued;
                job.CompletedAt = null;
                job.Attempts++;
                var wait = e is GarminException { RetryAfter: { } delay } ? delay : TimeSpan.FromSeconds(Math.Min(21600, 60 * Math.Pow(2, Math.Min(job.Attempts, 9))));
                job.NotBefore = time.GetUtcNow() + (wait > TimeSpan.Zero ? wait : TimeSpan.FromSeconds(60));
                await db.SaveChangesAsync(ct);
                logger.LogWarning("Import will retry after {DelaySeconds}s ({ExceptionType}).", wait.TotalSeconds, e.GetType().Name);
            }
        }
        finally
        {
            await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_unlock({AdvisoryLocks.SyncWorker})", CancellationToken.None);
        }
    }
}
