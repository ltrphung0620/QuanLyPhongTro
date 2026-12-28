using Microsoft.AspNetCore.Mvc;
using Moq;
using NhaTro.Controllers;
using NhaTro.Dtos.Invoices;
using NhaTro.Interfaces.Repositories;
using NhaTro.Interfaces.Services;
using NhaTro.Models;
using NhaTro.Services;

namespace NhaTro.Tests;

public class InvoiceDisplayTests
{
    private static readonly DateOnly Month = new(2026, 12, 1);
    private readonly Mock<IInvoiceRepository> _invoices = new();
    private readonly Mock<IPaymentTransactionRepository> _payments = new();

    private ReportService Reports() => new(_invoices.Object, _payments.Object,
        Mock.Of<ITransactionRepository>(), Mock.Of<IContractRepository>());

    [Fact]
    public async Task PaymentStatusIncludesActualCollectionsAndFinalInvoicesButNotReplacements()
    {
        _invoices.Setup(r => r.GetAllAsync(null, Month, null)).ReturnsAsync(new List<Invoice>
        {
            new() { InvoiceId = 1, TotalAmount = 3_248_000, Status = "paid", PaidAmount = 3_238_000 },
            new() { InvoiceId = 2, TotalAmount = 1_000_000, InvoiceType = "final" },
            new() { InvoiceId = 3, ReplacedByInvoiceId = 1 }
        });
        var rows = await Reports().GetPaymentStatusAsync(Month);
        Assert.Equal(2, rows.Count);
        Assert.Equal(3_238_000m, rows.Single(i => i.InvoiceId == 1).PaidAmount);
        Assert.Equal("final", rows.Single(i => i.InvoiceId == 2).InvoiceType);
    }

    [Fact]
    public async Task LedgerCountsPartialReceiptsOnceAndPreservesLegacyPaidInvoices()
    {
        var transfer = new Invoice { InvoiceId = 3, Status = "paid", BillingMonth = Month,
            PaymentMethod = "Tiền mặt", TotalAmount = 800_000, PaidAmount = 800_000 };
        _invoices.Setup(r => r.GetAllAsync(null, null, "paid")).ReturnsAsync(new List<Invoice>
        {
            new() { InvoiceId = 1, Status = "paid", BillingMonth = Month, PaymentMethod = "Tiền mặt",
                TotalAmount = 3_248_000, PaidAmount = 3_238_000 },
            new() { InvoiceId = 2, Status = "paid", BillingMonth = Month, PaymentMethod = "Tiền mặt",
                TotalAmount = 1_500_000, DebtAmount = 300_000, DepositDebtAmount = 200_000 },
            transfer
        });
        _payments.Setup(r => r.GetAllAsync("paid")).ReturnsAsync(new List<PaymentTransaction>
        {
            new() { PaymentTransactionId = 4, ProcessStatus = "paid", TransferType = "in",
                TransferAmount = 800_000, MatchedInvoice = transfer, MatchedInvoiceId = 3,
                TransactionDate = new DateTime(2026, 12, 14) }
        });
        var ledger = await Reports().GetSalesLedgerAsync(Month, Month);
        Assert.Equal(3, ledger.Rows.Count);
        Assert.Equal(5_038_000m, ledger.TotalAmount);
    }

    [Fact]
    public async Task BankPaymentUsesVietnamesePaymentMethodAndOnlyCarriesTheShortfall()
    {
        var current = new Invoice { InvoiceId = 1, TotalAmount = 3_248_000, ContractId = 1, BillingMonth = Month };
        var next = new Invoice { ContractId = 1, BillingMonth = Month.AddMonths(1), DebtAmount = current.TotalAmount };
        _invoices.Setup(r => r.GetByIdAsync(1)).ReturnsAsync(current);
        _invoices.Setup(r => r.GetByContractAndMonthAsync(1, Month.AddMonths(1))).ReturnsAsync(next);
        var service = new InvoiceService(_invoices.Object, Mock.Of<IContractRepository>(),
            Mock.Of<IMeterReadingRepository>(), Mock.Of<IRoomRepository>(), Mock.Of<ITransactionRepository>(),
            Mock.Of<IPricingSettingsService>());
        await service.MarkPaidAsync(1, new MarkInvoicePaidDto { Amount = 3_238_000, PaymentMethod = "Chuyển khoản" });
        Assert.Equal("Chuyển khoản", current.PaymentMethod);
        Assert.Equal(10_000m, next.DebtAmount);
    }

    [Fact]
    public async Task DownloadFilterDistinguishesShortfallsFromFullyPaidInvoices()
    {
        var service = new Mock<IInvoiceService>();
        var pdf = new Mock<IInvoicePdfService>();
        service.Setup(s => s.GetAllAsync(null, Month, null)).ReturnsAsync(new List<InvoiceDto>
        {
            new() { InvoiceId = 1, Status = "paid", RoomCode = "DM104", TotalAmount = 3_248_000, PaidAmount = 3_238_000 },
            new() { InvoiceId = 2, Status = "paid", RoomCode = "DM101", TotalAmount = 3_000_000 },
            new() { InvoiceId = 3, Status = "paid", RoomCode = "DM201", TotalAmount = 2_000_000, PaidAmount = 1_900_000 }
        });
        pdf.Setup(p => p.GenerateInvoiceImagesAsync(It.IsAny<InvoiceDto>())).ReturnsAsync(Array.Empty<byte[]>());
        var controller = new InvoicesController(service.Object, pdf.Object, Mock.Of<IRealtimeService>(),
            Mock.Of<ITenantInvoiceNotificationService>(), null!);
        Assert.IsType<FileContentResult>(await controller.DownloadImagesZip(Month, collection: "partial", search: "dm1"));
        pdf.Verify(p => p.GenerateInvoiceImagesAsync(It.Is<InvoiceDto>(i => i.InvoiceId == 1)), Times.Once);
        pdf.VerifyNoOtherCalls();
    }
}
