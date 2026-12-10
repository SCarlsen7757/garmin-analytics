using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// The decorative route outline computed from an activity's FIT file (see RouteShapes). Raw positions are not stored.
public sealed class ActivityRoute
{
    public long ActivityId { get; set; }
    // The RouteShapes.Version and trim distance that produced the shape; a mismatch is computed again.
    public int ShapeVersion { get; set; }
    public int TrimMeters { get; set; }
    // The normalized segments as JSON; null records that the activity has no usable shape (treadmill, no GPS, too short).
    public string? Segments { get; set; }
}

internal sealed class ActivityRouteConfiguration : IEntityTypeConfiguration<ActivityRoute>
{
    public void Configure(EntityTypeBuilder<ActivityRoute> b)
    {
        b.HasKey(x => x.ActivityId);
        b.ToTable(t => t.HasCheckConstraint("CK_ActivityRoutes_TrimMeters", $"\"{nameof(ActivityRoute.TrimMeters)}\" > 0"));
        b.Property(x => x.Segments).HasColumnType("jsonb");
        b.HasOne<Activity>().WithOne().HasForeignKey<ActivityRoute>(x => x.ActivityId).OnDelete(DeleteBehavior.Cascade);
    }
}
