using Microsoft.AspNetCore.Mvc;

namespace GarminAnalytics;

// The from and to query parameters of the endpoints that read a period, both dates included.
public readonly record struct DateRange([FromQuery(Name = "from")] DateOnly From, [FromQuery(Name = "to")] DateOnly To);

public static class AnalyticsEndpoints
{
    public static IEndpointRouteBuilder MapAnalyticsEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").WithTags("Analytics");
        api.MapGet("/metrics", () => Metrics.All).WithName("GetMetrics");
        api.MapGet("/config", (LocalCalendar calendar) => new AppConfig(calendar.IanaId)).WithName("GetConfig");
        api.MapGet("/overview", (Analytics a, CancellationToken ct) => a.Overview(ct)).WithName("GetOverview");
        api.MapGet("/series", (string metrics, [AsParameters] DateRange range, Analytics a, CancellationToken ct, QueryEnum<Bucket>? bucket = null, int? rolling = null, QueryEnum<RollingKind>? rollingKind = null) =>
            a.Series(Analytics.ParseMetrics(metrics), range.From, range.To, bucket?.Value ?? Bucket.Week, ct, rolling, rollingKind?.Value)).WithName("GetSeries").ProducesProblem(StatusCodes.Status400BadRequest);
        var insights = app.MapGroup("/api/insights").WithTags("Insights");
        insights.MapGet("/running", ([AsParameters] DateRange range, RunningInsights r, CancellationToken ct) =>
            r.Running(range.From, range.To, ct)).WithName("GetRunningInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/streak", (int weeks, RunningInsights r, CancellationToken ct) =>
            r.Streak(weeks, ct)).WithName("GetRunningStreak").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/sleep", ([AsParameters] DateRange range, SleepInsights s, CancellationToken ct) =>
            s.Sleep(range.From, range.To, ct)).WithName("GetSleepInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/health", ([AsParameters] DateRange range, HealthInsights h, CancellationToken ct) =>
            h.Health(range.From, range.To, ct)).WithName("GetHealthInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/explorer", (string metrics, [AsParameters] DateRange range, ExplorerInsights e, CancellationToken ct) =>
            e.Explorer(metrics, range.From, range.To, ct)).WithName("GetExplorerInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        return app;
    }
}
