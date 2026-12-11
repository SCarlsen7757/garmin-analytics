using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public static class RouteEndpoints
{
    public const int DefaultLimit = 10;
    public const int MaxLimit = 10;

    public static IEndpointRouteBuilder MapRouteEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/routes").WithTags("Routes");
        api.MapGet("", List).WithName("GetRoutes").ProducesProblem(StatusCodes.Status400BadRequest);
        return app;
    }

    // Running outlines for the decorative print, from the whole history and not a date range: newest first, skipping
    // any that look like an outline already chosen, then ordered from the roundest to the straightest. The print gives
    // its largest places to the first ones.
    private static async Task<List<RouteShape>> List(AppDb db, IOptions<RouteShapeOptions> routes, CancellationToken ct, int limit = DefaultLimit)
    {
        if (limit is < 1 or > MaxLimit)
            throw new RequestValidationException($"Limit must be between 1 and {MaxLimit}.");
        var rows = await RouteQueries.Shapes(db, routes.Value)
            .OrderByDescending(x => x.StartedAt).ThenByDescending(x => x.Id)
            .Take(RouteVariety.MaxCandidates).ToListAsync(ct);
        return RouteVariety.Pick(rows.Select(RouteQueries.Shape).OfType<RouteShape>(), shape => RouteVariety.Sign(shape.Id, shape.Segments), limit);
    }
}
