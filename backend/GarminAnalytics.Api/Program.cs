using GarminAnalytics;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddOpenApi();
builder.Services.ConfigureHttpJsonOptions(o => { o.SerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles; o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.Strict; });
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<SystemTelemetry>();
builder.Services.AddDbContext<AppDb>(o => o.UseNpgsql(builder.Configuration["DATABASE_URL"] ?? "Host=localhost;Database=garmin;Username=garmin;Password=local-development-change-me"));
builder.Services.AddHttpClient("Garmin", c => { c.BaseAddress = new Uri("https://personal.connectapi.garmin.com"); c.Timeout = TimeSpan.FromSeconds(90); }).RemoveAllLoggers();
builder.Services.AddSingleton<IGarminClient>(sp => new GarminClient(sp.GetRequiredService<IHttpClientFactory>().CreateClient("Garmin"), sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<TimeProvider>(), sp.GetRequiredService<SystemTelemetry>()));
builder.Services.AddScoped<Importer>();
builder.Services.AddScoped<Analytics>();
builder.Services.AddScoped<SyncCoordinator>();
if (!builder.Configuration.GetValue<bool>("DisableWorker")) builder.Services.AddHostedService<SyncWorker>();
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore.Database.Command", LogLevel.Warning);
var app = builder.Build();
_ = app.Services.GetRequiredService<SystemTelemetry>();
_ = Analytics.Zone; // Fail at startup on an unknown TZ rather than on the first request.
app.Use(async (context, next) =>
{
    context.Response.Headers.CacheControl = "no-store";
    try
    {
        await next();
    }
    catch (ArgumentException e)
    {
        await Results.Problem(e.Message, statusCode: 400).ExecuteAsync(context);
    }
});
app.MapOpenApi();
app.MapGet("/health", async (AppDb db, CancellationToken ct) => await db.Database.CanConnectAsync(ct) ? Results.Ok(new { status = "healthy" }) : Results.StatusCode(503));
app.MapGet("/api/system", SystemEndpoint.Read).WithName("GetSystemStatus");
app.MapGet("/api/metrics", () => Metrics.All).WithName("GetMetrics");
app.MapGet("/api/config", () => new AppConfig(Analytics.ZoneId)).WithName("GetConfig");
app.MapGet("/api/overview", async (Analytics a, CancellationToken ct) => await a.Overview(ct)).WithName("GetOverview");
app.MapGet("/api/series", async (string metrics, DateOnly from, DateOnly to, Analytics a, CancellationToken ct, string bucket = "week", string comparison = "none") => await a.Series(metrics, from, to, bucket, comparison, ct)).WithName("GetSeries");
app.MapGet("/api/activities", async (AppDb db, CancellationToken ct, DateOnly? from = null, DateOnly? to = null, int offset = 0, int limit = 25) =>
{
    if (offset < 0 || limit is < 1 or > 100 || from > to)
        throw new ArgumentException("Invalid pagination or date range.");
    var q = db.Runs.AsNoTracking().Where(x => (from == null || x.Date >= from) && (to == null || x.Date <= to));
    return new ActivityPage((await q.OrderByDescending(x => x.StartedAt).ThenByDescending(x => x.Id).Skip(offset).Take(limit).ToListAsync(ct)).Select(Metrics.Dto).ToList(), await q.CountAsync(ct), offset, limit);
}).WithName("GetActivities");
app.MapGet("/api/activities/{id:long}", async Task<Results<Ok<RunDetail>, NotFound>> (long id, AppDb db, CancellationToken ct) =>
{
    var run = await db.Runs.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
    if (run is null)
        return TypedResults.NotFound();
    var laps = await db.Laps.AsNoTracking().Where(x => x.RunId == id).OrderBy(x => x.Index).ToListAsync(ct);
    var samples = await db.Samples.AsNoTracking().Where(x => x.RunId == id).OrderBy(x => x.Index).ToListAsync(ct);
    // Keep all samples in storage, limit browser rendering to ~2,000 points.
    var step = Math.Max(1, (int)Math.Ceiling(samples.Count / 2000d));
    return TypedResults.Ok(new RunDetail(Metrics.Dto(run), laps, samples.Where((_, i) => i % step == 0 || i == samples.Count - 1).ToList()));
}).WithName("GetActivity");
app.MapGet("/api/sync", async (SyncCoordinator sync, CancellationToken ct) => await sync.Status(ct)).WithName("GetSyncStatus");
app.MapPost("/api/sync", async (SyncRequest request, SyncCoordinator sync, CancellationToken ct) => new SyncAccepted(await sync.Request(request.IfStale, ct))).WithName("RequestSync");
if (!builder.Configuration.GetValue<bool>("SkipMigrations"))
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<AppDb>().Database.MigrateAsync();
}
app.Run();
public partial class Program;
