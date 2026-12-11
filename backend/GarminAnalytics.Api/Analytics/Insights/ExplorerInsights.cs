using static GarminAnalytics.DailyReadings;

namespace GarminAnalytics;

// Insights for the Explorer page: one metric's distribution, and its pairs with a second metric on the same days.
public sealed class ExplorerInsights(Analytics analytics)
{
    public async Task<ExplorerInsightsResponse> Explorer(string metrics, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var definitions = Analytics.ParseMetrics(metrics);
        if (definitions.Count > 2)
            throw new RequestValidationException("Select one or two metrics.");
        var series = await analytics.Series(definitions, from, to, Bucket.Day, ct);
        var first = series.Series[0];
        var second = series.Series.ElementAtOrDefault(1);
        return new(series.From, series.To, series.Series.ToDictionary(s => s.Metric.Id, s => s.Points),
            second is null ? [] : PairReadings(first.Points, second.Points),
            Distribution(first.Points, BinWidth(first.Metric)));
    }
}
