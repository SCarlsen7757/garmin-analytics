using System.Text.Json.Nodes;
using Microsoft.AspNetCore.OpenApi;

namespace GarminAnalytics;

// Binds an enum from the query string by its kebab-case name (bucket=week), matching the JSON contract.
// Minimal APIs parse enum parameters by their case-sensitive C# names, which would require bucket=Week.
public readonly record struct QueryEnum<T>(T Value)
    where T : struct, Enum
{
    public static bool TryParse(string? value, out QueryEnum<T> result)
    {
        // A name outside the enum is a client error with a message that lists the accepted names.
        result = new(value is not null && KebabCaseEnum<T>.TryParse(value, out var parsed) ? parsed : throw new RequestValidationException(KebabCaseEnum<T>.Expected));
        return true;
    }
}

// Describes QueryEnum<T> parameters in OpenAPI as the enum's names, so generated clients get the same union as in responses.
public static class QueryEnumSchemas
{
    public static OpenApiOptions AddQueryEnumSchemas(this OpenApiOptions options) => options.AddSchemaTransformer((schema, context, _) =>
    {
        var type = context.ParameterDescription?.Type ?? context.JsonTypeInfo.Type;
        type = Nullable.GetUnderlyingType(type) ?? type;
        if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(QueryEnum<>))
        {
            var names = (IEnumerable<string>)typeof(KebabCaseEnum<>).MakeGenericType(type.GetGenericArguments()).GetProperty(nameof(KebabCaseEnum<>.All))!.GetValue(null)!;
            schema.Type = Microsoft.OpenApi.JsonSchemaType.String;
            schema.Format = null;
            schema.Enum = [.. names.Select(x => (JsonNode)JsonValue.Create(x))];
        }
        return Task.CompletedTask;
    });
}
