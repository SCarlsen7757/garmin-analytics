using System.Net;
using GarminAnalytics;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace GarminAnalytics.Tests;

public class GarminClientTests
{
    private sealed class Clock : TimeProvider { public DateTimeOffset Now = DateTimeOffset.UtcNow; public override DateTimeOffset GetUtcNow() => Now; }
    [Fact]
    public async Task ExpiredTokensAreReplacedBeforeRequest()
    {
        var clock = new Clock();
        var tokens = 0;
        var http = new HttpClient(new Handler(req => { if (req.Method == HttpMethod.Post) { tokens++; return new(HttpStatusCode.OK) { Content = new StringContent("token") }; } return new(HttpStatusCode.OK) { Content = new StringContent("[]") }; })) { BaseAddress = new("https://personal.connectapi.garmin.com") };
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["GARMIN_API_KEY"] = "fixture", ["Garmin:RequestIntervalMs"] = "0" }).Build();
        var client = new GarminClient(http, config, clock);
        await client.Json("/test", TestContext.Current.CancellationToken);
        clock.Now = clock.Now.AddDays(1);
        await client.Json("/test", TestContext.Current.CancellationToken);
        Assert.Equal(2, tokens);
    }
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) => Task.FromResult(respond(request));
    }
    private static GarminClient Client(Func<HttpRequestMessage, HttpResponseMessage> respond) => new(new HttpClient(new Handler(respond)) { BaseAddress = new("https://personal.connectapi.garmin.com") },
        new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["GARMIN_API_KEY"] = "fixture-only", ["Garmin:RequestIntervalMs"] = "0" }).Build(), TimeProvider.System);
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
