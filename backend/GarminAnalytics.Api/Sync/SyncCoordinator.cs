using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public sealed class SyncCoordinator(AppDb db, TimeProvider time, IOptions<GarminOptions> garmin)
{
    public async Task<SyncState> State(CancellationToken ct)
    {
        var state = await db.SyncStates.FindAsync([1], ct);
        if (state is not null)
            return state;
        await db.Database.ExecuteSqlRawAsync("INSERT INTO \"SyncStates\" (\"Id\", \"DiscoveryYear\", \"HistoryComplete\", \"ActivityOffset\", \"ActivitiesComplete\", \"Phase\") VALUES (1, EXTRACT(YEAR FROM NOW())::integer, false, 0, false, 'Waiting for first sync') ON CONFLICT DO NOTHING", ct);
        return (await db.SyncStates.FindAsync([1], ct))!;
    }
    public async Task<bool> Request(bool ifStale, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({AdvisoryLocks.SyncRequest})", ct);
        var state = await State(ct);
        if (ifStale && state.LastSuccess > time.GetUtcNow().AddHours(-1))
            return false;
        if (await db.Jobs.AnyAsync(x => x.CompletedAt == null, ct))
            return false;
        db.Jobs.Add(new() { RequestedAt = time.GetUtcNow(), NotBefore = time.GetUtcNow() });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }
    public async Task<SyncStatus> Status(CancellationToken ct)
    {
        var s = await State(ct);
        return new(garmin.Value.Configured, s.LastSuccess, s.Phase, s.Error,
            await db.Jobs.AnyAsync(x => x.CompletedAt == null, ct), s.HistoryComplete, s.HistoryCursor,
            await db.Capabilities.AsNoTracking().OrderBy(x => x.Name).Select(x => new CapabilityDto(x.Name, x.Status, x.CheckedAt)).ToListAsync(ct));
    }
}
