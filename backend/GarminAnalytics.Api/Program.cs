using System.Text.Json;
using System.Text.Json.Serialization;
using GarminAnalytics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddOpenApi(o => o.AddQueryEnumSchemas());
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    // Enums travel as the same kebab-case names they are stored under.
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower));
});
// Report unparsable parameters (an unknown bucket, a malformed date) as problem details in every environment,
// not only in Development, where minimal APIs throw by default.
builder.Services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddOptions<AppOptions>()
    .Configure<IConfiguration>((o, c) =>
    {
        o.TimeZone = c["TZ"];
        o.DisableWorker = c.GetValue<bool>("DisableWorker");
    })
    .ValidateOnStart();
builder.Services.AddSingleton<IValidateOptions<AppOptions>, AppOptionsValidator>();
builder.Services.AddOptions<GarminOptions>()
    .Bind(builder.Configuration.GetSection(GarminOptions.Section))
    .Configure<IConfiguration>((o, c) =>
    {
        o.ApiKey = c[GarminOptions.ApiKeyVariable] ?? o.ApiKey;
        o.HistoryStart = c[GarminOptions.HistoryStartVariable] ?? o.HistoryStart;
    })
    .ValidateOnStart();
builder.Services.AddSingleton<IValidateOptions<GarminOptions>, GarminOptionsValidator>();
builder.Services.AddOptions<RouteShapeOptions>()
    .Configure<IConfiguration>((o, c) => o.Trim = c[RouteShapeOptions.TrimVariable])
    .ValidateOnStart();
builder.Services.AddSingleton<IValidateOptions<RouteShapeOptions>, RouteShapeOptionsValidator>();
builder.Services.AddSingleton<LocalCalendar>();
builder.Services.AddSingleton<SystemTelemetry>();
// DATABASE_URL in deployments; ConnectionStrings:Default from appsettings.Development.json for local runs.
var database = builder.Configuration["DATABASE_URL"] ?? builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("Set DATABASE_URL to the PostgreSQL connection string.");
builder.Services.AddDbContext<AppDb>(o => o.UseNpgsql(database));
builder.Services.AddHttpClient("Garmin", (sp, c) =>
{
    var garmin = sp.GetRequiredService<IOptions<GarminOptions>>().Value;
    c.BaseAddress = garmin.BaseUrl;
    c.Timeout = garmin.Timeout;
})
    // The singleton client keeps its handler, so recycle connections to follow DNS changes.
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(15) })
    .RemoveAllLoggers();
// Singleton: the client holds the bearer token and spaces requests across the whole process.
builder.Services.AddSingleton<IGarminClient>(sp => ActivatorUtilities.CreateInstance<GarminClient>(sp, sp.GetRequiredService<IHttpClientFactory>().CreateClient("Garmin")));
builder.Services.AddImportSources();
builder.Services.AddScoped<Analytics>();
builder.Services.AddScoped<RunningInsights>();
builder.Services.AddScoped<DailyInsights>();
builder.Services.AddScoped<SyncCoordinator>();
if (!builder.Configuration.GetValue<bool>("DisableWorker"))
    builder.Services.AddHostedService<SyncWorker>();
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore.Database.Command", LogLevel.Warning);

var app = builder.Build();
_ = app.Services.GetRequiredService<SystemTelemetry>();
_ = app.Services.GetRequiredService<LocalCalendar>(); // Fail at startup on an unknown TZ, before migrations.
app.UseExceptionHandler();
app.Use((context, next) =>
{
    // Responses contain private health data and must not be cached.
    context.Response.Headers.CacheControl = "no-store";
    return next(context);
});
app.MapOpenApi();
app.MapSystemEndpoints();
app.MapAnalyticsEndpoints();
app.MapActivityEndpoints();
app.MapRouteEndpoints();
app.MapSyncEndpoints();
if (!builder.Configuration.GetValue<bool>("SkipMigrations"))
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<AppDb>().Database.MigrateAsync();
}
app.Run();

public partial class Program;
