using System.Text.Json;

namespace GarminAnalytics;

// The activity list of one sport, paged newest first. Each row is stored as activity/{id}.
public sealed class ActivityListSource(string sport, GarminFetcher garmin, ImportStore store, AppDb db, LocalCalendar calendar) : IImportSource, IPayloadMapper
{
    public const int PageSize = 50;
    public string Name => $"activities:{sport}";
    public string Label => $"{char.ToUpperInvariant(sport[0])}{sport[1..]} activities";
    public int Priority => 10;
    public int MapperVersion => 1;

    public async Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        for (var offset = 0; ; offset += PageSize)
            if (await Page(offset, from, ct) < PageSize)
                break;
    }

    public async Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct)
    {
        var count = await Page(checkpoint.Offset, null, ct);
        checkpoint.Offset += count;
        checkpoint.Complete = count < PageSize;
    }

    public string Describe(SourceCheckpoint checkpoint) => $"{checkpoint.Offset:N0} activities paged";

    // Imports one page of up to 50 activities and returns how many rows Garmin sent.
    public async Task<int> Page(int offset, DateOnly? from, CancellationToken ct)
    {
        var path = $"/activitylist-service/activities/search/activities?activityType={sport}&start={offset}&limit={PageSize}" + (from is { } d ? $"&startDate={d:yyyy-MM-dd}" : "");
        var rows = (await garmin.Fetch(sport, path, ct))?.Rows().ToList() ?? [];
        await store.Rows(this, rows, row => Id(row) is { } id && row.Timestamp("startTimeGMT") is not null ? $"activity/{id}" : null, ct);
        return rows.Count;
    }

    // Sport comes from the list the row was read from: Garmin rows carry only the subtype.
    public async Task MapAsync(JsonElement row, CancellationToken ct)
    {
        if (Id(row) is not { } id || row.Timestamp("startTimeGMT") is not { } started)
            return;
        var activity = await db.Activities.FindAsync([id], ct);
        if (activity is null)
        {
            activity = new Activity { Id = id };
            db.Add(activity);
        }
        activity.Sport = sport;
        activity.TypeKey = row.Text("activityType", "typeKey");
        activity.Name = row.Text("activityName") ?? "Activity";
        activity.StartedAt = started;
        var localText = row.Text("startTimeLocal");
        activity.Date = localText is { Length: >= 10 } && DateOnly.TryParse(localText[..10], out var local) ? local : calendar.ToLocalDate(started);
        activity.DistanceKm = (row.Number("distance") ?? 0) / 1000;
        activity.DurationSeconds = row.Number("duration") ?? 0;
        activity.ElevationM = row.Number("elevationGain");
        activity.AverageHr = row.Number("averageHR");
        activity.Calories = row.Number("calories");
    }

    private static long? Id(JsonElement row) => (long)(row.Number("activityId") ?? 0) is var id and not 0 ? id : null;
}
