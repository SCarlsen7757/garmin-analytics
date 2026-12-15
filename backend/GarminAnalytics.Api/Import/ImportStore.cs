using System.Text.Json;

namespace GarminAnalytics;

// Writes imported data: raw payloads, daily metrics, sleep windows and HRV status.
public sealed class ImportStore(AppDb db, TimeProvider time)
{
    public Task Save(CancellationToken ct) => db.SaveChangesAsync(ct);

    public async Task Payload(string source, string key, string json, byte[]? file, int mapperVersion, CancellationToken ct)
    {
        var row = await db.Payloads.FindAsync([key], ct);
        if (row is null)
        {
            row = new RawPayload { Key = key };
            db.Add(row);
        }
        row.Source = source;
        row.MapperVersion = mapperVersion;
        row.Json = json;
        row.File = file;
        row.RetrievedAt = time.GetUtcNow();
    }

    // Stores each row that has a key as its own payload, maps it, and saves once.
    public async Task Rows(IPayloadMapper mapper, IEnumerable<JsonElement> rows, Func<JsonElement, string?> key, CancellationToken ct)
    {
        foreach (var row in rows)
        {
            if (key(row) is not { } k)
                continue;
            await Payload(mapper.Name, k, row.GetRawText(), null, mapper.MapperVersion, ct);
            await mapper.MapAsync(row, ct);
        }
        await Save(ct);
    }

    // A missing reading removes any stored value, so a corrected Garmin record never leaves a stale one behind.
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

    public async Task SleepWindow(DateOnly date, DateTimeOffset? start, DateTimeOffset? end, CancellationToken ct)
    {
        var row = await db.SleepWindows.FindAsync([date], ct);
        if (start is null && end is null)
        {
            if (row is not null)
                db.Remove(row);
            return;
        }
        if (row is null)
        {
            row = new SleepWindow { Date = date };
            db.Add(row);
        }
        row.StartUtc = start;
        row.EndUtc = end;
    }

    // A night with no status field at all removes any stored row, like a missing reading.
    public async Task HrvStatus(HrvStatus status, CancellationToken ct)
    {
        var row = await db.HrvStatuses.FindAsync([status.Date], ct);
        if (status is { WeeklyAvgMs: null, BalancedLowMs: null, BalancedHighMs: null, Status: null })
        {
            if (row is not null)
                db.Remove(row);
            return;
        }
        if (row is null)
        {
            row = new HrvStatus { Date = status.Date };
            db.Add(row);
        }
        row.WeeklyAvgMs = status.WeeklyAvgMs;
        row.BalancedLowMs = status.BalancedLowMs;
        row.BalancedHighMs = status.BalancedHighMs;
        row.Status = status.Status;
    }
}
