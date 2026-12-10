using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class RunSample
{
    public long RunId { get; set; }
    public int Index { get; set; }
    public DateTimeOffset Timestamp { get; set; }
    public double? DistanceKm { get; set; }
    public double? HeartRate { get; set; }
    public double? Pace { get; set; }
    public double? ElevationM { get; set; }
    public double? Cadence { get; set; }
}

internal sealed class RunSampleConfiguration : IEntityTypeConfiguration<RunSample>
{
    public void Configure(EntityTypeBuilder<RunSample> b)
    {
        b.HasKey(x => new { x.RunId, x.Index });
    }
}
