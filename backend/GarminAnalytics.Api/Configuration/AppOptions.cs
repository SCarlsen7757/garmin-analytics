using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// Deployment settings read from top-level configuration keys (environment variables in Compose).
public sealed class AppOptions
{
    // IANA time zone for calendar days, weeks and clock times (the TZ variable).
    public string? TimeZone { get; set; }
    // Turns off the background import worker, for API-only runs and tests.
    public bool DisableWorker { get; set; }
}

public sealed class AppOptionsValidator : IValidateOptions<AppOptions>
{
    public ValidateOptionsResult Validate(string? name, AppOptions options) => LocalCalendar.IsKnown(options.TimeZone)
        ? ValidateOptionsResult.Success
        : ValidateOptionsResult.Fail($"TZ '{options.TimeZone}' is not a known time zone. Use an IANA name such as {LocalCalendar.DefaultZone}.");
}
