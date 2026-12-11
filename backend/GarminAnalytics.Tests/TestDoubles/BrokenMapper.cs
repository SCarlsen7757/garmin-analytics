using System.Text.Json;
using GarminAnalytics;

namespace GarminAnalytics.Tests;

// A mapper that cannot read its records; the import carries on without them.
internal sealed class BrokenMapper : IPayloadMapper
{
    public string Name => "broken";
    public int MapperVersion => 1;
    public Task MapAsync(JsonElement row, CancellationToken ct) => throw new InvalidOperationException("Unreadable");
}
