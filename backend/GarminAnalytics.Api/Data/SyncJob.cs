using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class SyncJob
{
    public long Id { get; set; }
    public DateTimeOffset RequestedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
    public string Status { get; set; } = "queued";
    public int Attempts { get; set; }
    public DateTimeOffset NotBefore { get; set; }
}

internal sealed class SyncJobConfiguration : IEntityTypeConfiguration<SyncJob>
{
    public void Configure(EntityTypeBuilder<SyncJob> b)
    {
        // At most one job is queued or running at a time.
        b.HasIndex(x => x.Status).HasFilter("\"Status\" IN ('queued', 'running')").IsUnique();
    }
}
