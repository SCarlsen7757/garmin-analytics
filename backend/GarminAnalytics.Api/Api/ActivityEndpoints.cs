using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public static class ActivityEndpoints
{
    // Activity detail keeps every sample in storage but sends the browser about this many points.
    private const int MaxSamples = 2000;

    public static IEndpointRouteBuilder MapActivityEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/activities").WithTags("Activities");
        api.MapGet("", List).WithName("GetActivities").ProducesProblem(StatusCodes.Status400BadRequest);
        api.MapGet("/{id:long}", Get).WithName("GetActivity");
        return app;
    }

    private static async Task<ActivityPage> List(AppDb db, CancellationToken ct, DateOnly? from = null, DateOnly? to = null, string? sport = null, int offset = 0, int limit = 25)
    {
        if (offset < 0 || limit is < 1 or > 100 || from > to)
            throw new RequestValidationException("Invalid pagination or date range.");
        var q = db.Activities.AsNoTracking().Where(x => (sport == null || x.Sport == sport) && (from == null || x.Date >= from) && (to == null || x.Date <= to));
        var page = await q.OrderByDescending(x => x.StartedAt).ThenByDescending(x => x.Id).Skip(offset).Take(limit).ToListAsync(ct);
        return new ActivityPage(page.Select(Metrics.Summary).ToList(), await q.CountAsync(ct), offset, limit);
    }

    private static async Task<Results<Ok<ActivityDetail>, NotFound>> Get(long id, AppDb db, IOptions<RouteShapeOptions> routes, CancellationToken ct)
    {
        var run = await db.Activities.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (run is null)
            return TypedResults.NotFound();
        var laps = await db.ActivityLaps.AsNoTracking().Where(x => x.ActivityId == id).OrderBy(x => x.Index)
            .Select(x => new LapDto(x.Index, x.DistanceKm, x.DurationSeconds, x.AverageHr, x.AverageCadence, x.AscentM, x.DescentM)).ToListAsync(ct);
        var samples = await db.ActivitySamples.AsNoTracking().Where(x => x.ActivityId == id).OrderBy(x => x.Index)
            .Select(x => new SampleDto(x.Timestamp, x.DistanceKm, x.HeartRate, x.Pace, x.ElevationM, x.Cadence)).ToListAsync(ct);
        var step = Math.Max(1, (int)Math.Ceiling(samples.Count / (double)MaxSamples));
        var route = await RouteEndpoints.Shapes(db, routes.Value).Where(x => x.Id == id).FirstOrDefaultAsync(ct);
        return TypedResults.Ok(new ActivityDetail(Metrics.Summary(run), laps, samples.Where((_, i) => i % step == 0 || i == samples.Count - 1).ToList(), RouteEndpoints.Shape(route)));
    }
}
