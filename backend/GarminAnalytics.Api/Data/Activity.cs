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

public sealed class Activity
{
    public long Id { get; set; }
    // The Garmin parent type the activity was imported under, such as running.
    public string Sport { get; set; } = ActivitySports.Running;
    // Garmin's own type, such as trail_running or treadmill_running; null when the source omitted it.
    public string? TypeKey { get; set; }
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
    public List<ActivityLap> Laps { get; set; } = [];
    public List<ActivitySample> Samples { get; set; } = [];
}

internal sealed class ActivityConfiguration : IEntityTypeConfiguration<Activity>
{
    public void Configure(EntityTypeBuilder<Activity> b)
    {
        b.ToTable(t => t.HasCheckConstraint("CK_Activities_DetailStatus", KebabCaseEnum<DetailStatus>.Check(nameof(Activity.DetailStatus))));
        b.Property(x => x.DetailStatus).HasConversion<KebabCaseEnumConverter<DetailStatus>>();
        b.HasIndex(x => x.Date);
        b.HasIndex(x => new { x.Sport, x.Date });
        b.HasMany(x => x.Laps).WithOne().HasForeignKey(x => x.ActivityId);
        b.HasMany(x => x.Samples).WithOne().HasForeignKey(x => x.ActivityId);
    }
}
