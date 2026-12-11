using System.Text.Json;

namespace GarminAnalytics;

// The activity list of one sport, paged newest first back to the history start. Each row is stored as activity/{id}.
// The checkpoint's Offset counts the rows stored, its Cursor is the oldest day stored, and once Garmin's list runs out
// the Cursor is ImportHistory.Earliest, so no later history start can reopen it.
public sealed class ActivityListSource(string sport, GarminFetcher garmin, ImportStore store, AppDb db, LocalCalendar calendar, ImportHistory history) : IImportSource, IPayloadMapper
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
        var rows = await Fetch(checkpoint.Offset, null, ct);
        // Rows come newest first, so the rows on or after the history start are a prefix of the page. Offset moves
        // only past the rows stored, so an earlier history start later resumes at the first row left out.
        var kept = rows.TakeWhile(row => LocalDate(row) is not { } date || date >= history.Start).ToList();
        await Store(kept, ct);
        checkpoint.Offset += kept.Count;
        if (rows.Count < PageSize && kept.Count == rows.Count)
            checkpoint.Cursor = ImportHistory.Earliest;
        else if (kept.Count < rows.Count)
            checkpoint.Cursor = history.Start;
        else if (kept.Select(LocalDate).Min() is { } oldest)
            checkpoint.Cursor = oldest;
        checkpoint.Complete = kept.Count < PageSize;
    }

    // A source that reached an earlier history start is reopened when the start moves earlier still.
    public Task<bool> HasWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) =>
        Task.FromResult(!checkpoint.Complete || checkpoint.Cursor is { } oldest && oldest > history.Start);

    // Garmin does not say how many activities it has, so progress is how far back in time the list is read.
    public Task<double?> ProgressAsync(SourceCheckpoint checkpoint, bool hasWork, DateOnly today, CancellationToken ct) =>
        Task.FromResult<double?>(!hasWork ? 1 : history.Covered(checkpoint.Cursor, today));

    public string Describe(SourceCheckpoint checkpoint) =>
        checkpoint.Cursor is { } oldest && checkpoint.Offset > 0 ? $"{checkpoint.Offset:N0} activities, back to {oldest:yyyy-MM-dd}" : $"{checkpoint.Offset:N0} activities paged";

    // Imports one page of up to 50 activities and returns how many rows Garmin sent.
    public async Task<int> Page(int offset, DateOnly? from, CancellationToken ct)
    {
        var rows = await Fetch(offset, from, ct);
        await Store(rows, ct);
        return rows.Count;
    }

    private async Task<List<JsonElement>> Fetch(int offset, DateOnly? from, CancellationToken ct)
    {
        var path = $"/activitylist-service/activities/search/activities?activityType={sport}&start={offset}&limit={PageSize}" + (from is { } d ? $"&startDate={d:yyyy-MM-dd}" : "");
        return (await garmin.Fetch(sport, path, ct))?.Rows().ToList() ?? [];
    }

    private Task Store(IEnumerable<JsonElement> rows, CancellationToken ct) =>
        store.Rows(this, rows, row => Id(row) is { } id && row.Timestamp("startTimeGMT") is not null ? PayloadKeys.Activity(id) : null, ct);

    // The activity's own local date, or its start converted to the configured zone when Garmin sends no local time.
    private DateOnly? LocalDate(JsonElement row)
    {
        var localText = row.Text("startTimeLocal");
        if (localText is { Length: >= 10 } && DateOnly.TryParse(localText[..10], out var local))
            return local;
        return row.Timestamp("startTimeGMT") is { } started ? calendar.ToLocalDate(started) : null;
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
        activity.Date = LocalDate(row) ?? calendar.ToLocalDate(started);
        activity.DistanceKm = (row.Number("distance") ?? 0) / 1000;
        activity.DurationSeconds = row.Number("duration") ?? 0;
        activity.ElevationM = row.Number("elevationGain");
        activity.AverageHr = row.Number("averageHR");
        activity.Calories = row.Number("calories");
    }

    private static long? Id(JsonElement row) => (long)(row.Number("activityId") ?? 0) is var id and not 0 ? id : null;
}
