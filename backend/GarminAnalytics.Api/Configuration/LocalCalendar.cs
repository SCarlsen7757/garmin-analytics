using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// The deployment's calendar: days, weeks and clock times follow the configured TZ.
public sealed class LocalCalendar(TimeZoneInfo zone, TimeProvider time)
{
    public const string DefaultZone = "Europe/Copenhagen";

    public LocalCalendar(IOptions<AppOptions> options, TimeProvider time) : this(Resolve(options.Value.TimeZone), time) { }

    public TimeZoneInfo Zone { get; } = zone;
    // Browsers format with IANA names, so Windows ids (e.g. on a Windows dev machine) are converted.
    public string IanaId => Zone.HasIanaId ? Zone.Id : TimeZoneInfo.TryConvertWindowsIdToIanaId(Zone.Id, out var iana) ? iana : "UTC";
    public DateOnly Today => ToLocalDate(time.GetUtcNow());
    public DateTimeOffset ToLocal(DateTimeOffset instant) => TimeZoneInfo.ConvertTime(instant, Zone);
    public DateOnly ToLocalDate(DateTimeOffset instant) => DateOnly.FromDateTime(ToLocal(instant).DateTime);

    public static TimeZoneInfo Resolve(string? tz)
    {
        var id = string.IsNullOrWhiteSpace(tz) ? DefaultZone : tz.Trim().TrimStart(':');
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(id);
        }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            throw new InvalidOperationException($"TZ '{tz}' is not a known time zone. Use an IANA name such as {DefaultZone}.", e);
        }
    }

    public static bool IsKnown(string? tz)
    {
        try
        {
            Resolve(tz);
            return true;
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }
}
