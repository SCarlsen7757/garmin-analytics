using System.Text.Json;

namespace GarminAnalytics;

// A daily source backfilled in 31-day windows from a week ago back to the history start. The cursor is the inclusive upper bound
// of the next window; the recent week is covered by the refresh. Each day is stored as {Name}/{date}.
public abstract class WindowSource(GarminFetcher garmin, ImportStore store, ImportHistory history) : IImportSource, IPayloadMapper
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
        if (from < history.Start)
            from = history.Start;
        if (upper >= history.Start)
            await RefreshAsync(from, upper, ct);
        checkpoint.Cursor = from.AddDays(-1);
        checkpoint.Complete = checkpoint.Cursor < history.Start;
    }

    // The cursor, not the stored flag, says whether work is left, so moving the history start earlier reopens the source.
    public Task<bool> HasWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) =>
        Task.FromResult(checkpoint.Cursor is { } cursor ? cursor >= history.Start : !checkpoint.Complete);

    // The days after the cursor are imported.
    public Task<double?> ProgressAsync(SourceCheckpoint checkpoint, bool hasWork, DateOnly today, CancellationToken ct) =>
        Task.FromResult<double?>(!hasWork ? 1 : history.Covered(checkpoint.Cursor?.AddDays(1), today));

    public string Describe(SourceCheckpoint checkpoint) =>
        checkpoint.Cursor is { } done && done < history.Start ? $"Imported back to {history.Start:yyyy-MM-dd}"
        : checkpoint.Cursor is { } cursor ? $"Checkpoint: {cursor:yyyy-MM-dd}" : "Starting from a week ago";
}

public sealed class SleepSource(GarminFetcher garmin, ImportStore store, ImportHistory history) : WindowSource(garmin, store, history)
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
        foreach (var (metric, field) in new[] { (MetricIds.Sleep, "sleepTimeSeconds"), (MetricIds.Deep, "deepSleepSeconds"), (MetricIds.Light, "lightSleepSeconds"), (MetricIds.Rem, "remSleepSeconds"), (MetricIds.Awake, "awakeSleepSeconds") })
            await Store.Put(date, metric, row.Number(field) / 3600, ct);
        await Store.Put(date, MetricIds.SleepScore, row.Number("sleepScores", "overall", "value"), ct);
        await Store.SleepWindow(date, row.Timestamp("sleepStartTimestampGMT"), row.Timestamp("sleepEndTimestampGMT"), ct);
    }
}

public sealed class HrvSource(GarminFetcher garmin, ImportStore store, ImportHistory history) : WindowSource(garmin, store, history)
{
    public override string Name => "hrv";
    public override string Label => "HRV";
    // Version 2 adds Garmin's 7-day average, balanced range and status.
    public override int MapperVersion => 2;
    protected override string DateField => "calendarDate";
    protected override string Path(DateOnly from, DateOnly to) => $"/hrv-service/hrv/daily/{from:yyyy-MM-dd}/{to:yyyy-MM-dd}";
    protected override IEnumerable<JsonElement> Rows(JsonElement response) => response.Field("hrvSummaries").Rows();

    public override async Task MapAsync(JsonElement row, CancellationToken ct)
    {
        if (!DateOnly.TryParse(row.Text(DateField), out var date))
            return;
        await Store.Put(date, MetricIds.Hrv, row.Number("lastNightAvg"), ct);
        await Store.HrvStatus(new HrvStatus
        {
            Date = date,
            WeeklyAvgMs = row.Number("weeklyAvg"),
            BalancedLowMs = row.Number("baseline", "balancedLow"),
            BalancedHighMs = row.Number("baseline", "balancedUpper"),
            Status = HrvStatus.ParseStatus(row.Text("status")),
        }, ct);
    }
}

public sealed class WeightSource(GarminFetcher garmin, ImportStore store, ImportHistory history) : WindowSource(garmin, store, history)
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
            await Store.Put(date, MetricIds.Weight, WeightKg(row.Number("latestWeight", "weight")), ct);
    }

    // Live Personal API responses use grams despite Swagger describing kilograms.
    // Also accept kg in case Garmin corrects the representation in the future.
    public static double? WeightKg(double? value) => value > 1000 ? value / 1000 : value;
}
