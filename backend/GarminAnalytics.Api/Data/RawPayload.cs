using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// One Garmin record as it was received: a day of sleep, HRV, weight or daily summary, an activity list row, or an
// activity FIT file. Keys are {kind}/{natural key}, such as sleep/2026-10-25, activity/123 or fit/123.
public sealed class RawPayload
{
    public string Key { get; set; } = "";
    // The IPayloadMapper that maps the record, such as sleep or activities:running; fit for FIT files.
    public string Source { get; set; } = "";
    // The mapper version that last mapped this record; an older one is mapped again from the stored JSON.
    public int MapperVersion { get; set; }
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
        b.HasIndex(x => new { x.Source, x.MapperVersion });
    }
}
