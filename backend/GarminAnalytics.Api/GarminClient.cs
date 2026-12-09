using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace GarminAnalytics;

public sealed class GarminException(int status, string message, TimeSpan? retryAfter = null) : Exception(message)
{
    public int Status { get; } = status;
    public TimeSpan? RetryAfter { get; } = retryAfter;
}
public interface IGarminClient
{
    Task<JsonElement?> Json(string path, CancellationToken ct);
    Task<byte[]?> Download(long id, CancellationToken ct);
}
public sealed class GarminClient(HttpClient http, IConfiguration config, TimeProvider time, SystemTelemetry? telemetry = null) : IGarminClient
{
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
        var watch = System.Diagnostics.Stopwatch.StartNew();
        try
        {
            var response = await http.SendAsync(request, ct);
            telemetry?.Request(watch.Elapsed.TotalMilliseconds, (int)response.StatusCode, response.Content.Headers.ContentLength ?? 0);
            return response;
        }
        catch
        {
            telemetry?.Request(watch.Elapsed.TotalMilliseconds, 0, 0);
            throw;
        }
    }
    private async Task Authenticate(CancellationToken ct)
    {
        var key = config["GARMIN_API_KEY"];
        if (string.IsNullOrWhiteSpace(key))
            throw new GarminException(401, "Set GARMIN_API_KEY on the backend to connect Garmin.");
        using var req = new HttpRequestMessage(HttpMethod.Post, "/personalapitoken-service/personal-api/personal-api-key/token");
        req.Headers.Authorization = new("ApiKey", key);
        using var res = await SendMeasured(req, ct);
        if (!res.IsSuccessStatusCode)
            throw Failure(res, "Garmin authentication failed. Check or replace the API key.");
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
    private static GarminException Failure(HttpResponseMessage res, string? message = null) => new((int)res.StatusCode,
        message ?? $"Garmin returned HTTP {(int)res.StatusCode}. Existing data is still available.",
        res.Headers.RetryAfter?.Delta ?? (res.Headers.RetryAfter?.Date is { } date ? date - DateTimeOffset.UtcNow : null));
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
                var delay = TimeSpan.FromMilliseconds(config.GetValue("Garmin:RequestIntervalMs", 350)) - (time.GetUtcNow() - lastRequest);
                if (delay > TimeSpan.Zero)
                    await Task.Delay(delay, ct);
                using var req = new HttpRequestMessage(HttpMethod.Get, path);
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                using var res = await SendMeasured(req, ct);
                lastRequest = time.GetUtcNow();
                if (res.StatusCode == HttpStatusCode.Unauthorized && !renewed)
                {
                    token = null;
                    renewed = true;
                    telemetry?.Retry();
                    continue;
                }
                if (res.StatusCode == HttpStatusCode.NoContent)
                    return null;
                if (res.StatusCode == HttpStatusCode.TooManyRequests)
                    throw Failure(res);
                if ((int)res.StatusCode >= 500 && attempt < 3)
                {
                    telemetry?.Retry();
                    await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), ct);
                    continue;
                }
                if (!res.IsSuccessStatusCode)
                    throw Failure(res);
                var bytes = await res.Content.ReadAsByteArrayAsync(ct);
                if (bytes.Length > 50_000_000)
                    throw new GarminException(422, "Activity file exceeds the supported 50 MB size.");
                return bytes;
            }
            throw new GarminException(503, "Garmin is temporarily unavailable.");
        }
        finally
        {
            gate.Release();
        }
    }
}
public static class JsonFields
{
    public static JsonElement Field(this JsonElement e, params string[] path)
    {
        foreach (var p in path)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(p, out e))
                return default;
        }
        return e;
    }
    public static string? Text(this JsonElement e, params string[] path)
    {
        var v = e.Field(path);
        return v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    }
    public static double? Number(this JsonElement e, params string[] path)
    {
        var v = e.Field(path);
        return v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n) && double.IsFinite(n) && n >= 0 ? n : null;
    }
    public static IEnumerable<JsonElement> Rows(this JsonElement e) => e.ValueKind == JsonValueKind.Array ? e.EnumerateArray() : [];
    public static DateTimeOffset? Timestamp(this JsonElement e, string field)
    {
        var v = e.Field(field);
        if (v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var ms))
            return DateTimeOffset.FromUnixTimeMilliseconds(ms);
        return v.ValueKind == JsonValueKind.String && DateTimeOffset.TryParse(v.GetString(), System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeUniversal, out var d) ? d.ToUniversalTime() : null;
    }
}
