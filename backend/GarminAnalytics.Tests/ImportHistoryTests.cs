using GarminAnalytics;
using Xunit;

namespace GarminAnalytics.Tests;

public class ImportHistoryTests
{
    private static readonly TimeProvider Clock = new FixedClock();

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
    }

    [Theory]
    [InlineData(null, "2000-01-01")]
    [InlineData("", "2000-01-01")]
    [InlineData("  ", "2000-01-01")]
    [InlineData("2015-06-01", "2015-06-01")]
    public void AnEmptyOrValidStartIsAccepted(string? value, string expected)
    {
        var options = new GarminOptions { HistoryStart = value };
        Assert.True(new GarminOptionsValidator(Clock).Validate(null, options).Succeeded);
        Assert.Equal(DateOnly.Parse(expected), options.HistoryStartDate);
    }

    [Theory]
    [InlineData("01-06-2015")]
    [InlineData("2015")]
    [InlineData("1999-12-31")]
    [InlineData("2027-01-01")]
    public void AnUnreadableEarlyOrFutureStartFailsAtStartup(string value) =>
        Assert.True(new GarminOptionsValidator(Clock).Validate(null, new GarminOptions { HistoryStart = value }).Failed);

    [Fact]
    public void CoverageIsTheShareOfDaysFromTheStartToToday()
    {
        var history = new ImportHistory(new(2016, 12, 10));
        var today = new DateOnly(2026, 12, 10);
        Assert.Equal(0, history.Covered(null, today));
        Assert.Equal(0, history.Covered(today, today));
        Assert.Equal(0.5, history.Covered(new(2021, 12, 10), today), 2);
        Assert.Equal(1, history.Covered(new(2016, 12, 10), today));
        Assert.Equal(1, history.Covered(new(2010, 1, 1), today));
    }
}
