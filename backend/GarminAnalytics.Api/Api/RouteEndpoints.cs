using System.Text.Json;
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
        var rows = await Shapes(db, routes.Value)
            .OrderByDescending(x => x.StartedAt).ThenByDescending(x => x.Id)
            .Take(RouteVariety.MaxCandidates).ToListAsync(ct);
        return RouteVariety.Pick(rows.Select(Shape).OfType<RouteShape>(), shape => RouteVariety.Sign(shape.Id, shape.Segments), limit);
    }

    // Built with member initializers, so queries can still filter and order on it after the projection.
    public sealed class Row
    {
        public long Id { get; init; }
        public DateOnly Date { get; init; }
        public DateTimeOffset StartedAt { get; init; }
        public double DistanceKm { get; init; }
        public string Segments { get; init; } = "";
    }

    // Running activities whose outline was made by the current RouteShapes and trim distance. A shape made with an
    // older or smaller trim is never sent while it waits to be computed again.
    public static IQueryable<Row> Shapes(AppDb db, RouteShapeOptions options)
    {
        var trim = options.TrimMeters;
        return db.Activities.AsNoTracking()
            .Where(a => a.Sport == ActivitySports.Running)
            .Join(db.ActivityRoutes.AsNoTracking().Where(r => r.Segments != null && r.ShapeVersion == RouteShapes.Version && r.TrimMeters == trim),
                a => a.Id, r => r.ActivityId, (a, r) => new Row { Id = a.Id, Date = a.Date, StartedAt = a.StartedAt, DistanceKm = a.DistanceKm, Segments = r.Segments! });
    }

    public static RouteShape? Shape(Row? row) =>
        row is null || JsonSerializer.Deserialize<List<List<double[]>>>(row.Segments) is not { Count: > 0 } segments
            ? null
            : new RouteShape(row.Id, row.Date, row.DistanceKm, segments);
}
