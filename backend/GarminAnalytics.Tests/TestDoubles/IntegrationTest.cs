using System.Text.Json;
using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace GarminAnalytics.Tests;

// Helpers shared by the integration tests, over the one database of the DatabaseCollection.
[Collection(DatabaseCollection.Name)]
public abstract class IntegrationTest(DatabaseFixture database)
{
    protected readonly DatabaseFixture fixture = database;
    protected static readonly IOptions<GarminOptions> Garmin = Options.Create(new GarminOptions { ApiKey = "fixture" });
    protected static LocalCalendar Calendar(TimeProvider? time = null, string zone = LocalCalendar.DefaultZone) => new(LocalCalendar.Resolve(zone), time ?? TimeProvider.System);
    protected static Import NewImport(AppDb db, IGarminClient client, ImportHistory? history = null) => new(db, client, history ?? new(ImportHistory.Earliest));
    // The import sources over one database context, as the worker's scope would build them.
    protected sealed class Import
    {
        public readonly ActivityListSource Running;
        public readonly DailySummarySource Health;
        public readonly SleepSource Sleep;
        public readonly HrvSource Hrv;
        public readonly WeightSource Weight;
        public readonly DetailImporter Details;
        public readonly PayloadReprocessor Reprocessor;
        public Import(AppDb db, IGarminClient client, ImportHistory history)
        {
            var store = new ImportStore(db, TimeProvider.System);
            var garmin = new GarminFetcher(db, client, TimeProvider.System, store);
            Running = new(ActivitySports.Running, garmin, store, db, Calendar(), history);
            Health = new(garmin, store, history);
            Sleep = new(garmin, store, history);
            Hrv = new(garmin, store, history);
            Weight = new(garmin, store, history);
            Details = new(db, garmin, store, Options.Create(new RouteShapeOptions()), NullLogger<DetailImporter>.Instance);
            Reprocessor = new(db, [Running, Health, Sleep, Hrv, Weight], store, NullLogger<PayloadReprocessor>.Instance);
        }
        public async Task Wellness(DateOnly from, DateOnly to, CancellationToken ct)
        {
            await Sleep.RefreshAsync(from, to, ct);
            await Hrv.RefreshAsync(from, to, ct);
            await Weight.RefreshAsync(from, to, ct);
        }
    }
    protected ServiceProvider Services(IGarminClient client, SystemTelemetry? telemetry = null, Action<IServiceCollection>? configure = null)
    {
        var services = new ServiceCollection().AddLogging().AddSingleton(TimeProvider.System).AddSingleton(Garmin).AddSingleton(Calendar())
            .AddSingleton(client).AddDbContext<AppDb>(o => o.UseNpgsql(fixture.Container.GetConnectionString()))
            .AddScoped<Analytics>().AddScoped<SyncCoordinator>().AddImportSources();
        if (telemetry is not null)
            services.AddSingleton(telemetry);
        configure?.Invoke(services);
        return services.BuildServiceProvider();
    }
    // Marks the history of every built-in source as imported, except the ones named.
    protected static void CompleteHistory(AppDb db, params string[] except)
    {
        foreach (var source in new[] { "activities:running", "daily-summary", "sleep", "hrv", "weight" }.Except(except))
            db.SourceCheckpoints.Add(new() { Source = source, Complete = true, LastSuccess = DateTimeOffset.UtcNow });
    }
    protected static SyncWorker Worker(ServiceProvider services, IOptions<GarminOptions>? garmin = null) =>
        new(services.GetRequiredService<IServiceScopeFactory>(), garmin ?? Garmin, Calendar(), TimeProvider.System, services.GetRequiredService<ILogger<SyncWorker>>(), new SystemTelemetry(TimeProvider.System));
}
