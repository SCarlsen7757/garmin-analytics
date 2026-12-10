using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public sealed record ImportCheckpoint(string Name, string Status, string Detail);

public sealed record SystemJob(long Id, DateTimeOffset RequestedAt, DateTimeOffset? CompletedAt, JobStatus Status, int Attempts, DateTimeOffset NotBefore, double? TurnaroundSeconds);

public sealed record SystemStatus(string Api, string Database, double DatabaseLatencyMs, string Worker, bool Configured, DateTimeOffset ObservedAt, RuntimeMetrics Runtime,
    string Phase, string? Error, DateTimeOffset? LastSuccess, int QueuedJobs, int RunningJobs, int PendingFiles, int CompletedFiles, int UnavailableFiles,
    List<ImportCheckpoint> Checkpoints, List<SystemJob> Jobs);

public static class SystemEndpoints
{
    public static IEndpointRouteBuilder MapSystemEndpoints(this IEndpointRouteBuilder app)
    {
        var system = app.MapGroup("").WithTags("System");
        system.MapGet("/health", async (AppDb db, CancellationToken ct) => await db.Database.CanConnectAsync(ct) ? Results.Ok(new { status = "healthy" }) : Results.StatusCode(503));
        system.MapGet("/api/system", Read).WithName("GetSystemStatus");
        return app;
    }

    public static async Task<SystemStatus> Read(AppDb db, SystemTelemetry telemetry, IOptions<GarminOptions> garmin, IOptions<AppOptions> app, TimeProvider time, CancellationToken ct)
    {
        var watch = Stopwatch.StartNew();
        bool connected;
        try
        {
            connected = await db.Database.CanConnectAsync(ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            connected = false;
        }
        watch.Stop();
        var runtime = telemetry.Snapshot();
        var configured = garmin.Value.Configured;
        var worker = app.Value.DisableWorker ? "disabled" : !configured ? "unconfigured" : runtime.LastHeartbeat is null ? "starting" : time.GetUtcNow() - runtime.LastHeartbeat > TimeSpan.FromSeconds(30) ? "heartbeat delayed" : "online";
        if (!connected)
            return new("online", "unavailable", watch.Elapsed.TotalMilliseconds, worker, configured, time.GetUtcNow(), runtime, "Database unavailable", null, null, 0, 0, 0, 0, 0, [], []);
        var state = await db.SyncStates.AsNoTracking().FirstOrDefaultAsync(ct);
        var jobs = await db.Jobs.AsNoTracking().OrderByDescending(x => x.Id).Take(30).ToListAsync(ct);
        var checkpoints = state is null ? new List<ImportCheckpoint>() : new()
        {
            new("Activity discovery", state.ActivitiesComplete ? "complete" : "in progress", $"{state.ActivityOffset:N0} records paged"),
            new("Health discovery", state.DiscoveryYear < 2000 ? "complete" : "pending", state.DiscoveryYear < 2000 ? "Discovery finished" : $"Next year: {state.DiscoveryYear}"),
            new("Wellness backfill", state.HistoryComplete || state.HistoryCursor < new DateOnly(2000, 1, 1) ? "complete" : state.HistoryCursor is null ? "pending" : "in progress", state.HistoryCursor is { } cursor ? $"Checkpoint: {cursor:yyyy-MM-dd}" : "Waiting for discovery"),
            new("File processing", state.HistoryComplete ? "complete" : "in progress", "Detailed activity file queue")
        };
        return new("online", "connected", watch.Elapsed.TotalMilliseconds, worker, configured, time.GetUtcNow(), runtime, state?.Phase ?? "Waiting for first sync", state?.Error, state?.LastSuccess,
            await db.Jobs.CountAsync(x => x.CompletedAt == null && x.Status == JobStatus.Queued, ct), await db.Jobs.CountAsync(x => x.CompletedAt == null && x.Status == JobStatus.Running, ct),
            await db.Activities.CountAsync(x => x.DetailStatus == DetailStatus.Pending, ct), await db.Activities.CountAsync(x => x.DetailStatus == DetailStatus.Available, ct), await db.Activities.CountAsync(x => x.DetailStatus != DetailStatus.Pending && x.DetailStatus != DetailStatus.Available, ct), checkpoints,
            jobs.Select(x => new SystemJob(x.Id, x.RequestedAt, x.CompletedAt, x.Status, x.Attempts, x.NotBefore, x.CompletedAt is { } end ? (end - x.RequestedAt).TotalSeconds : null)).ToList());
    }
}
