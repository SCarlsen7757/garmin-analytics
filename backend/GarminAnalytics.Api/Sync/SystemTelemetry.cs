namespace GarminAnalytics;

public sealed record RequestMetrics(long Requests, long Failures, long RateLimits);

public sealed record RuntimeMetrics(DateTimeOffset StartedAt, double UptimeSeconds, DateTimeOffset? LastHeartbeat, RequestMetrics Garmin);

// Process-local counters that explain a slow or failing import; they reset when the backend restarts.
// Only operational metadata is retained: never URLs, credentials or response bodies.
public sealed class SystemTelemetry(TimeProvider time)
{
    private readonly object gate = new();
    private readonly DateTimeOffset started = time.GetUtcNow();
    private DateTimeOffset? heartbeat;
    private long requests, failures, rateLimits;

    public void Heartbeat() { lock (gate) heartbeat = time.GetUtcNow(); }

    // Status 0 is a request that got no response.
    public void Request(int status)
    {
        lock (gate)
        {
            requests++;
            if (status == 0 || status >= 400)
                failures++;
            if (status == 429)
                rateLimits++;
        }
    }

    public RuntimeMetrics Snapshot()
    {
        lock (gate)
            return new(started, Math.Max(0, (time.GetUtcNow() - started).TotalSeconds), heartbeat, new(requests, failures, rateLimits));
    }
}
