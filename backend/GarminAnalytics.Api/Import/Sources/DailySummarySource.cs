using System.Text.Json;

namespace GarminAnalytics;

// All-day health summaries (resting heart rate, stress, Body Battery, steps, calories), one calendar year per step
// from the current year back to the history start. Each day is stored as daily-summary/{date}.
public sealed class DailySummarySource(GarminFetcher garmin, ImportStore store, ImportHistory history) : IImportSource, IPayloadMapper
{
    public string Name => "daily-summary";
    public string Label => "All-day health";
    public int Priority => 20;
    public int MapperVersion => 1;

    public async Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var data = await garmin.Fetch("health", $"/usersummary-service/v2/dailysummaries?startDate={from:yyyy-MM-dd}&endDate={to:yyyy-MM-dd}", ct);
        await store.Rows(this, data?.Field("data").Rows() ?? [], row => DailyRows.Key(Name, row, "calendarDate"), ct);
    }

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        var year = checkpoint.Cursor?.Year ?? today.Year;
        var from = new DateOnly(year, 1, 1);
        if (from < history.Start)
            from = history.Start;
        await RefreshAsync(from, year == today.Year ? today : new(year, 12, 31), ct);
        checkpoint.Cursor = new(year - 1, 1, 1);
        checkpoint.Complete = year - 1 < history.Start.Year;
    }

    // The cursor, not the stored flag, says whether work is left, so moving the history start earlier reopens the source.
    public Task<bool> HasWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) =>
        Task.FromResult(checkpoint.Cursor is { } next ? next.Year >= history.Start.Year : !checkpoint.Complete);

    // The years after the cursor are imported.
    public Task<double?> ProgressAsync(SourceCheckpoint checkpoint, bool hasWork, DateOnly today, CancellationToken ct) =>
        Task.FromResult<double?>(!hasWork ? 1 : history.Covered(checkpoint.Cursor is { } next ? new DateOnly(next.Year + 1, 1, 1) : null, today));

    public string Describe(SourceCheckpoint checkpoint) =>
        checkpoint.Cursor is { } done && done.Year < history.Start.Year ? $"Imported back to {history.Start:yyyy-MM-dd}"
        : checkpoint.Cursor is { } next ? $"Next year: {next.Year}" : "Starting with this year";

    public async Task MapAsync(JsonElement row, CancellationToken ct)
    {
        if (!DateOnly.TryParse(row.Text("calendarDate"), out var date))
            return;
        await store.Put(date, MetricIds.RestingHr, row.Number("heartRate", "restingValue"), ct);
        await store.Put(date, MetricIds.Stress, row.Number(MetricIds.Stress, "avgLevel"), ct);
        await store.Put(date, MetricIds.BodyBattery, row.Number(MetricIds.BodyBattery, "maxValue"), ct);
        await store.Put(date, MetricIds.Steps, row.Number("movement", MetricIds.Steps, "value"), ct);
        await store.Put(date, MetricIds.Calories, row.Number(MetricIds.Calories, "burnedTotal"), ct);
        await store.Put(date, MetricIds.CaloriesResting, row.Number(MetricIds.Calories, "burnedResting"), ct);
    }
}

public static class DailyRows
{
    // The payload key of a row that describes one day, or null when the row has no valid date.
    public static string? Key(string source, JsonElement row, string dateField) =>
        DateOnly.TryParseExact(row.Text(dateField), "yyyy-MM-dd", out var date) ? PayloadKeys.Daily(source, date) : null;
}
