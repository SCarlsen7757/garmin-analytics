using System.Text.Json;
using GarminAnalytics;

namespace GarminAnalytics.Tests;

// Answers each Garmin endpoint with one fixture day; flags make a source fail, return nothing or deny access.
internal sealed class FakeClient : IGarminClient
{
    public bool FailHrv;
    public bool EmptyHrv;
    public bool DenyWeight;
    public int ActivityCalls;
    public int Downloads;
    public string? ActivityPath;
    public string? ActivityList;
    public readonly List<string> Paths = [];
    public Task<byte[]?> Download(long id, CancellationToken ct)
    {
        Downloads++;
        return Task.FromResult<byte[]?>(null);
    }
    public Task<JsonElement?> Json(string path, CancellationToken ct)
    {
        Paths.Add(path);
        if (path.Contains("hrv") && EmptyHrv)
            return Task.FromResult<JsonElement?>(null);
        if (path.Contains("hrv") && FailHrv)
            throw new GarminException(429, "Limited", TimeSpan.FromSeconds(60));
        if (path.Contains("weight") && DenyWeight)
            throw new GarminException(403, "Unavailable");
        var json = "[]";
        if (path.Contains("dailysummaries"))
            json = """{"data":[{"calendarDate":"2026-10-25","heartRate":{"restingValue":51},"stress":{"avgLevel":-1},"movement":{"steps":{"value":8000}}}]}""";
        if (path.Contains("sleep"))
            json = """[{"calendarDate":"2026-10-25","sleepTimeSeconds":25200,"sleepStartTimestampGMT":"2026-10-24T21:30:00Z","sleepEndTimestampGMT":"2026-10-25T05:30:00Z","sleepScores":{"overall":{"value":80}}}]""";
        if (path.Contains("hrv"))
            json = """{"hrvSummaries":[{"calendarDate":"2026-10-25","lastNightAvg":48,"weeklyAvg":52,"baseline":{"balancedLow":45,"balancedUpper":60},"status":"BALANCED"}]}""";
        if (path.Contains("weight"))
            json = """{"dailyWeightSummaries":[{"summaryDate":"2026-10-25","latestWeight":{"weight":80200}}]}""";
        if (path.Contains("activitylist"))
        {
            ActivityCalls++;
            ActivityPath = path;
            json = ActivityList ?? """[{"activityId":123,"activityName":"Fixture run","startTimeGMT":"2026-10-25T08:00:00Z","startTimeLocal":"2026-10-25T09:00:00","distance":5000,"duration":1800,"averageHR":140}]""";
        }
        return Task.FromResult<JsonElement?>(JsonDocument.Parse(json).RootElement.Clone());
    }
}
