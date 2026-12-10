namespace GarminAnalytics;

public static class AnalyticsEndpoints
{
    public static IEndpointRouteBuilder MapAnalyticsEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").WithTags("Analytics");
        api.MapGet("/metrics", () => Metrics.All).WithName("GetMetrics");
        api.MapGet("/config", (LocalCalendar calendar) => new AppConfig(calendar.IanaId)).WithName("GetConfig");
        api.MapGet("/overview", async (Analytics a, CancellationToken ct) => await a.Overview(ct)).WithName("GetOverview");
        api.MapGet("/series", async (string metrics, DateOnly from, DateOnly to, Analytics a, CancellationToken ct, QueryEnum<Bucket>? bucket = null, QueryEnum<Comparison>? comparison = null, int? rolling = null, QueryEnum<RollingKind>? rollingKind = null) =>
            await a.Series(metrics, from, to, bucket?.Value ?? Bucket.Week, comparison?.Value ?? Comparison.None, ct, rolling, rollingKind?.Value)).WithName("GetSeries").ProducesProblem(StatusCodes.Status400BadRequest);
        var insights = app.MapGroup("/api/insights").WithTags("Insights");
        insights.MapGet("/running", async (DateOnly from, DateOnly to, RunningInsights r, CancellationToken ct, QueryEnum<Comparison>? comparison = null) =>
            await r.Running(from, to, comparison?.Value ?? Comparison.None, ct)).WithName("GetRunningInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/streak", async (int weeks, RunningInsights r, CancellationToken ct) =>
            await r.Streak(weeks, ct)).WithName("GetRunningStreak").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/daily", async (QueryEnum<DailyPage> page, DateOnly from, DateOnly to, DailyInsights d, CancellationToken ct, QueryEnum<Comparison>? comparison = null) =>
            await d.Daily(page.Value, from, to, comparison?.Value ?? Comparison.None, ct)).WithName("GetDailyInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        insights.MapGet("/explorer", async (string metrics, DateOnly from, DateOnly to, DailyInsights d, CancellationToken ct) =>
            await d.Explorer(metrics, from, to, ct)).WithName("GetExplorerInsights").ProducesProblem(StatusCodes.Status400BadRequest);
        return app;
    }
}
