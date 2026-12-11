using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class RetryScheduleTests
{
    [Theory]
    [InlineData(1, 120)]
    [InlineData(2, 240)]
    [InlineData(8, 15360)]
    [InlineData(9, 21600)]
    [InlineData(40, 21600)]
    public void BackoffDoublesUpToSixHours(int attempts, double seconds) =>
        Assert.Equal(TimeSpan.FromSeconds(seconds), RetrySchedule.Next(attempts, null));

    [Fact]
    public void RetryAfterWinsUnlessItIsInThePast()
    {
        Assert.Equal(TimeSpan.FromMinutes(4), RetrySchedule.Next(1, TimeSpan.FromMinutes(4)));
        Assert.Equal(RetrySchedule.First, RetrySchedule.Next(1, TimeSpan.FromSeconds(-5)));
    }
}
