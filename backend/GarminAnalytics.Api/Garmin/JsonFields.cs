using System.Text.Json;

namespace GarminAnalytics;

public static class JsonFields
{
    public static JsonElement Field(this JsonElement e, params ReadOnlySpan<string> path)
    {
        foreach (var p in path)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(p, out e))
                return default;
        }
        return e;
    }
    public static string? Text(this JsonElement e, params ReadOnlySpan<string> path)
    {
        var v = e.Field(path);
        return v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    }
    public static double? Number(this JsonElement e, params ReadOnlySpan<string> path)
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
