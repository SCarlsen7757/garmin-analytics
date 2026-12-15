using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

public sealed class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<DailyMetric> Metrics => Set<DailyMetric>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<ActivityLap> ActivityLaps => Set<ActivityLap>();
    public DbSet<ActivitySample> ActivitySamples => Set<ActivitySample>();
    public DbSet<ActivityRoute> ActivityRoutes => Set<ActivityRoute>();
    public DbSet<RawPayload> Payloads => Set<RawPayload>();
    public DbSet<SyncState> SyncStates => Set<SyncState>();
    public DbSet<SourceCheckpoint> SourceCheckpoints => Set<SourceCheckpoint>();
    public DbSet<SleepWindow> SleepWindows => Set<SleepWindow>();
    public DbSet<HrvStatus> HrvStatuses => Set<HrvStatus>();
    public DbSet<SyncJob> Jobs => Set<SyncJob>();
    public DbSet<Capability> Capabilities => Set<Capability>();
    protected override void OnModelCreating(ModelBuilder b) => b.ApplyConfigurationsFromAssembly(typeof(AppDb).Assembly);
}
