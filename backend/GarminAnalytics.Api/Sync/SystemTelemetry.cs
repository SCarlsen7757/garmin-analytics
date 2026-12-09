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
