using System.Collections.Frozen;
using System.Text.Json;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace GarminAnalytics;

// Enum values are stored and sent as kebab-case strings (UnsupportedFormat is "unsupported-format"),
// the same names the JSON converter in Program.cs writes, so the database and API agree.
public static class KebabCaseEnum<T>
    where T : struct, Enum
{
    // In declaration order, which the check constraints and messages keep.
    private static readonly (T Value, string Name)[] Members = [.. Enum.GetValues<T>().Select(v => (v, JsonNamingPolicy.KebabCaseLower.ConvertName(v.ToString())))];
    private static readonly FrozenDictionary<T, string> Names = Members.ToFrozenDictionary(x => x.Value, x => x.Name);
    private static readonly FrozenDictionary<string, T> Values = Members.ToFrozenDictionary(x => x.Name, x => x.Value);

    public static IReadOnlyList<string> All { get; } = [.. Members.Select(x => x.Name)];
    public static string Name(T value) => Names.TryGetValue(value, out var name) ? name : throw new ArgumentOutOfRangeException(nameof(value), value, $"Undefined {typeof(T).Name} value.");
    public static T Parse(string name) => TryParse(name, out var value) ? value : throw new FormatException($"Unknown {typeof(T).Name} value.");
    public static bool TryParse(string name, out T value) => Values.TryGetValue(name, out value);
    // "Bucket must be day, week, or month."
    public static string Expected => $"{typeof(T).Name} must be {string.Join(", ", All.SkipLast(1))}{(All.Count > 2 ? "," : "")} or {All[^1]}.";
    // SQL for a check constraint that limits a column to the defined names.
    public static string Check(string column) => $"\"{column}\" IN ({string.Join(", ", All.Select(x => $"'{x}'"))})";
}

public sealed class KebabCaseEnumConverter<T>() : ValueConverter<T, string>(v => KebabCaseEnum<T>.Name(v), s => KebabCaseEnum<T>.Parse(s))
    where T : struct, Enum;
