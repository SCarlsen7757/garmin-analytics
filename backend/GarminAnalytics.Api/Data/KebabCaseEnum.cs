using System.Text.Json;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace GarminAnalytics;

// Enum values are stored and sent as kebab-case strings (UnsupportedFormat is "unsupported-format"),
// the same names the JSON converter in Program.cs writes, so the database and API agree.
public static class KebabCaseEnum<T>
    where T : struct, Enum
{
    private static readonly Dictionary<T, string> Names = Enum.GetValues<T>().ToDictionary(v => v, v => JsonNamingPolicy.KebabCaseLower.ConvertName(v.ToString()));
    private static readonly Dictionary<string, T> Values = Names.ToDictionary(x => x.Value, x => x.Key);

    public static IEnumerable<string> All => Names.Values;
    public static string Name(T value) => Names.TryGetValue(value, out var name) ? name : throw new ArgumentOutOfRangeException(nameof(value), value, $"Undefined {typeof(T).Name} value.");
    public static T Parse(string name) => TryParse(name, out var value) ? value : throw new FormatException($"Unknown {typeof(T).Name} value.");
    public static bool TryParse(string name, out T value) => Values.TryGetValue(name, out value);
    // "Bucket must be day, week, or month."
    public static string Expected => $"{typeof(T).Name} must be {string.Join(", ", Names.Values.SkipLast(1))}{(Names.Count > 2 ? "," : "")} or {Names.Values.Last()}.";
    // SQL for a check constraint that limits a column to the defined names.
    public static string Check(string column) => $"\"{column}\" IN ({string.Join(", ", All.Select(x => $"'{x}'"))})";
}

public sealed class KebabCaseEnumConverter<T>() : ValueConverter<T, string>(v => KebabCaseEnum<T>.Name(v), s => KebabCaseEnum<T>.Parse(s))
    where T : struct, Enum;
