namespace GarminAnalytics;

public sealed class SyncState
{
    public int Id { get; set; } = 1;
    public DateTimeOffset? LastSuccess { get; set; }
    public string Phase { get; set; } = "Waiting for first sync";
    public string? Error { get; set; }
}
