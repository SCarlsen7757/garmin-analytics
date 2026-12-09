namespace GarminAnalytics;

// All-day health summaries (resting heart rate, stress, Body Battery, steps, calories), one calendar year per step
// from the current year back to 2000.
public sealed class DailySummarySource(Importer importer) : IImportSource
{
    public string Name => "daily-summary";
    public string Label => "All-day health";
    public int Priority => 20;

    public Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct) => importer.Health(from, to, ct);

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        var year = checkpoint.Cursor?.Year ?? today.Year;
        await importer.Health(new(year, 1, 1), year == today.Year ? today : new(year, 12, 31), ct);
        checkpoint.Cursor = new(year - 1, 1, 1);
        checkpoint.Complete = year - 1 < ImportHistory.Start.Year;
    }

    public string Describe(SourceCheckpoint checkpoint) =>
        checkpoint.Complete ? "Imported back to 2000" : checkpoint.Cursor is { } next ? $"Next year: {next.Year}" : "Starting with this year";
}
