using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class Capability
{
    public string Name { get; set; } = "";
    public string Status { get; set; } = "unknown";
    public DateTimeOffset CheckedAt { get; set; }
}

internal sealed class CapabilityConfiguration : IEntityTypeConfiguration<Capability>
{
    public void Configure(EntityTypeBuilder<Capability> b)
    {
        b.HasKey(x => x.Name);
    }
}
