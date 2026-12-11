using GarminAnalytics;

namespace GarminAnalytics.Tests;

// Stands in for a newly added kind of Garmin data: three steps of history.
internal sealed class FakeSource : IImportSource
{
    public int Steps;
    public string Name => "fake";
    public string Label => "Fake";
    public int Priority => 0;
    public Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct) => Task.CompletedTask;
    public Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        Steps++;
        checkpoint.Offset++;
        checkpoint.Complete = checkpoint.Offset == 3;
        return Task.CompletedTask;
    }
    public string Describe(SourceCheckpoint checkpoint) => $"{checkpoint.Offset} steps";
}
