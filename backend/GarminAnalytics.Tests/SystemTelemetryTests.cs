using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class SystemTelemetryTests
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now = new(2026, 10, 27, 10, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public void OperationsReportElapsedTimeRowsAndBoundedHistory()
    {
        var clock = new Clock();
        var telemetry = new SystemTelemetry(clock);
        telemetry.Begin("Discovery");
        telemetry.Rows(12);
        telemetry.Heartbeat();
        clock.Now = clock.Now.AddSeconds(30);
        var active = telemetry.Snapshot();
        Assert.Equal(30, active.Current!.DurationSeconds);
        Assert.Equal(12, active.Current.RowsWritten);
        Assert.Equal(24, active.RowsPerMinute);
        telemetry.Phase("File processing");
        telemetry.End("failed");
        var operation = Assert.Single(telemetry.Snapshot().RecentOperations);
        Assert.Equal("failed", operation.Status);
        Assert.Equal("File processing", operation.Phase);
        Assert.Null(telemetry.Snapshot().Current);
        for (var i = 0; i < 35; i++)
        {
            telemetry.Begin("Batch");
            telemetry.Rows(1);
            telemetry.End("completed");
        }
        Assert.Equal(30, telemetry.Snapshot().RecentOperations.Count);
        Assert.All(telemetry.Snapshot().RecentOperations, x => Assert.Equal(1, x.RowsWritten));
    }

    [Fact]
    public void RequestCountersDistinguishFailuresRateLimitsAndRetries()
    {
        var telemetry = new SystemTelemetry(new Clock());
        Assert.Null(telemetry.Snapshot().Garmin.AverageMs);
        telemetry.Request(100, 200, 1000);
        telemetry.Request(200, 429, 0);
        telemetry.Request(300, 0, 0);
        telemetry.Retry();
        var metrics = telemetry.Snapshot().Garmin;
        Assert.Equal(3, metrics.Requests);
        Assert.Equal(2, metrics.Failures);
        Assert.Equal(1, metrics.RateLimits);
        Assert.Equal(1, metrics.Retries);
        Assert.Equal(200, metrics.AverageMs);
        Assert.Equal(1000, metrics.Bytes);
    }
}
