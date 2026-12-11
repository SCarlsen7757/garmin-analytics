using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// One kind of Garmin data the worker imports. The worker refreshes every source for recent days and steps
// through history one bounded step at a time, choosing the next source by Priority. A new source needs only
// a class and a registration in AddImportSources; the worker does not change.
public interface IImportSource
{
    // Key of the source's SourceCheckpoint row.
    string Name { get; }
    // Shown on the System page.
    string Label { get; }
    // Lower values backfill first.
    int Priority { get; }
    Task RefreshAsync(DateOnly from, DateOnly to, CancellationToken ct);
    // Imports one bounded step of history and advances the checkpoint, only after the Garmin calls succeed,
    // so a failed step is retried rather than skipped.
    Task BackfillStepAsync(SourceCheckpoint checkpoint, DateOnly today, CancellationToken ct);
    string Describe(SourceCheckpoint checkpoint);
    Task<bool> HasWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) => Task.FromResult(!checkpoint.Complete);
    // The share of this source's history imported so far, from 0 to 1, or null when it cannot be told.
    // It changes only when a step imports something, never with the clock alone, so polling clients can compare it.
    Task<double?> ProgressAsync(SourceCheckpoint checkpoint, bool hasWork, DateOnly today, CancellationToken ct) => Task.FromResult<double?>(hasWork ? null : 1);
    // A short remark shown beside the source on the System page, or null.
    Task<string?> NoteAsync(CancellationToken ct) => Task.FromResult<string?>(null);
    // Work the worker runs after another source's backfill step, such as the newest activity file while older history
    // backfills. The worker shows this source's phase first and records a failure on its checkpoint.
    Task<bool> HasInterleavedWorkAsync(SourceCheckpoint checkpoint, CancellationToken ct) => Task.FromResult(false);
    Task InterleaveAsync(CancellationToken ct) => Task.CompletedTask;
}

// How far back history is imported: GARMIN_HISTORY_START, or the earliest day the import reaches.
public sealed record ImportHistory(DateOnly Start)
{
    public static readonly DateOnly Earliest = new(2000, 1, 1);

    // The share of the days from Start to today that are imported, given the oldest day imported so far.
    public double Covered(DateOnly? importedFrom, DateOnly today)
    {
        if (importedFrom is not { } from)
            return 0;
        var total = today.DayNumber - Start.DayNumber;
        if (total <= 0 || from <= Start)
            return 1;
        return Math.Clamp((double)(today.DayNumber - from.DayNumber) / total, 0, 1);
    }
}

public static class ImportSourceRegistration
{
    public static IServiceCollection AddImportSources(this IServiceCollection services)
    {
        services.TryAddSingleton(sp => new ImportHistory(sp.GetRequiredService<IOptions<GarminOptions>>().Value.HistoryStartDate));
        services.AddScoped<ImportStore>();
        services.AddScoped<GarminFetcher>();
        services.AddScoped<DetailImporter>();
        services.AddScoped<PayloadReprocessor>();
        // Sleep is mapped again first after an upgrade, so bedtime and wake time return soonest.
        Mapped<SleepSource>(services);
        foreach (var sport in ActivitySports.Imported)
        {
            services.AddKeyedScoped(sport, (sp, _) => ActivatorUtilities.CreateInstance<ActivityListSource>(sp, sport));
            services.AddScoped<IImportSource>(sp => sp.GetRequiredKeyedService<ActivityListSource>(sport));
            services.AddScoped<IPayloadMapper>(sp => sp.GetRequiredKeyedService<ActivityListSource>(sport));
        }
        Mapped<DailySummarySource>(services);
        Mapped<HrvSource>(services);
        Mapped<WeightSource>(services);
        services.AddScoped<ActivityFileSource>();
        services.AddScoped<IImportSource>(sp => sp.GetRequiredService<ActivityFileSource>());
        services.AddScoped<ImportProgress>();
        return services;
    }

    // A source that stores its records and maps them, so they can be mapped again later.
    private static void Mapped<T>(IServiceCollection services) where T : class, IImportSource, IPayloadMapper
    {
        services.AddScoped<T>();
        services.AddScoped<IImportSource>(sp => sp.GetRequiredService<T>());
        services.AddScoped<IPayloadMapper>(sp => sp.GetRequiredService<T>());
    }
}

public sealed record SourceProgress(IImportSource Source, SourceCheckpoint Checkpoint, bool HasWork, double? Progress);

// Reads each registered source's checkpoint, whether it still has work, and how much of its history is imported.
public sealed class ImportProgress(AppDb db, IEnumerable<IImportSource> sources, LocalCalendar calendar)
{
    public IReadOnlyList<IImportSource> Sources { get; } = sources.OrderBy(x => x.Priority).ToList();

    // A source that has not started gets a new checkpoint; with track, it is added to the context for the worker to save.
    public async Task<List<SourceProgress>> Read(bool track, CancellationToken ct)
    {
        var names = Sources.Select(x => x.Name).ToList();
        var query = db.SourceCheckpoints.Where(x => names.Contains(x.Source));
        var stored = await (track ? query : query.AsNoTracking()).ToDictionaryAsync(x => x.Source, ct);
        var result = new List<SourceProgress>();
        foreach (var source in Sources)
        {
            if (!stored.TryGetValue(source.Name, out var checkpoint))
            {
                checkpoint = new SourceCheckpoint { Source = source.Name };
                if (track)
                    db.SourceCheckpoints.Add(checkpoint);
            }
            var hasWork = await source.HasWorkAsync(checkpoint, ct);
            result.Add(new(source, checkpoint, hasWork, await source.ProgressAsync(checkpoint, hasWork, calendar.Today, ct)));
        }
        return result;
    }

    // The whole import's progress: the mean of the sources that can tell theirs, so each kind of data counts equally.
    public static double? Overall(IReadOnlyList<SourceProgress> sources) =>
        sources.Where(x => x.Progress is not null).Select(x => x.Progress!.Value).ToList() is { Count: > 0 } known ? known.Average() : null;
}
