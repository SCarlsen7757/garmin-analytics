using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

public sealed class DailyMetric
{
    public DateOnly Date { get; set; }
    public string Metric { get; set; } = "";
    public double Value { get; set; }
}

internal sealed class DailyMetricConfiguration : IEntityTypeConfiguration<DailyMetric>
{
    public void Configure(EntityTypeBuilder<DailyMetric> b)
    {
        b.HasKey(x => new { x.Date, x.Metric });
        b.HasIndex(x => new { x.Metric, x.Date });
    }
}
