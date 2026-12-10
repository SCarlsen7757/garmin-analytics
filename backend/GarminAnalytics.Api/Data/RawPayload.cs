using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class RawPayload
{
    public string Key { get; set; } = "";
    public string Json { get; set; } = "{}";
    public byte[]? File { get; set; }
    public DateTimeOffset RetrievedAt { get; set; }
}

internal sealed class RawPayloadConfiguration : IEntityTypeConfiguration<RawPayload>
{
    public void Configure(EntityTypeBuilder<RawPayload> b)
    {
        b.HasKey(x => x.Key);
        b.Property(x => x.Json).HasColumnType("jsonb");
    }
}
