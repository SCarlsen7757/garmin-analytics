namespace GarminAnalytics;

// The activity list of one sport, paged newest first.
public sealed class ActivityListSource(string sport, Importer importer) : IImportSource
{
    public const int PageSize = 50;
    public string Name => $"activities:{sport}";
    public string Label => $"{char.ToUpperInvariant(sport[0])}{sport[1..]} activities";
    public int Priority => 10;

    public async Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        for (var offset = 0; ; offset += PageSize)
            if (await importer.Activities(sport, offset, from, ct) < PageSize)
                break;
    }

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        var count = await importer.Activities(sport, checkpoint.Offset, null, ct);
        checkpoint.Offset += count;
        checkpoint.Complete = count < PageSize;
    }

    public string Describe(SourceCheckpoint checkpoint) => $"{checkpoint.Offset:N0} activities paged";
}
