using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// How far one import source has read back through Garmin history, so each source resumes on its own.
public sealed class SourceCheckpoint
{
    public string Source { get; set; } = "";
    // Date sources: the inclusive upper bound of the next window to fetch. Daily summaries: January 1 of the next year to fetch.
    public DateOnly? Cursor { get; set; }
    // Paged sources: how many records have been read.
    public int Offset { get; set; }
    public bool Complete { get; set; }
    public DateTimeOffset? LastSuccess { get; set; }
    public string? Error { get; set; }
}

internal sealed class SourceCheckpointConfiguration : IEntityTypeConfiguration<SourceCheckpoint>
{
    public void Configure(EntityTypeBuilder<SourceCheckpoint> b)
    {
        b.HasKey(x => x.Source);
    }
}
