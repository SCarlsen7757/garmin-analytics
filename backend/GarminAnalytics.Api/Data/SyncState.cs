namespace GarminAnalytics;

public sealed class SyncState
{
    public int Id { get; set; } = 1;
    public DateTimeOffset? LastSuccess { get; set; }
    public int DiscoveryYear { get; set; } = DateTime.UtcNow.Year;
    public DateOnly? EarliestDate { get; set; }
    public DateOnly? HistoryCursor { get; set; }
    public bool HistoryComplete { get; set; }
    public int ActivityOffset { get; set; }
    public bool ActivitiesComplete { get; set; }
    public string Phase { get; set; } = "Waiting for first sync";
    public string? Error { get; set; }
}
