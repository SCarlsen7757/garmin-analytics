using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

// Stored route outlines, for the route print and a run's own page.
public static class RouteQueries
{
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
