using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// Whether a Garmin endpoint answers for this account. Available has returned data at least once; AvailableNoData
// has answered, but only with nothing to import.
public enum CapabilityStatus
{
    Unknown,
    Available,
    AvailableNoData,
    Unavailable,
}

public sealed class Capability
{
    public string Name { get; set; } = "";
    public CapabilityStatus Status { get; set; } = CapabilityStatus.Unknown;
    public DateTimeOffset CheckedAt { get; set; }
}

internal sealed class CapabilityConfiguration : IEntityTypeConfiguration<Capability>
{
    public void Configure(EntityTypeBuilder<Capability> b)
    {
        b.HasKey(x => x.Name);
        b.ToTable(t => t.HasCheckConstraint("CK_Capabilities_Status", KebabCaseEnum<CapabilityStatus>.Check(nameof(Capability.Status))));
        b.Property(x => x.Status).HasConversion<KebabCaseEnumConverter<CapabilityStatus>>();
    }
}
