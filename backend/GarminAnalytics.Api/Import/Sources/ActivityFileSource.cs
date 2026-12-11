using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

// Laps and samples from activity FIT files, newest first. New activities can reopen the queue at any time,
// so its work is whatever is pending rather than a stored flag.
public sealed class ActivityFileSource(AppDb db, DetailImporter importer) : IImportSource
{
    public const int BatchSize = 5;
    public string Name => "activity-files";
    public string Label => "Activity files";
    public int Priority => 40;

    public Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct) => Task.CompletedTask;

    public Task<bool> HasWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) => db.Activities.AnyAsync(x => x.DetailStatus == DetailStatus.Pending, ct);

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        foreach (var activity in await Pending(BatchSize, ct))
            await importer.Details(activity, ct);
        checkpoint.Complete = !await HasWorkAsync(checkpoint, ct);
    }

    // Imports the newest pending file, so recent activities get their detail while other history is still backfilling.
    public Task<bool> HasInterleavedWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) => HasWorkAsync(checkpoint, ct);
    public async Task InterleaveAsync(CancellationToken ct)
    {
        foreach (var activity in await Pending(1, ct))
            await importer.Details(activity, ct);
    }

    // Files read out of all activities. It can fall while the activity lists still add runs to the queue.
    public async Task<double?> ProgressAsync(SourceCheckpoint checkpoint, bool hasWork, DateOnly today, CancellationToken ct)
    {
        if (!hasWork)
            return 1;
        var total = await db.Activities.CountAsync(ct);
        return total == 0 ? null : (double)await db.Activities.CountAsync(x => x.DetailStatus != DetailStatus.Pending, ct) / total;
    }

    // Activities whose file Garmin could not supply, or supplied in a format the importer cannot read.
    public async Task<string?> NoteAsync(CancellationToken ct) =>
        await db.Activities.CountAsync(x => x.DetailStatus == DetailStatus.Unavailable || x.DetailStatus == DetailStatus.UnsupportedFormat, ct) is var count and > 0
            ? $"{count:N0} without a readable file" : null;

    public string Describe(SourceCheckpoint checkpoint) => "Laps and samples, newest first";

    private Task<List<Activity>> Pending(int count, CancellationToken ct) =>
        db.Activities.Where(x => x.DetailStatus == DetailStatus.Pending).OrderByDescending(x => x.Date).Take(count).ToListAsync(ct);
}
