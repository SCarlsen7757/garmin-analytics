using System.Text.Json;

namespace GarminAnalytics;

// A daily source backfilled in 31-day windows from a week ago back to 2000. The cursor is the inclusive upper bound
// of the next window; the recent week is covered by the refresh. Each day is stored as {Name}/{date}.
public abstract class WindowSource(GarminFetcher garmin, ImportStore store) : IImportSource, IPayloadMapper
{
    public const int WindowDays = 30;
    public abstract string Name { get; }
    public abstract string Label { get; }
    public int Priority => 30;
    public abstract int MapperVersion { get; }
    protected ImportStore Store => store;
    // The Garmin path of a date range, and where its rows are in the response.
    protected abstract string Path(DateOnly from, DateOnly to);
    protected abstract IEnumerable<JsonElement> Rows(JsonElement response);
    protected abstract string DateField { get; }

    public abstract Task MapAsync(JsonElement row, CancellationToken ct);

    public async Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var data = await garmin.Fetch(Name, Path(from, to), ct);
        await store.Rows(this, data is { } response ? Rows(response) : [], row => DailyRows.Key(Name, row, DateField), ct);
    }

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        var upper = checkpoint.Cursor ?? today.AddDays(-7);
        var from = upper.AddDays(-WindowDays);
        if (from < ImportHistory.Start)
            from = ImportHistory.Start;
        if (upper >= ImportHistory.Start)
            await RefreshAsync(from, upper, ct);
        checkpoint.Cursor = from.AddDays(-1);
        checkpoint.Complete = checkpoint.Cursor < ImportHistory.Start;
    }

    public string Describe(SourceCheckpoint checkpoint) =>
        checkpoint.Complete ? "Imported back to 2000" : checkpoint.Cursor is { } cursor ? $"Checkpoint: {cursor:yyyy-MM-dd}" : "Starting from a week ago";
}

public sealed class SleepSource(GarminFetcher garmin, ImportStore store) : WindowSource(garmin, store)
{
    public override string Name => "sleep";
    public override string Label => "Sleep";
    public override int MapperVersion => 1;
    protected override string DateField => "calendarDate";
    protected override string Path(DateOnly from, DateOnly to) => $"/sleep-service/sleep/dailySleepSummariesByDate?startDate={from:yyyy-MM-dd}&endDate={to:yyyy-MM-dd}";
    protected override IEnumerable<JsonElement> Rows(JsonElement response) => response.Rows();

    public override async Task MapAsync(JsonElement row, CancellationToken ct)
    {
        if (!DateOnly.TryParse(row.Text(DateField), out var date))
            return;
        foreach (var (metric, field) in new[] { ("sleep", "sleepTimeSeconds"), ("deep", "deepSleepSeconds"), ("light", "lightSleepSeconds"), ("rem", "remSleepSeconds"), ("awake", "awakeSleepSeconds") })
            await Store.Put(date, metric, row.Number(field) / 3600, ct);
        await Store.Put(date, "sleepScore", row.Number("sleepScores", "overall", "value"), ct);
        await Store.SleepWindow(date, row.Timestamp("sleepStartTimestampGMT"), row.Timestamp("sleepEndTimestampGMT"), ct);
    }
}

public sealed class HrvSource(GarminFetcher garmin, ImportStore store) : WindowSource(garmin, store)
{
    public override string Name => "hrv";
    public override string Label => "HRV";
    public override int MapperVersion => 1;
    protected override string DateField => "calendarDate";
    protected override string Path(DateOnly from, DateOnly to) => $"/hrv-service/hrv/daily/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}";
    protected override IEnumerable<JsonElement> Rows(JsonElement response) => response.Field("hrvSummaries").Rows();

    public override async Task MapAsync(JsonElement row, CancellationToken ct)
    {
        if (DateOnly.TryParse(row.Text(DateField), out var date))
            await Store.Put(date, "hrv", row.Number("lastNightAvg"), ct);
    }
}

public sealed class WeightSource(GarminFetcher garmin, ImportStore store) : WindowSource(garmin, store)
{
    public override string Name => "weight";
    public override string Label => "Weight";
    public override int MapperVersion => 1;
    protected override string DateField => "summaryDate";
    protected override string Path(DateOnly from, DateOnly to) => $"/weight-service/weight/range/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}";
    protected override IEnumerable<JsonElement> Rows(JsonElement response) => response.Field("dailyWeightSummaries").Rows();

    public override async Task MapAsync(JsonElement row, CancellationToken ct)
    {
        if (DateOnly.TryParse(row.Text(DateField), out var date))
            await Store.Put(date, "weight", WeightKg(row.Number("latestWeight", "weight")), ct);
    }

    // Live Personal API responses use grams despite Swagger describing kilograms.
    // Also accept kg in case Garmin corrects the representation in the future.
    public static double? WeightKg(double? value) => value > 1000 ? value / 1000 : value;
}
