using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// When a night's sleep started and ended, under the date Garmin attributes it to. Bedtime and wake time are derived
// from these instants when read, so they follow the configured time zone.
public sealed class SleepWindow
{
    public DateOnly Date { get; set; }
    public DateTimeOffset? StartUtc { get; set; }
    public DateTimeOffset? EndUtc { get; set; }
}

internal sealed class SleepWindowConfiguration : IEntityTypeConfiguration<SleepWindow>
{
    public void Configure(EntityTypeBuilder<SleepWindow> b)
    {
        b.HasKey(x => x.Date);
    }
}
