using System.IO.Compression;
using Dynastream.Fit;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

// Laps and samples from activity FIT files. A downloaded file is stored as fit/{id}, so it can be read again
// when FitReader learns new fields.
public sealed class DetailImporter(AppDb db, GarminFetcher garmin, ImportStore store)
{
    private Task Save(CancellationToken ct) => store.Save(ct);
    public async Task Details(Activity run, CancellationToken ct)
    {
        try
        {
            // A FIT file saved earlier is read again instead of downloading it a second time.
            var bytes = await db.Payloads.AsNoTracking().Where(x => x.Key == $"fit/{run.Id}").Select(x => x.File).FirstOrDefaultAsync(ct);
            if (bytes is null)
            {
                // The activity record checks access before the download; its JSON is not kept.
                await garmin.Fetch("runDetails", $"/activity-service/activity/{run.Id}", ct);
                bytes = await garmin.Download(run.Id, ct);
                if (bytes is null)
                {
                    run.DetailStatus = DetailStatus.Unavailable;
                    await Save(ct);
                    return;
                }
                await store.Payload("fit", $"fit/{run.Id}", "{}", bytes, 0, ct);
            }
            if (await Decode(bytes, run.Id, ct) is not { } decoded)
            {
                run.DetailStatus = DetailStatus.UnsupportedFormat;
                await Save(ct);
                return;
            }
            // Replace laps and samples atomically, so a failure never leaves an activity with half its detail.
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.ActivityLaps.Where(x => x.ActivityId == run.Id).ExecuteDeleteAsync(ct);
            await db.ActivitySamples.Where(x => x.ActivityId == run.Id).ExecuteDeleteAsync(ct);
            db.AddRange(decoded.Laps);
            db.AddRange(decoded.Samples);
            run.DetailStatus = DetailStatus.Available;
            run.DetailVersion = FitReader.Version;
            await Save(ct);
            await tx.CommitAsync(ct);
        }
        catch (GarminException e) when (e.Status is 403 or 404 or 422)
        {
            run.DetailStatus = DetailStatus.Unavailable;
            await Save(ct);
        }
        catch (Exception e) when (e is FitException or InvalidDataException)
        {
            run.DetailStatus = DetailStatus.UnsupportedFormat;
            await Save(ct);
        }
    }
    // Re-reads laps and samples from saved FIT files after FitReader learns new fields, without calling Garmin.
    // Returns whether any run was refreshed so the caller can come back for the next batch.
    public async Task<bool> RefreshDetails(CancellationToken ct)
    {
        var runs = await db.Activities.Where(x => x.DetailStatus == DetailStatus.Available && x.DetailVersion < FitReader.Version).OrderByDescending(x => x.Date).Take(20).ToListAsync(ct);
        if (runs.Count == 0)
            return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        foreach (var run in runs)
        {
            var file = await db.Payloads.AsNoTracking().Where(x => x.Key == $"fit/{run.Id}").Select(x => x.File).FirstOrDefaultAsync(ct);
            try
            {
                if (file is not null && await Decode(file, run.Id, ct) is { } decoded)
                {
                    await db.ActivityLaps.Where(x => x.ActivityId == run.Id).ExecuteDeleteAsync(ct);
                    await db.ActivitySamples.Where(x => x.ActivityId == run.Id).ExecuteDeleteAsync(ct);
                    db.AddRange(decoded.Laps);
                    db.AddRange(decoded.Samples);
                }
            }
            catch (Exception e) when (e is FitException or InvalidDataException) { }
            // A file that cannot be read again keeps its existing laps and samples.
            run.DetailVersion = FitReader.Version;
        }
        await Save(ct);
        await tx.CommitAsync(ct);
        return true;
    }
    private static async Task<(List<ActivityLap> Laps, List<ActivitySample> Samples)?> Decode(byte[] bytes, long id, CancellationToken ct)
    {
        using var input = new MemoryStream(bytes);
        if (bytes.Length < 2 || bytes[0] != 'P' || bytes[1] != 'K')
            return FitReader.Read(input, id);
        using var zip = new ZipArchive(input, ZipArchiveMode.Read, true);
        var entry = zip.Entries.FirstOrDefault(x => x.Name.EndsWith(".fit", StringComparison.OrdinalIgnoreCase));
        if (entry is null || entry.Length > 50_000_000)
            return null;
        using var fit = new MemoryStream();
        await using (var stream = entry.Open())
            await stream.CopyToAsync(fit, ct);
        fit.Position = 0;
        return FitReader.Read(fit, id);
    }
}
