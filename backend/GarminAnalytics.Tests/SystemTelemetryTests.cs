using GarminAnalytics;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace GarminAnalytics.Tests;

public class SystemTelemetryTests
{
    [Fact]
    public void UptimeAndHeartbeatFollowTheClock()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 10, 27, 10, 0, 0, TimeSpan.Zero));
        var telemetry = new SystemTelemetry(clock);
        Assert.Null(telemetry.Snapshot().LastHeartbeat);
        telemetry.Heartbeat();
        clock.Advance(TimeSpan.FromSeconds(30));
        var snapshot = telemetry.Snapshot();
        Assert.Equal(30, snapshot.UptimeSeconds);
        Assert.Equal(new DateTimeOffset(2026, 10, 27, 10, 0, 0, TimeSpan.Zero), snapshot.LastHeartbeat);
    }

    [Fact]
    public void RequestCountersDistinguishFailuresAndRateLimits()
    {
        var telemetry = new SystemTelemetry(new FakeTimeProvider());
        telemetry.Request(200);
        telemetry.Request(429);
        telemetry.Request(0);
        var metrics = telemetry.Snapshot().Garmin;
        Assert.Equal(3, metrics.Requests);
        Assert.Equal(2, metrics.Failures);
        Assert.Equal(1, metrics.RateLimits);
    }
}
