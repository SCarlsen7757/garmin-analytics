using System.Net;
using GarminAnalytics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace GarminAnalytics.Tests;

public class GarminClientTests
{
    private static readonly DateTimeOffset Start = new(2026, 10, 27, 12, 0, 0, TimeSpan.Zero);
    private static HttpResponseMessage Token() => new(HttpStatusCode.OK) { Content = new StringContent("token") };
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) => Task.FromResult(respond(request));
    }
    private static GarminClient Client(Func<HttpRequestMessage, HttpResponseMessage> respond, TimeProvider? time = null, int intervalMs = 0)
    {
        time ??= new FakeTimeProvider(Start);
        return new(new HttpClient(new Handler(respond)) { BaseAddress = new("https://personal.connectapi.garmin.com") },
            Options.Create(new GarminOptions { ApiKey = "fixture-only", RequestIntervalMs = intervalMs }), time, new SystemTelemetry(time));
    }
    // Lets a call reach its Task.Delay on the fake clock before the test advances it.
    private static async Task Pending(Task call)
    {
        for (var i = 0; i < 100 && !call.IsCompleted; i++)
            await Task.Delay(10, TestContext.Current.CancellationToken);
        Assert.False(call.IsCompleted);
    }
    [Fact]
    public async Task ExpiredTokensAreReplacedBeforeRequest()
    {
        var clock = new FakeTimeProvider(Start);
        var tokens = 0;
        var client = Client(req => { if (req.Method == HttpMethod.Post) { tokens++; return Token(); } return new(HttpStatusCode.OK) { Content = new StringContent("[]") }; }, clock);
        await client.Json("/test", TestContext.Current.CancellationToken);
        clock.Advance(TimeSpan.FromDays(1));
        await client.Json("/test", TestContext.Current.CancellationToken);
        Assert.Equal(2, tokens);
    }
    [Fact]
    public async Task RequestsAreSpacedByTheConfiguredInterval()
    {
        var clock = new FakeTimeProvider(Start);
        var sent = new List<DateTimeOffset>();
        var client = Client(req => { if (req.Method == HttpMethod.Post) return Token(); sent.Add(clock.GetUtcNow()); return new(HttpStatusCode.OK) { Content = new StringContent("[]") }; }, clock, intervalMs: 1000);
        await client.Json("/first", TestContext.Current.CancellationToken);
        var second = client.Json("/second", TestContext.Current.CancellationToken);
        await Pending(second);
        clock.Advance(TimeSpan.FromSeconds(1));
        await second;
        Assert.Equal([Start, Start.AddSeconds(1)], sent);
    }
    [Fact]
    public async Task ServerErrorsAreRetriedWithBackoff()
    {
        var clock = new FakeTimeProvider(Start);
        var attempts = 0;
        var client = Client(req =>
        {
            if (req.Method == HttpMethod.Post)
                return Token();
            return ++attempts < 3 ? new(HttpStatusCode.BadGateway) : new(HttpStatusCode.OK) { Content = new StringContent("[]") };
        }, clock);
        var call = client.Json("/test", TestContext.Current.CancellationToken);
        await Pending(call);
        clock.Advance(TimeSpan.FromSeconds(1));
        await Pending(call);
        clock.Advance(TimeSpan.FromSeconds(2));
        Assert.NotNull(await call);
        Assert.Equal(3, attempts);
    }
    [Fact]
    public async Task OversizedFilesAreRejectedWhileBuffering()
    {
        var services = new ServiceCollection();
        services.AddSingleton<TimeProvider>(new FakeTimeProvider(Start));
        services.AddSingleton<SystemTelemetry>();
        services.AddOptions<GarminOptions>().Configure(o => { o.ApiKey = "fixture-only"; o.RequestIntervalMs = 0; });
        services.AddGarminClient().ConfigurePrimaryHttpMessageHandler(() => new Handler(req => req.Method == HttpMethod.Post ? Token()
            : new(HttpStatusCode.OK) { Content = new ByteArrayContent(new byte[GarminClient.MaxFileBytes + 1]) }));
        await using var provider = services.BuildServiceProvider();
        var client = provider.GetRequiredService<IGarminClient>();
        var e = await Assert.ThrowsAsync<GarminException>(() => client.Download(1, TestContext.Current.CancellationToken));
        Assert.Equal(422, e.Status);
    }
    [Fact]
    public async Task PlainTextTokenIsCachedAndRenewedOn401()
    {
        var tokens = 0;
        var requests = 0;
        var client = Client(req =>
        {
            if (req.Method == HttpMethod.Post)
            {
                tokens++;
                return new(HttpStatusCode.OK) { Content = new StringContent($"token-{tokens}") };
            }
            requests++;
            if (requests == 2)
                return new(HttpStatusCode.Unauthorized);
            Assert.Equal($"Bearer token-{tokens}", req.Headers.Authorization!.ToString());
            return new(HttpStatusCode.OK) { Content = new StringContent("[]") };
        });
        await client.Json("/test", TestContext.Current.CancellationToken);
        await client.Json("/test", TestContext.Current.CancellationToken);
        Assert.Equal(2, tokens);
        Assert.Equal(3, requests);
    }
    [Fact]
    public async Task RateLimitPreservesRetryAfterAndNeverReturnsResponseBody()
    {
        var client = Client(req =>
        {
            if (req.Method == HttpMethod.Post)
                return new(HttpStatusCode.OK) { Content = new StringContent("token") };
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests) { Content = new StringContent("private response") };
            response.Headers.RetryAfter = new(TimeSpan.FromMinutes(4));
            return response;
        });
        var e = await Assert.ThrowsAsync<GarminException>(() => client.Json("/test", TestContext.Current.CancellationToken));
        Assert.Equal(TimeSpan.FromMinutes(4), e.RetryAfter);
        Assert.DoesNotContain("private", e.Message);
    }
    [Fact]
    public async Task NoContentIsNotAnError()
    {
        var client = Client(req => req.Method == HttpMethod.Post ? new(HttpStatusCode.OK) { Content = new StringContent("token") } : new(HttpStatusCode.NoContent));
        Assert.Null(await client.Json("/test", TestContext.Current.CancellationToken));
    }
}
