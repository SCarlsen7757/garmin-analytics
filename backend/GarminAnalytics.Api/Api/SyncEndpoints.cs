namespace GarminAnalytics;

public static class SyncEndpoints
{
    public static IEndpointRouteBuilder MapSyncEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/sync").WithTags("Sync");
        api.MapGet("", async (SyncCoordinator sync, CancellationToken ct) => await sync.Status(ct)).WithName("GetSyncStatus");
        api.MapPost("", async (SyncRequest request, SyncCoordinator sync, CancellationToken ct) => new SyncAccepted(await sync.Request(request.IfStale, ct))).WithName("RequestSync");
        return app;
    }
}
