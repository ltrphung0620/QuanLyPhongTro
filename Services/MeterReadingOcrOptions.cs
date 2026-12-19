namespace NhaTro.Services;

public sealed class MeterReadingOcrOptions
{
    public const string Section = "MeterReadingOcr";

    public bool Enabled { get; set; } = true;
    public string? BaseUrl { get; set; }
    public string? ApiKey { get; set; }
    public string Model { get; set; } = "cx/gpt-6-luna";
    public string ApiMode { get; set; } = "responses";
    public int TimeoutSeconds { get; set; } = 30;
    public int MaxRetries { get; set; } = 3;
}
