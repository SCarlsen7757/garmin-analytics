using System.IO.Compression;
using System.Text.Json;
using Dynastream.Fit;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class Importer(AppDb db, IGarminClient client, TimeProvider time, SystemTelemetry? telemetry = null)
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
            status.Status = data is null ? "available-no-data" : "available";
            status.CheckedAt = time.GetUtcNow();
            if (data is { } value)
                await Raw(path, value.GetRawText(), null, ct);
            await Save(ct);
            return data;
        }
        catch (GarminException e) when (e.Status is 403 or 404)
        {
            status.Status = "unavailable";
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
    public async Task<DateOnly?> Health(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var data = await Fetch("health", $"/usersummary-service/v2/dailysummaries?startDate={from:yyyy-MM-dd}&endDate={to:yyyy-MM-dd}", ct);
        DateOnly? earliest = null;
        foreach (var row in data?.Field("data").Rows() ?? [])
        {
            if (!DateOnly.TryParse(row.Text("calendarDate"), out var date))
                continue;
            if (earliest is null || date < earliest)
                earliest = date;
            await Put(date, "restingHr", row.Number("heartRate", "restingValue"), ct);
            await Put(date, "stress", row.Number("stress", "avgLevel"), ct);
            await Put(date, "bodyBattery", row.Number("bodyBattery", "maxValue"), ct);
            await Put(date, "steps", row.Number("movement", "steps", "value"), ct);
            await Put(date, "calories", row.Number("calories", "burnedTotal"), ct);
            await Put(date, "caloriesResting", row.Number("calories", "burnedResting"), ct);
        }
        await Save(ct);
        return earliest;
    }
    public async Task Wellness(DateOnly from, DateOnly to, CancellationToken ct)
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
            await Put(date, "bedtime", start is { } s ? (TimeZoneInfo.ConvertTime(s, Analytics.Zone).TimeOfDay.TotalHours + 12) % 24 : null, ct);
            await Put(date, "wakeTime", end is { } e ? TimeZoneInfo.ConvertTime(e, Analytics.Zone).TimeOfDay.TotalHours : null, ct);
        }
        await Save(ct);
        var hrv = await Fetch("hrv", $"/hrv-service/hrv/daily/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}", ct);
        foreach (var row in hrv?.Field("hrvSummaries").Rows() ?? [])
            if (DateOnly.TryParse(row.Text("calendarDate"), out var date))
                await Put(date, "hrv", row.Number("lastNightAvg"), ct);
        await Save(ct);
        var weight = await Fetch("weight", $"/weight-service/weight/range/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}", ct);
        foreach (var row in weight?.Field("dailyWeightSummaries").Rows() ?? [])
            if (DateOnly.TryParse(row.Text("summaryDate"), out var date))
                await Put(date, "weight", WeightKg(row.Number("latestWeight", "weight")), ct);
        await Save(ct);
    }
    // Live Personal API responses use grams despite Swagger describing kilograms.
    // Also accept kg in case Garmin corrects the representation in the future.
    public static double? WeightKg(double? value) => value > 1000 ? value / 1000 : value;
    public async Task<int> Activities(int offset, DateOnly? from, CancellationToken ct)
    {
        var path = $"/activitylist-service/activities/search/activities?activityType=running&start={offset}&limit=50" + (from is { } d ? $"&startDate={d:yyyy-MM-dd}" : "");
        var data = await Fetch("running", path, ct);
        var rows = data?.Rows().ToList() ?? [];
        foreach (var row in rows)
        {
            var id = (long)(row.Number("activityId") ?? 0);
            var started = row.Timestamp("startTimeGMT");
            if (id == 0 || started is null)
                continue;
            var run = await db.Runs.FindAsync([id], ct);
            if (run is null)
            {
                run = new Run { Id = id };
                db.Add(run);
            }
            run.Name = row.Text("activityName") ?? "Run";
            run.StartedAt = started.Value;
            var localText = row.Text("startTimeLocal");
            run.Date = localText is { Length: >= 10 } && DateOnly.TryParse(localText[..10], out var local) ? local : DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(started.Value, Analytics.Zone).DateTime);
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
    public async Task Details(Run run, CancellationToken ct)
    {
        try
        {
            var summary = await Fetch("runDetails", $"/activity-service/activity/{run.Id}", ct);
            var bytes = await client.Download(run.Id, ct);
            if (bytes is null)
            {
                run.DetailStatus = "unavailable";
                await Save(ct);
                return;
            }
            await Raw($"fit/{run.Id}", "{}", bytes, ct);
            if (await Decode(bytes, run.Id, ct) is not { } decoded)
            {
                run.DetailStatus = "unsupported-format";
                await Save(ct);
                return;
            }
            await db.Laps.Where(x => x.RunId == run.Id).ExecuteDeleteAsync(ct);
            await db.Samples.Where(x => x.RunId == run.Id).ExecuteDeleteAsync(ct);
            db.AddRange(decoded.Laps);
            db.AddRange(decoded.Samples);
            run.DetailStatus = "available";
            run.DetailVersion = FitReader.Version;
            await Save(ct);
        }
        catch (GarminException e) when (e.Status is 403 or 404 or 422)
        {
            run.DetailStatus = "unavailable";
            await Save(ct);
        }
        catch (Exception e) when (e is FitException or InvalidDataException)
        {
            run.DetailStatus = "unsupported-format";
            await Save(ct);
        }
    }
    // Re-reads laps and samples from saved FIT files after FitReader learns new fields, without calling Garmin.
    // Returns whether any run was refreshed so the caller can come back for the next batch.
    public async Task<bool> RefreshDetails(CancellationToken ct)
    {
        var runs = await db.Runs.Where(x => x.DetailStatus == "available" && x.DetailVersion < FitReader.Version).OrderByDescending(x => x.Date).Take(20).ToListAsync(ct);
        foreach (var run in runs)
        {
            var file = await db.Payloads.AsNoTracking().Where(x => x.Key == $"fit/{run.Id}").Select(x => x.File).FirstOrDefaultAsync(ct);
            try
            {
                if (file is not null && await Decode(file, run.Id, ct) is { } decoded)
                {
                    await db.Laps.Where(x => x.RunId == run.Id).ExecuteDeleteAsync(ct);
                    await db.Samples.Where(x => x.RunId == run.Id).ExecuteDeleteAsync(ct);
                    db.AddRange(decoded.Laps);
                    db.AddRange(decoded.Samples);
                }
            }
            catch (Exception e) when (e is FitException or InvalidDataException) { }
            // A file that cannot be read again keeps its existing laps and samples.
            run.DetailVersion = FitReader.Version;
        }
        await Save(ct);
        return runs.Count > 0;
    }
    private static async Task<(List<RunLap> Laps, List<RunSample> Samples)?> Decode(byte[] bytes, long id, CancellationToken ct)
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
public static class FitReader
{
    // Bump when lap or sample fields are added so stored runs are re-read (see Importer.RefreshDetails).
    public const int Version = 3;
    public static (List<RunLap> Laps, List<RunSample> Samples) Read(Stream stream, long id)
    {
        var laps = new List<RunLap>();
        var samples = new List<RunSample>();
        var decoder = new Decode();
        var broadcaster = new MesgBroadcaster();
        decoder.MesgEvent += broadcaster.OnMesg;
        broadcaster.LapMesgEvent += (_, args) =>
        {
            var lap = (LapMesg)args.mesg;
            laps.Add(new()
            {
                RunId = id,
                Index = laps.Count + 1,
                DistanceKm = lap.GetTotalDistance() / 1000d,
                DurationSeconds = lap.GetTotalTimerTime(),
                AverageHr = lap.GetAvgHeartRate(),
                // FIT stores running cadence as strides per minute, while Garmin shows steps per minute.
                AverageCadence = lap.GetAvgCadence() is { } cadence ? (cadence + (lap.GetAvgFractionalCadence() ?? 0)) * 2d : null,
                AscentM = lap.GetTotalAscent(),
                DescentM = lap.GetTotalDescent()
            });
        };
        broadcaster.RecordMesgEvent += (_, args) =>
        {
            var record = (RecordMesg)args.mesg;
            var timestamp = record.GetTimestamp();
            if (timestamp is null)
                return;
            var speed = record.GetEnhancedSpeed() ?? record.GetSpeed();
            samples.Add(new()
            {
                RunId = id,
                Index = samples.Count,
                Timestamp = new DateTimeOffset(System.DateTime.SpecifyKind(timestamp.GetDateTime(), DateTimeKind.Utc)),
                DistanceKm = record.GetDistance() / 1000d,
                HeartRate = record.GetHeartRate(),
                ElevationM = record.GetEnhancedAltitude() ?? record.GetAltitude(),
                Pace = speed > 0 ? 1000d / speed / 60 : null,
                Cadence = record.GetCadence() is { } cadence ? (cadence + (record.GetFractionalCadence() ?? 0)) * 2d : null
            });
        };
        decoder.Read(stream);
        return (laps, samples);
    }
}
