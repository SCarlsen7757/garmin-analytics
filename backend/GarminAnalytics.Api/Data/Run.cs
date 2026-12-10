using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// Whether the activity's FIT file has been read into laps and samples.
public enum DetailStatus
{
    Pending,
    Available,
    Unavailable,
    UnsupportedFormat,
}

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
    public DetailStatus DetailStatus { get; set; } = DetailStatus.Pending;
    // FitReader.Version that produced the stored laps and samples, so older ones are re-read from the saved FIT file.
    public int DetailVersion { get; set; }
    public List<RunLap> Laps { get; set; } = [];
    public List<RunSample> Samples { get; set; } = [];
}

internal sealed class RunConfiguration : IEntityTypeConfiguration<Run>
{
    public void Configure(EntityTypeBuilder<Run> b)
    {
        b.ToTable(t => t.HasCheckConstraint("CK_Runs_DetailStatus", KebabCaseEnum<DetailStatus>.Check(nameof(Run.DetailStatus))));
        b.Property(x => x.DetailStatus).HasConversion<KebabCaseEnumConverter<DetailStatus>>();
        b.HasIndex(x => x.Date);
        b.HasMany(x => x.Laps).WithOne().HasForeignKey(x => x.RunId);
        b.HasMany(x => x.Samples).WithOne().HasForeignKey(x => x.RunId);
    }
}
