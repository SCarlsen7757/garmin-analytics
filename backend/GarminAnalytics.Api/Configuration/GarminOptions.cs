namespace GarminAnalytics;

// Garmin Personal API settings. The key comes from the GARMIN_API_KEY environment variable,
// the rest from the optional "Garmin" configuration section.
public sealed class GarminOptions
{
    public const string Section = "Garmin";
    public const string ApiKeyVariable = "GARMIN_API_KEY";

    public string? ApiKey { get; set; }
    public Uri BaseUrl { get; set; } = new("https://personal.connectapi.garmin.com");
    // Minimum spacing between Garmin requests.
    public int RequestIntervalMs { get; set; } = 350;
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(90);

    public bool Configured => !string.IsNullOrWhiteSpace(ApiKey);
}
