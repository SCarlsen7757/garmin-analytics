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
            var importer = scope.ServiceProvider.GetRequiredService<Importer>();
            // Re-reading saved FIT files needs no Garmin access, so it also runs without an API key.
            if (await importer.RefreshDetails(ct) || !garmin.Value.Configured)
                return;
            var state = await coordinator.State(ct);
            var today = calendar.Today;
            await coordinator.Request(true, ct);
            var job = await db.Jobs.Where(x => x.CompletedAt == null).OrderBy(x => x.Id).FirstOrDefaultAsync(ct);
            if (job is not null && job.NotBefore > time.GetUtcNow())
                return;
            if (job is null && state.HistoryComplete && !await db.Activities.AnyAsync(x => x.DetailStatus == DetailStatus.Pending, ct))
                return;
            telemetry?.Begin(state.Phase);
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
                    await db.SaveChangesAsync(ct);
                    var from = today.AddDays(-6);
                    await importer.Health(from, today, ct);
                    await importer.Wellness(from, today, ct);
                    foreach (var sport in ActivitySports.Imported)
                        for (var offset = 0; ; offset += 50)
                            if (await importer.Activities(sport, offset, from, ct) < 50)
                                break;
                    job.CompletedAt = time.GetUtcNow();
                    job.Status = JobStatus.Completed;
                    state.LastSuccess = time.GetUtcNow();
                    state.Error = null;
                    await db.SaveChangesAsync(ct);
                }
                else if (!state.ActivitiesComplete)
                {
                    await Phase($"Importing running history · offset {state.ActivityOffset}");
                    // History is paged for running only until each source keeps its own checkpoint.
                    var count = await importer.Activities(ActivitySports.Running, state.ActivityOffset, null, ct);
                    state.ActivityOffset += count;
                    state.ActivitiesComplete = count < 50;
                }
                else if (state.DiscoveryYear >= 2000)
                {
                    await Phase($"Discovering health history · {state.DiscoveryYear}");
                    var earliest = await importer.Health(new(state.DiscoveryYear, 1, 1), state.DiscoveryYear == today.Year ? today : new(state.DiscoveryYear, 12, 31), ct);
                    if (earliest is not null && (state.EarliestDate is null || earliest < state.EarliestDate))
                        state.EarliestDate = earliest;
                    state.DiscoveryYear--;
                    if (state.DiscoveryYear < 2000)
                        state.HistoryCursor = today.AddDays(-7);
                }
                else if (state.HistoryCursor is { } cursor && cursor >= new DateOnly(2000, 1, 1))
                {
                    // Different sources may begin before the first all-day health record.
                    var lower = new DateOnly(2000, 1, 1);
                    var from = cursor.AddDays(-30);
                    if (from < lower)
                        from = lower;
                    await Phase($"Importing sleep, HRV and weight · {from:MMM yyyy}");
                    await importer.Wellness(from, cursor, ct);
                    state.HistoryCursor = from.AddDays(-1);
                }
                else
                {
                    var pending = await db.Activities.Where(x => x.DetailStatus == DetailStatus.Pending).OrderByDescending(x => x.Date).Take(5).ToListAsync(ct);
                    foreach (var run in pending)
                    {
                        await Phase("Importing run laps and samples");
                        await importer.Details(run, ct);
                    }
                    state.HistoryComplete = !await db.Activities.AnyAsync(x => x.DetailStatus == DetailStatus.Pending, ct);
                    if (state.HistoryComplete)
                        state.Phase = "Up to date";
                }
                // Prioritize one recent detailed run while historical health data is backfilling.
                if (!state.HistoryComplete)
                {
                    var recent = await db.Activities.Where(x => x.DetailStatus == DetailStatus.Pending).OrderByDescending(x => x.Date).FirstOrDefaultAsync(ct);
                    if (recent is not null)
                    {
                        await Phase("Importing run laps and samples");
                        await importer.Details(recent, ct);
                    }
                }
                state.Error = null;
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
