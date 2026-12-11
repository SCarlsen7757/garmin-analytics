using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public sealed class SyncWorker(IServiceScopeFactory scopes, IOptions<GarminOptions> garmin, LocalCalendar calendar, TimeProvider time, ILogger<SyncWorker> logger, SystemTelemetry telemetry) : BackgroundService
{
    public const string RefreshPhase = "Refreshing the latest seven days";
    public const string IdlePhase = "Up to date";
    public const string RetryPhase = "Waiting to retry";
    private const string GenericError = "Import paused. A network or data error occurred, and it will retry automatically.";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var heartbeat = time.CreateTimer(_ => telemetry.Heartbeat(), null, TimeSpan.Zero, TimeSpan.FromSeconds(5));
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
            await Task.Delay(TimeSpan.FromSeconds(3), time, stoppingToken);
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
            await TickLocked(scope.ServiceProvider, db, ct);
        }
        finally
        {
            await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_unlock({AdvisoryLocks.SyncWorker})", CancellationToken.None);
        }
    }

    private async Task TickLocked(IServiceProvider services, AppDb db, CancellationToken ct)
    {
        var details = services.GetRequiredService<DetailImporter>();
        // Re-reading saved FIT files, computing route outlines and re-mapping stored payloads need no Garmin access,
        // so they also run without an API key.
        if (await details.RefreshDetails(ct) || await details.RefreshRoutes(ct) || await services.GetRequiredService<PayloadReprocessor>().RunAsync(ct) || !garmin.Value.Configured)
            return;
        var coordinator = services.GetRequiredService<SyncCoordinator>();
        var state = await coordinator.State(ct);
        await coordinator.Request(true, ct);
        var job = await db.Jobs.Where(x => x.CompletedAt == null).OrderBy(x => x.Id).FirstOrDefaultAsync(ct);
        if (job is not null && job.NotBefore > time.GetUtcNow())
            return;
        var sources = await services.GetRequiredService<ImportProgress>().Read(track: true, ct);
        // Lowest priority first; among equals, the source stepped least recently, so sleep, HRV and weight take turns.
        var next = sources.Where(x => x.HasWork).OrderBy(x => x.Source.Priority).ThenBy(x => x.Checkpoint.LastSuccess ?? DateTimeOffset.MinValue).FirstOrDefault();
        if (job is null && next is null)
            return;
        var step = new Step(db, state);
        try
        {
            if (job is not null)
                await RunRefreshJobAsync(step, job, sources, ct);
            else
                await RunBackfillStepAsync(step, next!, sources, ct);
            state.Error = null;
            var idle = true;
            foreach (var source in sources)
                idle &= !await source.Source.HasWorkAsync(source.Checkpoint, ct);
            if (idle)
                state.Phase = IdlePhase;
            await db.SaveChangesAsync(ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception e)
        {
            await ScheduleRetry(db, state, job, step.Active, e, ct);
        }
    }

    // Refreshes the latest seven days of every source for a queued sync job.
    private async Task RunRefreshJobAsync(Step step, SyncJob job, IReadOnlyList<SourceProgress> sources, CancellationToken ct)
    {
        var today = calendar.Today;
        job.Status = JobStatus.Running;
        await step.Phase(RefreshPhase, ct);
        foreach (var source in sources)
        {
            step.Active = source;
            await source.Source.RefreshAsync(today.AddDays(-6), today, ct);
        }
        step.Active = null;
        job.CompletedAt = time.GetUtcNow();
        job.Status = JobStatus.Completed;
        step.State.LastSuccess = time.GetUtcNow();
    }

    // Imports one bounded step of the next source's history, then any work another source interleaves with it.
    private async Task RunBackfillStepAsync(Step step, SourceProgress next, IReadOnlyList<SourceProgress> sources, CancellationToken ct)
    {
        step.Active = next;
        await step.Phase(StepPhase(next), ct);
        await next.Source.BackfillStepAsync(next.Checkpoint, calendar.Today, ct);
        next.Checkpoint.LastSuccess = time.GetUtcNow();
        next.Checkpoint.Error = null;
        step.Active = null;
        foreach (var other in sources)
        {
            if (other == next || !await other.Source.HasInterleavedWorkAsync(other.Checkpoint, ct))
                continue;
            step.Active = other;
            await step.Phase(StepPhase(other), ct);
            await other.Source.InterleaveAsync(ct);
        }
        step.Active = null;
    }

    // The failed source keeps its checkpoint where it was, so the step is retried rather than skipped.
    private async Task ScheduleRetry(AppDb db, SyncState state, SyncJob? job, SourceProgress? active, Exception e, CancellationToken ct)
    {
        state.Error = e is GarminException ge ? ge.Message : GenericError;
        state.Phase = RetryPhase;
        active?.Checkpoint.Error = state.Error;
        if (job is null || job.CompletedAt is not null)
        {
            job = new SyncJob { RequestedAt = time.GetUtcNow() };
            db.Jobs.Add(job);
        }
        job.Status = JobStatus.Queued;
        job.CompletedAt = null;
        job.Attempts++;
        var wait = RetrySchedule.Next(job.Attempts, (e as GarminException)?.RetryAfter);
        job.NotBefore = time.GetUtcNow() + wait;
        await db.SaveChangesAsync(ct);
        logger.LogWarning("Import will retry after {DelaySeconds}s ({ExceptionType}).", wait.TotalSeconds, e.GetType().Name);
    }

    private static string StepPhase(SourceProgress source) => $"{source.Source.Label} · {source.Source.Describe(source.Checkpoint)}";

    // The phase shown while a tick runs, and the source whose checkpoint takes the error if the tick fails.
    private sealed class Step(AppDb db, SyncState state)
    {
        public SyncState State => state;
        public SourceProgress? Active { get; set; }
        public async Task Phase(string phase, CancellationToken ct)
        {
            state.Phase = phase;
            await db.SaveChangesAsync(ct);
        }
    }
}
