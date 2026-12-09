using System.Text.Json.Serialization;
using GarminAnalytics;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddOpenApi();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
    o.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
});
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<SystemTelemetry>();
builder.Services.AddDbContext<AppDb>(o => o.UseNpgsql(builder.Configuration["DATABASE_URL"] ?? "Host=localhost;Database=garmin;Username=garmin;Password=local-development-change-me"));
builder.Services.AddHttpClient("Garmin", c =>
{
    c.BaseAddress = new Uri("https://personal.connectapi.garmin.com");
    c.Timeout = TimeSpan.FromSeconds(90);
}).RemoveAllLoggers();
builder.Services.AddSingleton<IGarminClient>(sp => new GarminClient(sp.GetRequiredService<IHttpClientFactory>().CreateClient("Garmin"), sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<TimeProvider>(), sp.GetRequiredService<SystemTelemetry>()));
builder.Services.AddScoped<Importer>();
builder.Services.AddScoped<Analytics>();
builder.Services.AddScoped<SyncCoordinator>();
if (!builder.Configuration.GetValue<bool>("DisableWorker"))
    builder.Services.AddHostedService<SyncWorker>();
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
app.MapSystemEndpoints();
app.MapAnalyticsEndpoints();
app.MapActivityEndpoints();
app.MapSyncEndpoints();
if (!builder.Configuration.GetValue<bool>("SkipMigrations"))
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<AppDb>().Database.MigrateAsync();
}
app.Run();

public partial class Program;
