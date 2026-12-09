namespace GarminAnalytics;

// PostgreSQL advisory lock keys. Keep them stable: running instances of different versions must agree.
public static class AdvisoryLocks
{
    // Serializes sync requests so concurrent page loads queue at most one job.
    public const long SyncRequest = 78001;
    // Held by the worker for a whole tick so only one process imports at a time.
    public const long SyncWorker = 78002;
}
