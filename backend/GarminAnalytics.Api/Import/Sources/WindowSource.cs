namespace GarminAnalytics;

// A source backfilled in 31-day windows from a week ago back to 2000. The cursor is the inclusive upper bound of
// the next window; the recent week is covered by the refresh.
public abstract class WindowSource : IImportSource
{
    public const int WindowDays = 30;
    public abstract string Name { get; }
    public abstract string Label { get; }
    public int Priority => 30;

    protected abstract Task Fetch(DateOnly from, DateOnly to, CancellationToken ct);

    public Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct) => Fetch(from, to, ct);

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        var upper = checkpoint.Cursor ?? today.AddDays(-7);
        var from = upper.AddDays(-WindowDays);
        if (from < ImportHistory.Start)
            from = ImportHistory.Start;
        if (upper >= ImportHistory.Start)
            await Fetch(from, upper, ct);
        checkpoint.Cursor = from.AddDays(-1);
        checkpoint.Complete = checkpoint.Cursor < ImportHistory.Start;
    }

    public string Describe(SourceCheckpoint checkpoint) =>
        checkpoint.Complete ? "Imported back to 2000" : checkpoint.Cursor is { } cursor ? $"Checkpoint: {cursor:yyyy-MM-dd}" : "Starting from a week ago";
}

public sealed class SleepSource(Importer importer) : WindowSource
{
    public override string Name => "sleep";
    public override string Label => "Sleep";
    protected override Task Fetch(DateOnly from, DateOnly to, CancellationToken ct) => importer.Sleep(from, to, ct);
}

public sealed class HrvSource(Importer importer) : WindowSource
{
    public override string Name => "hrv";
    public override string Label => "HRV";
    protected override Task Fetch(DateOnly from, DateOnly to, CancellationToken ct) => importer.Hrv(from, to, ct);
}

public sealed class WeightSource(Importer importer) : WindowSource
{
    public override string Name => "weight";
    public override string Label => "Weight";
    protected override Task Fetch(DateOnly from, DateOnly to, CancellationToken ct) => importer.Weight(from, to, ct);
}
