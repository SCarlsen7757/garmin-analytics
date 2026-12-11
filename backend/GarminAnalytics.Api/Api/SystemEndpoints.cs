using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// The API is online whenever it answers; the database is connected or unavailable.
public enum ServiceState
{
    Online,
    Connected,
    Unavailable,
}

// The worker is online while its heartbeat is recent, and heartbeat-delayed once the heartbeat is over 30 seconds old.
public enum WorkerState
{
    Online,
    Starting,
    HeartbeatDelayed,
    Unconfigured,
    Disabled,
}

public enum CheckpointState
{
    Complete,
    InProgress,
    Pending,
    Retrying,
}

// Progress is the share of the source's history imported, from 0 to 1, or null when it cannot be told. Note is a short
// remark from the source, such as files Garmin could not supply.
public sealed record ImportCheckpoint(string Name, CheckpointState Status, double? Progress, string? Note);

// What the System page shows. NextRetry is when a failed import step is tried again, if one is waiting.
public sealed record SystemStatus(ServiceState Api, ServiceState Database, WorkerState Worker, bool Configured, DateTimeOffset ObservedAt, RuntimeMetrics Runtime,
    string Phase, string? Error, DateTimeOffset? LastSuccess, DateTimeOffset? NextRetry, DateOnly HistoryStart, double? ImportProgress, List<ImportCheckpoint> Checkpoints);

public static class SystemEndpoints
{
    public static IEndpointRouteBuilder MapSystemEndpoints(this IEndpointRouteBuilder app)
    {
        var system = app.MapGroup("").WithTags("System");
        system.MapGet("/health", async (AppDb db, CancellationToken ct) => await db.Database.CanConnectAsync(ct) ? Results.Ok(new { status = "healthy" }) : Results.StatusCode(503));
        system.MapGet("/api/system", Read).WithName("GetSystemStatus");
        return app;
    }

    public static async Task<SystemStatus> Read(AppDb db, ImportProgress progress, ImportHistory history, SystemTelemetry telemetry, IOptions<GarminOptions> garmin, IOptions<AppOptions> app, TimeProvider time, CancellationToken ct)
    {
        bool connected;
        try
        {
            connected = await db.Database.CanConnectAsync(ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            connected = false;
        }
        var runtime = telemetry.Snapshot();
        var configured = garmin.Value.Configured;
        var worker = app.Value.DisableWorker ? WorkerState.Disabled
            : !configured ? WorkerState.Unconfigured
            : runtime.LastHeartbeat is null ? WorkerState.Starting
            : time.GetUtcNow() - runtime.LastHeartbeat > TimeSpan.FromSeconds(30) ? WorkerState.HeartbeatDelayed
            : WorkerState.Online;
        if (!connected)
            return new(ServiceState.Online, ServiceState.Unavailable, worker, configured, time.GetUtcNow(), runtime, "Database unavailable", null, null, null, history.Start, null, []);
        var state = await db.SyncStates.AsNoTracking().FirstOrDefaultAsync(ct);
        var nextRetry = await db.Jobs.Where(x => x.CompletedAt == null && x.Status == JobStatus.Queued && x.Attempts > 0).MinAsync(x => (DateTimeOffset?)x.NotBefore, ct);
        var sources = await progress.Read(track: false, ct);
        List<ImportCheckpoint> checkpoints = [with(capacity: sources.Count)];
        foreach (var x in sources)
            checkpoints.Add(new(x.Source.Label,
                !x.HasWork ? CheckpointState.Complete
                : x.Checkpoint.Error is not null ? CheckpointState.Retrying
                : x.Checkpoint.LastSuccess is null ? CheckpointState.Pending
                : CheckpointState.InProgress,
                x.Progress, await x.Source.NoteAsync(ct)));
        return new(ServiceState.Online, ServiceState.Connected, worker, configured, time.GetUtcNow(), runtime, state?.Phase ?? SyncState.FirstPhase, state?.Error, state?.LastSuccess,
            nextRetry, history.Start, ImportProgress.Overall(sources), checkpoints);
    }
}
