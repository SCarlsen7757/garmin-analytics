using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace GarminAnalytics;

public interface IGarminClient
{
    Task<JsonElement?> Json(string path, CancellationToken ct);
    Task<byte[]?> Download(long id, CancellationToken ct);
}

public static class GarminClientRegistration
{
    // Registers the singleton client over a named HttpClient that buffers at most MaxFileBytes of a response.
    public static IHttpClientBuilder AddGarminClient(this IServiceCollection services)
    {
        var builder = services.AddHttpClient(nameof(GarminClient), (sp, c) =>
        {
            var garmin = sp.GetRequiredService<IOptions<GarminOptions>>().Value;
            c.BaseAddress = garmin.BaseUrl;
            c.Timeout = garmin.Timeout;
            c.MaxResponseContentBufferSize = GarminClient.MaxFileBytes;
        })
            // The singleton client keeps its handler, so recycle connections to follow DNS changes.
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(15) })
            .RemoveAllLoggers();
        // Singleton: the client holds the bearer token and spaces requests across the whole process.
        services.AddSingleton<IGarminClient>(sp => ActivatorUtilities.CreateInstance<GarminClient>(sp, sp.GetRequiredService<IHttpClientFactory>().CreateClient(nameof(GarminClient))));
        return builder;
    }
}

public sealed class GarminClient(HttpClient http, IOptions<GarminOptions> options, TimeProvider time, SystemTelemetry telemetry) : IGarminClient
{
    // The largest response the client accepts, so also the largest activity file, whether downloaded or unpacked
    // from a ZIP archive. The HttpClient stops buffering a larger response.
    public const int MaxFileBytes = 50_000_000;
    private string? token;
    private DateTimeOffset expires;
    private readonly SemaphoreSlim gate = new(1, 1);
    private DateTimeOffset lastRequest;
    public async Task<JsonElement?> Json(string path, CancellationToken ct)
    {
        var bytes = await Send(path, ct);
        if (bytes is null || bytes.Length == 0)
            return null;
        using var doc = JsonDocument.Parse(bytes);
        return doc.RootElement.Clone();
    }
    public Task<byte[]?> Download(long id, CancellationToken ct) => Send($"/download-service/files/activity/{id}", ct);
    private async Task<HttpResponseMessage> SendMeasured(HttpRequestMessage request, CancellationToken ct)
    {
        try
        {
            var response = await http.SendAsync(request, ct);
            telemetry.Request((int)response.StatusCode);
            return response;
        }
        catch (HttpRequestException e) when (e.HttpRequestError == HttpRequestError.ConfigurationLimitExceeded)
        {
            telemetry.Request(0);
            throw new GarminException(422, "Activity file exceeds the supported 50 MB size.");
        }
        catch
        {
            telemetry.Request(0);
            throw;
        }
    }
    private async Task Authenticate(CancellationToken ct)
    {
        var key = options.Value.ApiKey;
        if (string.IsNullOrWhiteSpace(key))
            throw new GarminException(401, "Set GARMIN_API_KEY on the backend to connect Garmin.");
        using var req = new HttpRequestMessage(HttpMethod.Post, "/personalapitoken-service/personal-api/personal-api-key/token");
        req.Headers.Authorization = new("ApiKey", key);
        using var res = await SendMeasured(req, ct);
        if (!res.IsSuccessStatusCode)
            throw Failure(res, time, "Garmin authentication failed. Check or replace the API key.");
        var body = (await res.Content.ReadAsStringAsync(ct)).Trim();
        if (body.StartsWith('{'))
        {
            using var doc = JsonDocument.Parse(body);
            token = doc.RootElement.Text("access_token") ?? doc.RootElement.Text("accessToken");
        }
        else
            token = body.Trim('"');
        if (string.IsNullOrWhiteSpace(token))
            throw new GarminException(401, "Garmin returned no access token.");
        expires = time.GetUtcNow().AddHours(23);
    }
    private static GarminException Failure(HttpResponseMessage res, TimeProvider time, string? message = null) => new((int)res.StatusCode,
        message ?? $"Garmin returned HTTP {(int)res.StatusCode}. Existing data is still available.",
        res.Headers.RetryAfter?.Delta ?? (res.Headers.RetryAfter?.Date is { } date ? date - time.GetUtcNow() : null));
    private async Task<byte[]?> Send(string path, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try
        {
            var renewed = false;
            for (var attempt = 0; attempt < 4; attempt++)
            {
                if (token is null || expires <= time.GetUtcNow())
                    await Authenticate(ct);
                var delay = TimeSpan.FromMilliseconds(options.Value.RequestIntervalMs) - (time.GetUtcNow() - lastRequest);
                if (delay > TimeSpan.Zero)
                    await Task.Delay(delay, time, ct);
                using var req = new HttpRequestMessage(HttpMethod.Get, path);
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                using var res = await SendMeasured(req, ct);
                lastRequest = time.GetUtcNow();
                if (res.StatusCode == HttpStatusCode.Unauthorized && !renewed)
                {
                    token = null;
                    renewed = true;
                    continue;
                }
                if (res.StatusCode == HttpStatusCode.NoContent)
                    return null;
                if (res.StatusCode == HttpStatusCode.TooManyRequests)
                    throw Failure(res, time);
                if ((int)res.StatusCode >= 500 && attempt < 3)
                {
                    await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), time, ct);
                    continue;
                }
                if (!res.IsSuccessStatusCode)
                    throw Failure(res, time);
                return await res.Content.ReadAsByteArrayAsync(ct);
            }
            throw new GarminException(503, "Garmin is temporarily unavailable.");
        }
        finally
        {
            gate.Release();
        }
    }
}
