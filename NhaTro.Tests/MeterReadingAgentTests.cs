using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NhaTro.Services;
using SkiaSharp;

namespace NhaTro.Tests;

public sealed class MeterReadingAgentTests
{
    [Theory]
    [InlineData("responses", "input_image", "response")]
    [InlineData("chat-completions", "image_url", "chat")]
    public async Task SendsImageAndSchemaAndPreservesRepeatedDecimalDigit(string mode, string imageType, string shape)
    {
        var observation = new { displayDigits = "072833", decimalPlaces = 1, unit = "kWh", registerCode = (string?)null, ambiguous = false };
        var inner = JsonSerializer.Serialize(observation);
        using var handler = new RouterHandler(async (request, token) =>
        {
            Assert.Equal("Bearer test-key", request.Headers.Authorization!.ToString());
            Assert.Equal(mode == "responses" ? "/v1/responses" : "/v1/chat/completions", request.RequestUri!.AbsolutePath);
            var requestBody = await request.Content!.ReadAsStringAsync(token);
            Assert.Contains("\"type\":\"" + imageType + "\"", requestBody);
            Assert.Contains("data:image/jpeg;base64,AQID", requestBody);
            Assert.Contains("\"strict\":true", requestBody);
            return shape == "response"
                ? Complete(inner)
                : Json(new { choices = new[] { new { message = new { content = inner } } } });
        });
        using var http = new HttpClient(handler);
        var result = await NewAgent(http, mode).ReadAsync([1, 2, 3], 7000, TimeSpan.Zero, default);

        Assert.Equal("suggested", result.Status);
        Assert.Equal("07283", result.RawDigits);
        Assert.Equal(7283, result.Reading);
        Assert.Equal("3", result.DecimalDigitExcluded);
        Assert.Equal(1, handler.Count);
    }

    [Fact]
    public async Task MissingSettingsKeepManualEntryAvailableWithoutCallingRouter()
    {
        using var handler = new RouterHandler((_, _) => throw new InvalidOperationException("Unexpected HTTP request."));
        using var http = new HttpClient(handler);
        var agent = new MeterReadingAgent(http, Options.Create(new MeterReadingOcrOptions()), NullLogger<MeterReadingAgent>.Instance);

        var result = await agent.ReadAsync([1], null, TimeSpan.Zero, default);

        Assert.Equal("not_configured", result.Status);
        Assert.True(result.RequiresManualConfirmation);
        Assert.Equal("not_configured", await agent.CheckRouteAsync(default));
        Assert.Equal(0, handler.Count);
    }

    [Fact]
    public async Task RetriesAtMostThreeTimesEvenIfConfiguredHigher()
    {
        using var handler = new RouterHandler((_, _) =>
        {
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests);
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromMilliseconds(5));
            return Task.FromResult(response);
        });
        using var http = new HttpClient(handler);
        var result = await NewAgent(http, retries: 9).ReadAsync([1], null, TimeSpan.Zero, default);

        Assert.Equal("upstream_unavailable", result.Status);
        Assert.Equal(4, handler.Count);
    }

    [Fact]
    public async Task DeadlineIncludesTimeAlreadySpentPreparingImage()
    {
        using var handler = new RouterHandler(async (_, token) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(10), token);
            throw new InvalidOperationException("The HTTP cancellation token should have fired.");
        });
        using var http = new HttpClient(handler);
        var result = await NewAgent(http).ReadAsync([1], null, TimeSpan.FromSeconds(29.8), default);

        Assert.Equal("timeout", result.Status);
        Assert.InRange(handler.Count, 0, 1);
    }

    [Fact]
    public async Task ReReadsCroppedRegisterWithinTheSameCallBudgetAndFlagsDisagreement()
    {
        using var bitmap = new SKBitmap(240, 200);
        bitmap.Erase(SKColors.Gray);
        using var source = bitmap.Encode(SKEncodedImageFormat.Jpeg, 95);
        var seenWidths = new List<int>();
        using var handler = new RouterHandler(async (request, token) =>
        {
            using var payload = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(token));
            var imageUrl = payload.RootElement.GetProperty("input")[0].GetProperty("content")[0].GetProperty("image_url").GetString()!;
            using var received = SKBitmap.Decode(Convert.FromBase64String(imageUrl[(imageUrl.IndexOf(',') + 1)..]));
            seenWidths.Add(received.Width);
            return Complete(JsonSerializer.Serialize(new
            {
                displayDigits = seenWidths.Count == 1 ? "7283" : "7288", decimalPlaces = 0, unit = "kWh",
                registerBox = new[] { 250, 300, 750, 500 }, ambiguous = seenWidths.Count == 1
            }));
        });
        using var http = new HttpClient(handler);
        var result = await NewAgent(http).ReadAsync(source.ToArray(), null, TimeSpan.Zero, default);

        Assert.Equal(2, handler.Count);
        Assert.Equal(240, seenWidths[0]);
        Assert.InRange(seenWidths[1], 100, 200);
        Assert.Equal("review", result.Status);
        Assert.True(result.RequiresManualConfirmation);
    }

    [Theory]
    [InlineData("7283", 0, false, 8000, "review", 7283)]
    [InlineData("72830", 0, true, 8000, "review", 72830)]
    [InlineData("72830", null, false, 0, "review", null)]
    [InlineData(null, null, true, 0, "retake", null)]
    public async Task DoesNotGuessDigitsOrAdjustThemToHistory(string? digits, int? decimals, bool ambiguous,
        int previous, string status, int? reading)
    {
        var observation = JsonSerializer.Serialize(new { displayDigits = digits, decimalPlaces = decimals, unit = "kWh", ambiguous });
        using var handler = new RouterHandler((_, _) => Task.FromResult(Complete(observation)));
        using var http = new HttpClient(handler);
        var result = await NewAgent(http).ReadAsync([1], previous, TimeSpan.Zero, default);

        Assert.Equal(status, result.Status);
        Assert.Equal(reading, result.Reading);
        Assert.True(result.RequiresManualConfirmation);
    }

    [Fact]
    public async Task RouteCheckUsesModelsEndpointWithoutAnImage()
    {
        using var handler = new RouterHandler((request, _) =>
        {
            Assert.Equal(HttpMethod.Get, request.Method);
            Assert.Equal("/v1/models", request.RequestUri!.AbsolutePath);
            Assert.Null(request.Content);
            return Task.FromResult(Json(new { data = new[] { new { id = "cx/gpt-6-luna" } } }));
        });
        using var http = new HttpClient(handler);

        Assert.Equal("model_listed", await NewAgent(http).CheckRouteAsync(default));
    }

    private static MeterReadingAgent NewAgent(HttpClient http, string mode = "responses", int retries = 3) => new(http,
        Options.Create(new MeterReadingOcrOptions { BaseUrl = "http://router.test/v1", ApiKey = "test-key", ApiMode = mode, MaxRetries = retries }),
        NullLogger<MeterReadingAgent>.Instance);

    private static HttpResponseMessage Complete(string text) => Json(new
    {
        status = "completed",
        output = new[] { new { content = new[] { new { type = "output_text", text } } } }
    });

    private static HttpResponseMessage Json(object content) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(JsonSerializer.Serialize(content), Encoding.UTF8, "application/json")
    };

    private sealed class RouterHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        public int Count { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Count++;
            return send(request, cancellationToken);
        }
    }
}
