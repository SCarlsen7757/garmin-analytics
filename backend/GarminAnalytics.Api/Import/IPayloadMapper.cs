using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

// Turns one stored Garmin record into application data. Import and reprocessing share the mapping, so a fix is
// applied to all history from stored payloads, without calling Garmin, by raising MapperVersion.
public interface IPayloadMapper
{
    // The RawPayload.Source of the records this maps.
    string Name { get; }
    int MapperVersion { get; }
    Task MapAsync(JsonElement row, CancellationToken ct);
}

// Maps stored payloads again after their mapper's version was raised, one batch per call, newest records first.
public sealed class PayloadReprocessor(AppDb db, IEnumerable<IPayloadMapper> mappers, ImportStore store, ILogger<PayloadReprocessor>? logger = null)
{
    public const int BatchSize = 500;

    // Returns whether a batch was mapped, so the caller can come back for the next one.
    public async Task<bool> RunAsync(CancellationToken ct)
    {
        foreach (var mapper in mappers)
        {
            var batch = await db.Payloads.Where(x => x.Source == mapper.Name && x.MapperVersion < mapper.MapperVersion)
                .OrderByDescending(x => x.Key).Take(BatchSize).ToListAsync(ct);
            if (batch.Count == 0)
                continue;
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            foreach (var payload in batch)
            {
                try
                {
                    using var json = JsonDocument.Parse(payload.Json);
                    await mapper.MapAsync(json.RootElement, ct);
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    // One record the mapper cannot read keeps what it had, so it never blocks the rest of the import.
                    logger?.LogWarning("Could not map stored payload {Key} from {Source}: {ExceptionType}.", payload.Key, mapper.Name, e.GetType().Name);
                }
                payload.MapperVersion = mapper.MapperVersion;
            }
            await store.Save(ct);
            await tx.CommitAsync(ct);
            return true;
        }
        return false;
    }
}
