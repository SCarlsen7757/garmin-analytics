using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class ActivitySample
{
    public long ActivityId { get; set; }
    public int Index { get; set; }
    public DateTimeOffset Timestamp { get; set; }
    public double? DistanceKm { get; set; }
    public double? HeartRate { get; set; }
    public double? Pace { get; set; }
    public double? ElevationM { get; set; }
    public double? Cadence { get; set; }
}

internal sealed class ActivitySampleConfiguration : IEntityTypeConfiguration<ActivitySample>
{
    public void Configure(EntityTypeBuilder<ActivitySample> b)
    {
        b.HasKey(x => new { x.ActivityId, x.Index });
    }
}
