using Microsoft.Extensions.Options;

namespace GarminAnalytics;

// Route outline settings. ROUTE_TRIM_METERS sets how much of each end of a route is left out, and the radius around
// the start and end that no drawn part of the route may enter.
public sealed class RouteShapeOptions
{
    public const string TrimVariable = "ROUTE_TRIM_METERS";
    public const int DefaultTrimMeters = 250;
    public const int MinTrimMeters = 100;
    public const int MaxTrimMeters = 2000;

    public string? Trim { get; set; }
    public int TrimMeters => int.TryParse(Trim, out var meters) ? meters : DefaultTrimMeters;
}

public sealed class RouteShapeOptionsValidator : IValidateOptions<RouteShapeOptions>
{
    public ValidateOptionsResult Validate(string? name, RouteShapeOptions options) =>
        string.IsNullOrWhiteSpace(options.Trim) || int.TryParse(options.Trim, out var meters) && meters is >= RouteShapeOptions.MinTrimMeters and <= RouteShapeOptions.MaxTrimMeters
            ? ValidateOptionsResult.Success
            : ValidateOptionsResult.Fail($"{RouteShapeOptions.TrimVariable} '{options.Trim}' must be a whole number of metres from {RouteShapeOptions.MinTrimMeters} to {RouteShapeOptions.MaxTrimMeters}.");
}
