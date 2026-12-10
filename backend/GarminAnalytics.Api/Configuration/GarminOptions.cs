using System.Globalization;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// Garmin Personal API settings. The key comes from the GARMIN_API_KEY environment variable and the first day of
// history from GARMIN_HISTORY_START; the rest come from the optional "Garmin" configuration section.
public sealed class GarminOptions
{
    public const string Section = "Garmin";
    public const string ApiKeyVariable = "GARMIN_API_KEY";
    public const string HistoryStartVariable = "GARMIN_HISTORY_START";

    public string? ApiKey { get; set; }
    // The first day of history to import, as yyyy-MM-dd. Empty means as far back as the import reaches.
    public string? HistoryStart { get; set; }
    public Uri BaseUrl { get; set; } = new("https://personal.connectapi.garmin.com");
    // Minimum spacing between Garmin requests.
    public int RequestIntervalMs { get; set; } = 350;
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(90);

    public bool Configured => !string.IsNullOrWhiteSpace(ApiKey);

    // The configured first day of history; an empty or unreadable value means the earliest day the import reaches.
    public DateOnly HistoryStartDate => TryParseHistoryStart(HistoryStart, out var date) ? date : ImportHistory.Earliest;

    public static bool TryParseHistoryStart(string? value, out DateOnly date)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            date = ImportHistory.Earliest;
            return true;
        }
        return DateOnly.TryParseExact(value.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);
    }
}

public sealed class GarminOptionsValidator(TimeProvider time) : IValidateOptions<GarminOptions>
{
    public ValidateOptionsResult Validate(string? name, GarminOptions options)
    {
        if (!GarminOptions.TryParseHistoryStart(options.HistoryStart, out var start))
            return ValidateOptionsResult.Fail($"{GarminOptions.HistoryStartVariable} '{options.HistoryStart}' is not a date. Use yyyy-MM-dd, such as 2015-01-01, or leave it empty.");
        if (start < ImportHistory.Earliest)
            return ValidateOptionsResult.Fail($"{GarminOptions.HistoryStartVariable} must be {ImportHistory.Earliest:yyyy-MM-dd} or later.");
        // A day or two of slack, since the configured time zone can be ahead of UTC.
        if (start > DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime).AddDays(1))
            return ValidateOptionsResult.Fail($"{GarminOptions.HistoryStartVariable} '{options.HistoryStart}' is in the future.");
        return ValidateOptionsResult.Success;
    }
}
