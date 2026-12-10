using Microsoft.EntityFrameworkCore;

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
}

public static class ImportHistory
{
    // History is imported back to this date.
    public static readonly DateOnly Start = new(2000, 1, 1);
}

public static class ImportSourceRegistration
{
    public static IServiceCollection AddImportSources(this IServiceCollection services)
    {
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

public sealed record SourceProgress(IImportSource Source, SourceCheckpoint Checkpoint, bool HasWork);

// Reads each registered source's checkpoint and whether it still has work.
public sealed class ImportProgress(AppDb db, IEnumerable<IImportSource> sources)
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
            result.Add(new(source, checkpoint, await source.HasWorkAsync(checkpoint, ct)));
        }
        return result;
    }
}
