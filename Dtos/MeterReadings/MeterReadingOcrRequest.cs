namespace NhaTro.Dtos.MeterReadings;

public sealed class MeterReadingOcrRequest
{
    public IFormFile? Image { get; set; }
    public string? ImageId { get; set; }
    public int? RoomId { get; set; }
    public DateOnly? BillingMonth { get; set; }
    public int? MeterReadingId { get; set; }
    public int? PreviousReading { get; set; }
}
