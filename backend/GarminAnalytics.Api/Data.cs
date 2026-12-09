using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class DailyMetric
{
    public DateOnly Date { get; set; }
    public string Metric { get; set; } = "";
    public double Value { get; set; }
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
    public string DetailStatus { get; set; } = "pending";
    // FitReader.Version that produced the stored laps and samples, so older ones are re-read from the saved FIT file.
    public int DetailVersion { get; set; }
    public List<RunLap> Laps { get; set; } = [];
    public List<RunSample> Samples { get; set; } = [];
}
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
public sealed class RawPayload
{
    public string Key { get; set; } = "";
    public string Json { get; set; } = "{}";
    public byte[]? File { get; set; }
    public DateTimeOffset RetrievedAt { get; set; }
}
public sealed class SyncState
{
    public int Id { get; set; } = 1;
    public DateTimeOffset? LastSuccess { get; set; }
    public int DiscoveryYear { get; set; } = DateTime.UtcNow.Year;
    public DateOnly? EarliestDate { get; set; }
    public DateOnly? HistoryCursor { get; set; }
    public bool HistoryComplete { get; set; }
    public int ActivityOffset { get; set; }
    public bool ActivitiesComplete { get; set; }
    public string Phase { get; set; } = "Waiting for first sync";
    public string? Error { get; set; }
}
public sealed class SyncJob
{
    public long Id { get; set; }
    public DateTimeOffset RequestedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
    public string Status { get; set; } = "queued";
    public int Attempts { get; set; }
    public DateTimeOffset NotBefore { get; set; }
}
public sealed class Capability
{
    public string Name { get; set; } = "";
    public string Status { get; set; } = "unknown";
    public DateTimeOffset CheckedAt { get; set; }
}
public sealed class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<DailyMetric> Metrics => Set<DailyMetric>();
    public DbSet<Run> Runs => Set<Run>();
    public DbSet<RunLap> Laps => Set<RunLap>();
    public DbSet<RunSample> Samples => Set<RunSample>();
    public DbSet<RawPayload> Payloads => Set<RawPayload>();
    public DbSet<SyncState> SyncStates => Set<SyncState>();
    public DbSet<SyncJob> Jobs => Set<SyncJob>();
    public DbSet<Capability> Capabilities => Set<Capability>();
    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<DailyMetric>().HasKey(x => new { x.Date, x.Metric });
        b.Entity<DailyMetric>().HasIndex(x => new { x.Metric, x.Date });
        b.Entity<Run>().HasIndex(x => x.Date);
        b.Entity<RunLap>().HasKey(x => new { x.RunId, x.Index });
        b.Entity<RunSample>().HasKey(x => new { x.RunId, x.Index });
        b.Entity<Run>().HasMany(x => x.Laps).WithOne().HasForeignKey(x => x.RunId);
        b.Entity<Run>().HasMany(x => x.Samples).WithOne().HasForeignKey(x => x.RunId);
        b.Entity<RawPayload>().HasKey(x => x.Key);
        b.Entity<RawPayload>().Property(x => x.Json).HasColumnType("jsonb");
        b.Entity<Capability>().HasKey(x => x.Name);
        b.Entity<SyncJob>().HasIndex(x => x.Status).HasFilter("\"Status\" IN ('queued', 'running')").IsUnique();
    }
}
