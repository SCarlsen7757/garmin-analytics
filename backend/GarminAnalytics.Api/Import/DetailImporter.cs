using System.IO.Compression;
using System.Text.Json;
using Dynastream.Fit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// Laps and samples from activity FIT files. A downloaded file is stored as fit/{id}, so it can be read again
// when FitReader learns new fields, and route outlines can be computed again when RouteShapes changes.
public sealed class DetailImporter(AppDb db, GarminFetcher garmin, ImportStore store, IOptions<RouteShapeOptions> routes, ILogger<DetailImporter> logger)
{
    // How many runs one refresh step re-reads from saved files, so a step stays short.
    public const int RefreshBatchSize = 20;
    private Task Save(CancellationToken ct) => store.Save(ct);
    private int TrimMeters => routes.Value.TrimMeters;
    private Task<byte[]?> SavedFile(long id, CancellationToken ct) =>
        db.Payloads.AsNoTracking().Where(x => x.Key == PayloadKeys.Fit(id)).Select(x => x.File).FirstOrDefaultAsync(ct);
    // Replaces the run's laps, samples and route with a decoded file; the caller saves inside its transaction.
    private async Task ReplaceDetail(long id, FitActivity decoded, CancellationToken ct)
    {
        await db.ActivityLaps.Where(x => x.ActivityId == id).ExecuteDeleteAsync(ct);
        await db.ActivitySamples.Where(x => x.ActivityId == id).ExecuteDeleteAsync(ct);
        db.AddRange(decoded.Laps);
        db.AddRange(decoded.Samples);
        await SetRoute(id, decoded.Fixes, ct);
    }
    public async Task Details(Activity run, CancellationToken ct)
    {
        try
        {
            // A FIT file saved earlier is read again instead of downloading it a second time.
            var bytes = await SavedFile(run.Id, ct);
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
                await store.Payload(PayloadKeys.FitSource, PayloadKeys.Fit(run.Id), "{}", bytes, 0, ct);
            }
            if (await Decode(bytes, run.Id, ct) is not { } decoded)
            {
                run.DetailStatus = DetailStatus.UnsupportedFormat;
                await Save(ct);
                return;
            }
            // Replace laps and samples atomically, so a failure never leaves an activity with half its detail.
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await ReplaceDetail(run.Id, decoded, ct);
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
        var runs = await db.Activities.Where(x => x.DetailStatus == DetailStatus.Available && x.DetailVersion < FitReader.Version).OrderByDescending(x => x.Date).Take(RefreshBatchSize).ToListAsync(ct);
        if (runs.Count == 0)
            return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        foreach (var run in runs)
        {
            var file = await SavedFile(run.Id, ct);
            try
            {
                if (file is not null && await Decode(file, run.Id, ct) is { } decoded)
                    await ReplaceDetail(run.Id, decoded, ct);
            }
            // A file that cannot be read again keeps its existing laps and samples.
            catch (Exception e) when (e is FitException or InvalidDataException)
            {
                logger.LogDebug("Kept the details of activity {ActivityId}: its saved file could not be read again ({ExceptionType}).", run.Id, e.GetType().Name);
            }
            run.DetailVersion = FitReader.Version;
        }
        await Save(ct);
        await tx.CommitAsync(ct);
        return true;
    }
    // Computes route outlines that are missing or were made by an older RouteShapes or another trim distance, from the
    // saved FIT files and without calling Garmin. Only route rows change. Returns whether any run was processed.
    public async Task<bool> RefreshRoutes(CancellationToken ct)
    {
        var trim = TrimMeters;
        var ids = await db.Activities
            .Where(a => a.DetailStatus == DetailStatus.Available && !db.ActivityRoutes.Any(r => r.ActivityId == a.Id && r.ShapeVersion == RouteShapes.Version && r.TrimMeters == trim))
            .OrderByDescending(a => a.Date).ThenByDescending(a => a.Id).Select(a => a.Id).Take(RefreshBatchSize).ToListAsync(ct);
        if (ids.Count == 0)
            return false;
        foreach (var id in ids)
        {
            var file = await SavedFile(id, ct);
            List<RouteFix> fixes = [];
            try
            {
                if (file is not null && await Decode(file, id, ct) is { } decoded)
                    fixes = decoded.Fixes;
            }
            // A missing or unreadable file is recorded as having no shape, so it is not tried again until the next change.
            catch (Exception e) when (e is FitException or InvalidDataException)
            {
                logger.LogDebug("Activity {ActivityId} has no route outline: its saved file could not be read ({ExceptionType}).", id, e.GetType().Name);
            }
            await SetRoute(id, fixes, ct);
        }
        await Save(ct);
        return true;
    }
    private async Task SetRoute(long id, List<RouteFix> fixes, CancellationToken ct)
    {
        var trim = TrimMeters;
        var shape = RouteShapes.Shape(fixes, id, trim);
        var route = await db.ActivityRoutes.FindAsync([id], ct);
        if (route is null)
        {
            route = new() { ActivityId = id };
            db.ActivityRoutes.Add(route);
        }
        route.ShapeVersion = RouteShapes.Version;
        route.TrimMeters = trim;
        route.Segments = shape is null ? null : JsonSerializer.Serialize(shape);
    }
    private static async Task<FitActivity?> Decode(byte[] bytes, long id, CancellationToken ct)
    {
        using var input = new MemoryStream(bytes);
        if (bytes.Length < 2 || bytes[0] != 'P' || bytes[1] != 'K')
            return FitReader.Read(input, id);
        using var zip = new ZipArchive(input, ZipArchiveMode.Read, true);
        var entry = zip.Entries.FirstOrDefault(x => x.Name.EndsWith(".fit", StringComparison.OrdinalIgnoreCase));
        if (entry is null || entry.Length > GarminClient.MaxFileBytes)
            return null;
        using var fit = new MemoryStream();
        await using (var stream = entry.Open())
            await stream.CopyToAsync(fit, ct);
        fit.Position = 0;
        return FitReader.Read(fit, id);
    }
}
