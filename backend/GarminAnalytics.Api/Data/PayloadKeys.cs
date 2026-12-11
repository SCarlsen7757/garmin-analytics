namespace GarminAnalytics;

// The keys of RawPayload rows, {kind}/{natural key}, such as sleep/2026-10-25, activity/123 or fit/123.
public static class PayloadKeys
{
    // The source stored with activity FIT files, which no IPayloadMapper maps.
    public const string FitSource = "fit";
    public static string Fit(long activityId) => $"fit/{activityId}";
    public static string Activity(long activityId) => $"activity/{activityId}";
    public static string Daily(string source, DateOnly date) => $"{source}/{date:yyyy-MM-dd}";
}
