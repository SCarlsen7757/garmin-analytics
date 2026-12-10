using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public enum JobStatus
{
    Queued,
    Running,
    Completed,
}

public sealed class SyncJob
{
    public long Id { get; set; }
    public DateTimeOffset RequestedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
    public JobStatus Status { get; set; } = JobStatus.Queued;
    public int Attempts { get; set; }
    public DateTimeOffset NotBefore { get; set; }
}

internal sealed class SyncJobConfiguration : IEntityTypeConfiguration<SyncJob>
{
    public void Configure(EntityTypeBuilder<SyncJob> b)
    {
        b.ToTable(t => t.HasCheckConstraint("CK_Jobs_Status", KebabCaseEnum<JobStatus>.Check(nameof(SyncJob.Status))));
        b.Property(x => x.Status).HasConversion<KebabCaseEnumConverter<JobStatus>>();
        // At most one job is queued or running at a time.
        b.HasIndex(x => x.Status).HasFilter($"\"Status\" IN ('{KebabCaseEnum<JobStatus>.Name(JobStatus.Queued)}', '{KebabCaseEnum<JobStatus>.Name(JobStatus.Running)}')").IsUnique();
    }
}
