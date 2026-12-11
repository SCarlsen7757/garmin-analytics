namespace GarminAnalytics;

// How long a failed import step waits before it is tried again: Garmin's Retry-After when it sends one, otherwise a
// minute doubled for each attempt, at most six hours.
public static class RetrySchedule
{
    public static readonly TimeSpan First = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan Longest = TimeSpan.FromHours(6);
    // 2^9 minutes already exceeds Longest, so later attempts stop doubling.
    private const int MaxDoublings = 9;

    public static TimeSpan Next(int attempts, TimeSpan? retryAfter)
    {
        var wait = retryAfter ?? TimeSpan.FromTicks(Math.Min(Longest.Ticks, First.Ticks << Math.Clamp(attempts, 0, MaxDoublings)));
        return wait > TimeSpan.Zero ? wait : First;
    }
}
