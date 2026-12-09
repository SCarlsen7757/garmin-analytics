using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class ActivityLap
{
    public long ActivityId { get; set; }
    public int Index { get; set; }
    public double? DistanceKm { get; set; }
    public double? DurationSeconds { get; set; }
    public double? AverageHr { get; set; }
    public double? AverageCadence { get; set; }
    public double? AscentM { get; set; }
    public double? DescentM { get; set; }
}

internal sealed class ActivityLapConfiguration : IEntityTypeConfiguration<ActivityLap>
{
    public void Configure(EntityTypeBuilder<ActivityLap> b)
    {
        b.HasKey(x => new { x.ActivityId, x.Index });
    }
}
