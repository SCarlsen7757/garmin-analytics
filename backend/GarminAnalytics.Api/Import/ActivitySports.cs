namespace GarminAnalytics;

// Garmin parent activity types the importer fetches. A subtype such as trail_running is stored in Activity.TypeKey
// under its parent's sport. Adding a sport means adding its key here and building its pages.
public static class ActivitySports
{
    public const string Running = "running";

    public static readonly IReadOnlyList<string> Imported = [Running];
}
