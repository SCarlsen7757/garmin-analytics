using Microsoft.EntityFrameworkCore;

namespace GarminAnalytics;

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
    protected override void OnModelCreating(ModelBuilder b) => b.ApplyConfigurationsFromAssembly(typeof(AppDb).Assembly);
}
