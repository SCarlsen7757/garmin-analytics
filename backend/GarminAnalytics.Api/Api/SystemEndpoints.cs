using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// Status is complete, in progress, pending or retrying. Progress is the share of the source's history imported, from 0
// to 1, or null when it cannot be told. Note is a short remark from the source, such as files Garmin could not supply.
public sealed record ImportCheckpoint(string Name, string Status, double? Progress, string? Note);

// What the System page shows. NextRetry is when a failed import step is tried again, if one is waiting.
public sealed record SystemStatus(string Api, string Database, string Worker, bool Configured, DateTimeOffset ObservedAt, RuntimeMetrics Runtime,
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
        var worker = app.Value.DisableWorker ? "disabled" : !configured ? "unconfigured" : runtime.LastHeartbeat is null ? "starting" : time.GetUtcNow() - runtime.LastHeartbeat > TimeSpan.FromSeconds(30) ? "heartbeat delayed" : "online";
        if (!connected)
            return new("online", "unavailable", worker, configured, time.GetUtcNow(), runtime, "Database unavailable", null, null, null, history.Start, null, []);
        var state = await db.SyncStates.AsNoTracking().FirstOrDefaultAsync(ct);
        var nextRetry = await db.Jobs.Where(x => x.CompletedAt == null && x.Status == JobStatus.Queued && x.Attempts > 0).MinAsync(x => (DateTimeOffset?)x.NotBefore, ct);
        var sources = await progress.Read(track: false, ct);
        var checkpoints = new List<ImportCheckpoint>();
        foreach (var x in sources)
            checkpoints.Add(new(x.Source.Label,
                !x.HasWork ? "complete" : x.Checkpoint.Error is not null ? "retrying" : x.Checkpoint.LastSuccess is null ? "pending" : "in progress",
                x.Progress, await x.Source.NoteAsync(ct)));
        return new("online", "connected", worker, configured, time.GetUtcNow(), runtime, state?.Phase ?? "Waiting for first sync", state?.Error, state?.LastSuccess,
            nextRetry, history.Start, ImportProgress.Overall(sources), checkpoints);
    }
}
