namespace GarminAnalytics;

public sealed class SyncState
{
    // The phase shown before the worker's first sync.
    public const string FirstPhase = "Waiting for first sync";
    public int Id { get; set; } = 1;
    public DateTimeOffset? LastSuccess { get; set; }
    public string Phase { get; set; } = FirstPhase;
    public string? Error { get; set; }
}
