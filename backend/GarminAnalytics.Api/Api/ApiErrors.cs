using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace GarminAnalytics;

// Thrown for a request the client can correct; its message is safe to return.
public sealed class RequestValidationException(string message) : Exception(message);

// Turns exceptions into RFC 9457 problem details. Only validation messages reach the client;
// anything else is logged by type and answered with a generic 500.
public sealed class ApiExceptionHandler(IProblemDetailsService problems, ILogger<ApiExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        if (exception is OperationCanceledException && context.RequestAborted.IsCancellationRequested)
            return true;
        // Binding failures (BadHttpRequestException) carry their own status and a message about the request only.
        var status = exception switch
        {
            RequestValidationException => StatusCodes.Status400BadRequest,
            BadHttpRequestException bad => bad.StatusCode,
            _ => StatusCodes.Status500InternalServerError,
        };
        var invalid = status < 500;
        if (!invalid)
            logger.LogError("Request failed with {ExceptionType}.", exception.GetType().Name);
        context.Response.StatusCode = status;
        return await problems.TryWriteAsync(new()
        {
            HttpContext = context,
            Exception = exception,
            ProblemDetails = new ProblemDetails
            {
                Status = context.Response.StatusCode,
                Title = invalid ? "Invalid request" : "Unexpected error",
                Detail = invalid ? exception.Message : "The request could not be completed.",
            },
        });
    }
}
