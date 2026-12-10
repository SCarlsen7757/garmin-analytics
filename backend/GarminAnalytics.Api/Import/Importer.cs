using System.IO.Compression;
using System.Text.Json;
using Dynastream.Fit;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class Importer(AppDb db, IGarminClient client, TimeProvider time, LocalCalendar calendar, SystemTelemetry? telemetry = null)
{
    private async Task Save(CancellationToken ct)
    {
        var count = await db.SaveChangesAsync(ct);
        telemetry?.Rows(count);
    }
    public async Task<JsonElement?> Fetch(string capability, string path, CancellationToken ct)
    {
        var status = await db.Capabilities.FindAsync([capability], ct) ?? new Capability { Name = capability };
        if (db.Entry(status).State == EntityState.Detached)
            db.Add(status);
        try
        {
            var data = await client.Json(path, ct);
            status.Status = data is null ? CapabilityStatus.AvailableNoData : CapabilityStatus.Available;
            status.CheckedAt = time.GetUtcNow();
            if (data is { } value)
                await Raw(path, value.GetRawText(), null, ct);
            await Save(ct);
            return data;
        }
        catch (GarminException e) when (e.Status is 403 or 404)
        {
            status.Status = CapabilityStatus.Unavailable;
            status.CheckedAt = time.GetUtcNow();
            await Save(ct);
            return null;
        }
    }
    public async Task Raw(string key, string json, byte[]? file, CancellationToken ct)
    {
        var row = await db.Payloads.FindAsync([key], ct);
        if (row is null)
        {
            row = new RawPayload { Key = key };
            db.Add(row);
        }
        row.Json = json;
        row.File = file;
        row.RetrievedAt = time.GetUtcNow();
    }
    public async Task Put(DateOnly date, string metric, double? value, CancellationToken ct)
    {
        var row = await db.Metrics.FindAsync([date, metric], ct);
        if (value is null)
        {
            if (row is not null)
                db.Remove(row);
            return;
        }
        if (row is null)
        {
            row = new DailyMetric { Date = date, Metric = metric };
            db.Add(row);
        }
        row.Value = value.Value;
    }
    public async Task Health(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var data = await Fetch("health", $"/usersummary-service/v2/dailysummaries?startDate={from:yyyy-MM-dd}&endDate={to:yyyy-MM-dd}", ct);
        foreach (var row in data?.Field("data").Rows() ?? [])
        {
            if (!DateOnly.TryParse(row.Text("calendarDate"), out var date))
                continue;
            await Put(date, "restingHr", row.Number("heartRate", "restingValue"), ct);
            await Put(date, "stress", row.Number("stress", "avgLevel"), ct);
            await Put(date, "bodyBattery", row.Number("bodyBattery", "maxValue"), ct);
            await Put(date, "steps", row.Number("movement", "steps", "value"), ct);
            await Put(date, "calories", row.Number("calories", "burnedTotal"), ct);
            await Put(date, "caloriesResting", row.Number("calories", "burnedResting"), ct);
        }
        await Save(ct);
    }
    public async Task Wellness(DateOnly from, DateOnly to, CancellationToken ct)
    {
        await Sleep(from, to, ct);
        await Hrv(from, to, ct);
        await Weight(from, to, ct);
    }
    public async Task Sleep(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var sleep = await Fetch("sleep", $"/sleep-service/sleep/dailySleepSummariesByDate?startDate={from:yyyy-MM-dd}&endDate={to:yyyy-MM-dd}", ct);
        foreach (var row in sleep?.Rows() ?? [])
        {
            if (!DateOnly.TryParse(row.Text("calendarDate"), out var date))
                continue;
            foreach (var (metric, field) in new[] { ("sleep", "sleepTimeSeconds"), ("deep", "deepSleepSeconds"), ("light", "lightSleepSeconds"), ("rem", "remSleepSeconds"), ("awake", "awakeSleepSeconds") })
                await Put(date, metric, row.Number(field) / 3600, ct);
            await Put(date, "sleepScore", row.Number("sleepScores", "overall", "value"), ct);
            var start = row.Timestamp("sleepStartTimestampGMT");
            var end = row.Timestamp("sleepEndTimestampGMT");
            await Put(date, "bedtime", start is { } s ? (calendar.ToLocal(s).TimeOfDay.TotalHours + 12) % 24 : null, ct);
            await Put(date, "wakeTime", end is { } e ? calendar.ToLocal(e).TimeOfDay.TotalHours : null, ct);
        }
        await Save(ct);
    }
    public async Task Hrv(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var hrv = await Fetch("hrv", $"/hrv-service/hrv/daily/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}", ct);
        foreach (var row in hrv?.Field("hrvSummaries").Rows() ?? [])
            if (DateOnly.TryParse(row.Text("calendarDate"), out var date))
                await Put(date, "hrv", row.Number("lastNightAvg"), ct);
        await Save(ct);
    }
    public async Task Weight(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var weight = await Fetch("weight", $"/weight-service/weight/range/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}", ct);
        foreach (var row in weight?.Field("dailyWeightSummaries").Rows() ?? [])
            if (DateOnly.TryParse(row.Text("summaryDate"), out var date))
                await Put(date, "weight", WeightKg(row.Number("latestWeight", "weight")), ct);
        await Save(ct);
    }
    // Live Personal API responses use grams despite Swagger describing kilograms.
    // Also accept kg in case Garmin corrects the representation in the future.
    public static double? WeightKg(double? value) => value > 1000 ? value / 1000 : value;
    // Imports one page of up to 50 activities of a sport (an ActivitySports key), newest first.
    public async Task<int> Activities(string sport, int offset, DateOnly? from, CancellationToken ct)
    {
        var path = $"/activitylist-service/activities/search/activities?activityType={sport}&start={offset}&limit=50" + (from is { } d ? $"&startDate={d:yyyy-MM-dd}" : "");
        var data = await Fetch(sport, path, ct);
        var rows = data?.Rows().ToList() ?? [];
        foreach (var row in rows)
        {
            var id = (long)(row.Number("activityId") ?? 0);
            var started = row.Timestamp("startTimeGMT");
            if (id == 0 || started is null)
                continue;
            var run = await db.Activities.FindAsync([id], ct);
            if (run is null)
            {
                run = new Activity { Id = id };
                db.Add(run);
            }
            run.Sport = sport;
            run.TypeKey = row.Text("activityType", "typeKey");
            run.Name = row.Text("activityName") ?? "Activity";
            run.StartedAt = started.Value;
            var localText = row.Text("startTimeLocal");
            run.Date = localText is { Length: >= 10 } && DateOnly.TryParse(localText[..10], out var local) ? local : calendar.ToLocalDate(started.Value);
            run.DistanceKm = (row.Number("distance") ?? 0) / 1000;
            run.DurationSeconds = row.Number("duration") ?? 0;
            run.ElevationM = row.Number("elevationGain");
            run.AverageHr = row.Number("averageHR");
            run.Calories = row.Number("calories");
            await Raw($"run/{id}", row.GetRawText(), null, ct);
        }
        await Save(ct);
        return rows.Count;
    }
    public async Task Details(Activity run, CancellationToken ct)
    {
        try
        {
            // A FIT file saved earlier is read again instead of downloading it a second time.
            var bytes = await db.Payloads.AsNoTracking().Where(x => x.Key == $"fit/{run.Id}").Select(x => x.File).FirstOrDefaultAsync(ct);
            if (bytes is null)
            {
                await Fetch("runDetails", $"/activity-service/activity/{run.Id}", ct);
                bytes = await client.Download(run.Id, ct);
                if (bytes is null)
                {
                    run.DetailStatus = DetailStatus.Unavailable;
                    await Save(ct);
                    return;
                }
                await Raw($"fit/{run.Id}", "{}", bytes, ct);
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
