using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class Run
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public DateOnly Date { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public double DistanceKm { get; set; }
    public double DurationSeconds { get; set; }
    public double? ElevationM { get; set; }
    public double? AverageHr { get; set; }
    // Total kilocalories Garmin credits to the activity, including the resting burn during it.
    public double? Calories { get; set; }
    public string DetailStatus { get; set; } = "pending";
    // FitReader.Version that produced the stored laps and samples, so older ones are re-read from the saved FIT file.
    public int DetailVersion { get; set; }
    public List<RunLap> Laps { get; set; } = [];
    public List<RunSample> Samples { get; set; } = [];
}

internal sealed class RunConfiguration : IEntityTypeConfiguration<Run>
{
    public void Configure(EntityTypeBuilder<Run> b)
    {
        b.HasIndex(x => x.Date);
        b.HasMany(x => x.Laps).WithOne().HasForeignKey(x => x.RunId);
        b.HasMany(x => x.Samples).WithOne().HasForeignKey(x => x.RunId);
    }
}
