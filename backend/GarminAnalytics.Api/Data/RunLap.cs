using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class RunLap
{
    public long RunId { get; set; }
    public int Index { get; set; }
    public double? DistanceKm { get; set; }
    public double? DurationSeconds { get; set; }
    public double? AverageHr { get; set; }
    public double? AverageCadence { get; set; }
    public double? AscentM { get; set; }
    public double? DescentM { get; set; }
}

internal sealed class RunLapConfiguration : IEntityTypeConfiguration<RunLap>
{
    public void Configure(EntityTypeBuilder<RunLap> b)
    {
        b.HasKey(x => new { x.RunId, x.Index });
    }
}
