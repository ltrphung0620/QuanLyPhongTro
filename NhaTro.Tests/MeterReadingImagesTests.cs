using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using NhaTro.Controllers;
using NhaTro.Dtos.MeterReadings;
using NhaTro.Dtos.Pricing;
using NhaTro.Interfaces.Repositories;
using NhaTro.Interfaces.Services;
using NhaTro.Models;
using NhaTro.Services;
using SkiaSharp;

namespace NhaTro.Tests;

public sealed class MeterReadingImagesTests : IDisposable
{
    private readonly string _root = Directory.CreateTempSubdirectory("nhatro-meter-images-").FullName;

    [Fact]
    public async Task OcrImageCanBeSavedWithManualReadingAndRetrievedByItsRoomAndPeriodRecord()
    {
        var environment = Environment();
        var images = new MeterReadingImages(environment, new EphemeralDataProtectionProvider(), NullLogger<MeterReadingImages>.Instance);
        var month = new DateOnly(2026, 12, 1);
        var room = new Room { RoomId = 10, RoomCode = "A1", OrganizationId = 7 };
        var contract = new Contract { ContractId = 13, RoomId = 10, OrganizationId = 7, Room = room, Status = "active", StartDate = month };
        var rooms = new Mock<IRoomRepository>();
        rooms.Setup(repo => repo.GetByIdAsync(room.RoomId)).ReturnsAsync(room);
        var contracts = new Mock<IContractRepository>();
        contracts.Setup(repo => repo.GetActiveByRoomIdAsync(room.RoomId)).ReturnsAsync(contract);
        var user = new Mock<ICurrentUserService>();
        user.SetupGet(service => service.UserId).Returns(55);
        var pricing = new Mock<IPricingSettingsService>();
        pricing.Setup(service => service.GetAsync()).ReturnsAsync(new PricingSettingsDto { ElectricityUnitPrice = 3500 });

        MeterReading? stored = null;
        var meters = new Mock<IMeterReadingRepository>();
        meters.Setup(repo => repo.GetByContractAndMonthAsync(contract.ContractId, month)).ReturnsAsync(() => stored);
        meters.Setup(repo => repo.GetByIdAsync(42)).ReturnsAsync(() => stored);
        meters.Setup(repo => repo.GetLatestBeforeDateAsync(room.RoomId, new DateOnly(2026, 12, 31)))
            .ReturnsAsync(new MeterReading { CurrentReading = 1527 });
        meters.Setup(repo => repo.AddAsync(It.IsAny<MeterReading>())).Callback<MeterReading>(reading =>
        {
            reading.MeterReadingId = 42;
            stored = reading;
        }).Returns(Task.CompletedTask);
        meters.Setup(repo => repo.SaveChangesAsync()).ReturnsAsync(true);

        var service = new MeterReadingService(meters.Object, contracts.Object, rooms.Object,
            Mock.Of<IInvoiceRepository>(), environment, images, user.Object, pricing.Object);
        using var bitmap = new SKBitmap(32, 16);
        bitmap.Erase(SKColors.DarkSlateGray);
        using var encoded = bitmap.Encode(SKEncodedImageFormat.Png, 100);
        var original = encoded.ToArray();
        using var stream = new MemoryStream(original);
        var image = new FormFile(stream, 0, stream.Length, "image", "A1.png");

        var prepared = await service.PrepareOcrAsync(new MeterReadingOcrRequest
        {
            Image = image, RoomId = room.RoomId, BillingMonth = month, PreviousReading = 0
        }, default);
        Assert.Equal(1527, prepared.Previous);
        var imageId = Assert.IsType<string>(prepared.ImageId);
        Assert.Throws<ArgumentException>(() => images.ValidateDraft(imageId, 8, 55, 10, month));
        Assert.Throws<ArgumentException>(() => images.ValidateDraft(imageId, 7, 55, 11, month));
        Assert.Throws<ArgumentException>(() => images.ValidateDraft(imageId, 7, 55, 10, month.AddMonths(1)));

        var dto = new CreateMeterReadingDto { RoomId = room.RoomId, ContractId = contract.ContractId, BillingMonth = month,
            CurrentReading = 1543, ImageId = imageId };
        var reading = await service.CreateAsync(dto);
        var retry = await service.CreateAsync(dto);
        Assert.Equal(42, reading.MeterReadingId);
        Assert.Equal(reading.MeterReadingId, retry.MeterReadingId);
        Assert.Equal("A1", reading.RoomCode);
        Assert.Equal(new DateOnly(2026, 12, 31), reading.BillingMonth);
        Assert.Equal(16, reading.ConsumedUnits);
        meters.Verify(repo => repo.AddAsync(It.IsAny<MeterReading>()), Times.Once);

        var controller = new MeterReadingsController(service, null!)
        {
            ControllerContext = new Microsoft.AspNetCore.Mvc.ControllerContext { HttpContext = new DefaultHttpContext() }
        };
        var response = Assert.IsType<Microsoft.AspNetCore.Mvc.PhysicalFileResult>(await controller.GetImage(42));
        Assert.Equal("image/png", response.ContentType);
        Assert.Equal(original, await File.ReadAllBytesAsync(response.FileName));
        Assert.IsType<Microsoft.AspNetCore.Mvc.NotFoundResult>(await controller.GetImage(43));
    }

    [Fact]
    public void ResolverUsesTheProtectedRouteForLegacyFilesAndRejectsUnexpectedPaths()
    {
        var environment = Environment();
        var directory = Path.Combine(environment.WebRootPath, "uploads", "meter-readings");
        Directory.CreateDirectory(directory);
        var image = Path.Combine(directory, "legacy.jpg");
        File.WriteAllBytes(image, [1, 2, 3]);
        Assert.Equal(image, MeterReadingImages.Resolve(environment, "uploads/meter-readings/legacy.jpg")?.FullPath);
        Assert.Null(MeterReadingImages.Resolve(environment, "uploads/meter-readings/../legacy.jpg"));
        Assert.Null(MeterReadingImages.Resolve(environment, "uploads/meter-readings/not-there.jpg"));
    }

    private IWebHostEnvironment Environment()
    {
        var environment = new Mock<IWebHostEnvironment>();
        environment.SetupGet(value => value.ContentRootPath).Returns(_root);
        environment.SetupGet(value => value.WebRootPath).Returns(Path.Combine(_root, "wwwroot"));
        return environment.Object;
    }

    public void Dispose() => Directory.Delete(_root, recursive: true);
}
