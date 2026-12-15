using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace GarminAnalytics;

// Garmin's HRV status classification. NONE and INVALID mean Garmin did not classify the night, so they are stored as null.
public enum HrvStatusKind
{
    Balanced,
    Unbalanced,
    Low,
    Poor,
}

// Garmin's HRV status for a night: its 7-day average and the personal balanced range it is judged against. The
// nightly average itself stays a daily metric (hrv). During onboarding, roughly the first three weeks, Garmin
// has no baseline yet and the range is null.
public sealed class HrvStatus
{
    public DateOnly Date { get; set; }
    public double? WeeklyAvgMs { get; set; }
    public double? BalancedLowMs { get; set; }
    public double? BalancedHighMs { get; set; }
    public HrvStatusKind? Status { get; set; }

    public static HrvStatusKind? ParseStatus(string? garmin) => garmin switch
    {
        "BALANCED" => HrvStatusKind.Balanced,
        "UNBALANCED" => HrvStatusKind.Unbalanced,
        "LOW" => HrvStatusKind.Low,
        "POOR" => HrvStatusKind.Poor,
        _ => null,
    };
}

internal sealed class HrvStatusConfiguration : IEntityTypeConfiguration<HrvStatus>
{
    public void Configure(EntityTypeBuilder<HrvStatus> b)
    {
        b.HasKey(x => x.Date);
        b.ToTable(t => t.HasCheckConstraint("CK_HrvStatuses_Status", KebabCaseEnum<HrvStatusKind>.Check(nameof(HrvStatus.Status))));
        b.Property(x => x.Status).HasConversion<KebabCaseEnumConverter<HrvStatusKind>>();
    }
}
