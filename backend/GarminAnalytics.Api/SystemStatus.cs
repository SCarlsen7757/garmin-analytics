using System.Diagnostics;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed record RequestMetrics(long Requests, long Failures, long RateLimits, long Retries, double? AverageMs, long Bytes);
public sealed record ImportOperation(DateTimeOffset StartedAt, DateTimeOffset? CompletedAt, string Phase, string Status, double DurationSeconds, long RowsWritten);
public sealed record RuntimeMetrics(DateTimeOffset StartedAt, double UptimeSeconds, DateTimeOffset? LastHeartbeat, ImportOperation? Current, List<ImportOperation> RecentOperations, RequestMetrics Garmin, long RowsWritten, double RowsPerMinute);

// Process-local counters are explicitly separate from the durable sync job history.
// Only operational metadata is retained: never URLs, credentials or response bodies.
public sealed class SystemTelemetry(TimeProvider time)
{
    private readonly object gate = new();
    private readonly DateTimeOffset started = time.GetUtcNow();
    private readonly Queue<ImportOperation> recent = new();
    private ImportOperation? current;
    private DateTimeOffset? heartbeat;
    private long requests, failures, rateLimits, retries, bytes, rows, operationRows;
    private double requestMs;
    public void Heartbeat() { lock (gate) heartbeat = time.GetUtcNow(); }
    public void Begin(string phase)
    {
        lock (gate)
        {
            operationRows = rows;
            current = new(time.GetUtcNow(), null, phase, "running", 0, 0);
        }
    }
    public void Phase(string phase)
    {
        lock (gate)
        {
            if (current is not null)
                current = current with { Phase = phase };
        }
    }
    public void Rows(int count) { lock (gate) rows += count; }
    public void Request(double milliseconds, int status, long size)
    {
        lock (gate)
        {
            requests++;
            requestMs += milliseconds;
            bytes += size;
            if (status == 0 || status >= 400)
                failures++;
            if (status == 429)
                rateLimits++;
        }
    }
    public void Retry() { lock (gate) retries++; }
    public void End(string status)
    {
        lock (gate)
        {
            if (current is null)
                return;
            recent.Enqueue(current with { CompletedAt = time.GetUtcNow(), Status = status, DurationSeconds = (time.GetUtcNow() - current.StartedAt).TotalSeconds, RowsWritten = rows - operationRows });
            while (recent.Count > 30)
                recent.Dequeue();
            current = null;
        }
    }
    public RuntimeMetrics Snapshot()
    {
        lock (gate)
        {
            var seconds = Math.Max(0, (time.GetUtcNow() - started).TotalSeconds);
            return new(started, seconds, heartbeat, current is null ? null : current with { DurationSeconds = (time.GetUtcNow() - current.StartedAt).TotalSeconds, RowsWritten = rows - operationRows }, recent.Reverse().ToList(),
                new(requests, failures, rateLimits, retries, requests == 0 ? null : requestMs / requests, bytes), rows, seconds > 0 ? rows / seconds * 60 : 0);
        }
    }
}

public sealed record ImportCheckpoint(string Name, string Status, string Detail);
public sealed record SystemJob(long Id, DateTimeOffset RequestedAt, DateTimeOffset? CompletedAt, string Status, int Attempts, DateTimeOffset NotBefore, double? TurnaroundSeconds);
public sealed record SystemStatus(string Api, string Database, double DatabaseLatencyMs, string Worker, bool Configured, DateTimeOffset ObservedAt, RuntimeMetrics Runtime,
    string Phase, string? Error, DateTimeOffset? LastSuccess, int QueuedJobs, int RunningJobs, int PendingFiles, int CompletedFiles, int UnavailableFiles,
    List<ImportCheckpoint> Checkpoints, List<SystemJob> Jobs);

public static class SystemEndpoint
{
    public static async Task<SystemStatus> Read(AppDb db, SystemTelemetry telemetry, IConfiguration config, TimeProvider time, CancellationToken ct)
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
        var configured = !string.IsNullOrWhiteSpace(config["GARMIN_API_KEY"]);
        var worker = config.GetValue<bool>("DisableWorker") ? "disabled" : !configured ? "unconfigured" : runtime.LastHeartbeat is null ? "starting" : time.GetUtcNow() - runtime.LastHeartbeat > TimeSpan.FromSeconds(30) ? "heartbeat delayed" : "online";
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
            await db.Jobs.CountAsync(x => x.CompletedAt == null && x.Status == "queued", ct), await db.Jobs.CountAsync(x => x.CompletedAt == null && x.Status == "running", ct),
            await db.Runs.CountAsync(x => x.DetailStatus == "pending", ct), await db.Runs.CountAsync(x => x.DetailStatus == "available", ct), await db.Runs.CountAsync(x => x.DetailStatus != "pending" && x.DetailStatus != "available", ct), checkpoints,
            jobs.Select(x => new SystemJob(x.Id, x.RequestedAt, x.CompletedAt, x.Status, x.Attempts, x.NotBefore, x.CompletedAt is { } end ? (end - x.RequestedAt).TotalSeconds : null)).ToList());
    }
}
