using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

// Calls the Garmin API and records whether each capability is available to this account.
public sealed class GarminFetcher(AppDb db, IGarminClient client, TimeProvider time, ImportStore store)
{
    // 403 and 404 mean the account or key does not have the capability: the result is null, not an error.
    public async Task<JsonElement?> Fetch(string capability, string path, CancellationToken ct)
    {
        var status = await db.Capabilities.FindAsync([capability], ct) ?? new Capability { Name = capability };
        if (db.Entry(status).State == EntityState.Detached)
            db.Add(status);
        try
        {
            var data = await client.Json(path, ct);
            // Backfill asks for years before the account had a device, which Garmin answers with nothing, so an empty
            // answer never undoes a capability that has already returned data.
            if (data is not null)
                status.Status = CapabilityStatus.Available;
            else if (status.Status != CapabilityStatus.Available)
                status.Status = CapabilityStatus.AvailableNoData;
            status.CheckedAt = time.GetUtcNow();
            await store.Save(ct);
            return data;
        }
        catch (GarminException e) when (e.Status is 403 or 404)
        {
            status.Status = CapabilityStatus.Unavailable;
            status.CheckedAt = time.GetUtcNow();
            await store.Save(ct);
            return null;
        }
    }

    public Task<byte[]?> Download(long activityId, CancellationToken ct) => client.Download(activityId, ct);
}
