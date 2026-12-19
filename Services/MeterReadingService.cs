using NhaTro.Dtos.MeterReadings;
using NhaTro.Interfaces.Repositories;
using NhaTro.Interfaces.Services;
using NhaTro.Models;
using Microsoft.EntityFrameworkCore;
using NhaTro.Utils;

namespace NhaTro.Services
{
    public class MeterReadingService : IMeterReadingService
    {
        private readonly IMeterReadingRepository _meterRepo;
        private readonly IContractRepository _contractRepo;
        private readonly IRoomRepository _roomRepo;
        private readonly IInvoiceRepository _invoiceRepo;
        private readonly MeterReadingImages _images;
        private readonly ICurrentUserService _currentUser;
        private readonly IWebHostEnvironment _environment;
        private readonly IPricingSettingsService _pricingSettingsService;

        public MeterReadingService(
            IMeterReadingRepository meterRepo,
            IContractRepository contractRepo,
            IRoomRepository roomRepo,
            IInvoiceRepository invoiceRepo,
            IWebHostEnvironment environment,
            MeterReadingImages images,
            ICurrentUserService currentUser,
            IPricingSettingsService pricingSettingsService)
        {
            _meterRepo = meterRepo;
            _contractRepo = contractRepo;
            _roomRepo = roomRepo;
            _invoiceRepo = invoiceRepo;
            _environment = environment;
            _images = images;
            _currentUser = currentUser;
            _pricingSettingsService = pricingSettingsService;
        }

        public async Task<List<MeterReadingDto>> GetAllAsync(int? roomId = null, DateOnly? month = null)
        {
            var data = await _meterRepo.GetAllAsync(roomId, month);
            return data
                .Select(MapToDto)
                .OrderBy(x => RoomCodeSort.GetGroup(x.RoomCode))
                .ThenBy(x => RoomCodeSort.GetNumber(x.RoomCode))
                .ThenBy(x => x.RoomCode)
                .ThenByDescending(x => x.BillingMonth)
                .ToList();
        }

        public async Task<MeterReadingDto> CreateAsync(CreateMeterReadingDto dto)
        {
            var contract = await _contractRepo.GetActiveByRoomIdAsync(dto.RoomId);
            if (contract == null)
            {
                throw new InvalidOperationException("Hợp đồng không hợp lệ.");
            }

            if (dto.ContractId != contract.ContractId)
            {
                throw new InvalidOperationException("Lỗi.");
            }

            var normalizedBillingMonth = NormalizeMonth(dto.BillingMonth);
            EnsureContractCoversMonth(contract, normalizedBillingMonth);
            var draftFile = string.IsNullOrWhiteSpace(dto.ImageId) ? null
                : _images.ValidateDraft(dto.ImageId, contract.OrganizationId, _currentUser.UserId, dto.RoomId, normalizedBillingMonth);
            var imageReference = draftFile == null ? null : MeterReadingImages.Reference(draftFile);
            var existing = await _meterRepo.GetByContractAndMonthAsync(contract.ContractId, normalizedBillingMonth);
            if (existing != null)
            {
                if (imageReference != null && existing.MeterImagePath == imageReference && existing.CurrentReading == dto.CurrentReading)
                    return MapToDto(existing);
                throw new InvalidOperationException("Đã nhập điện cho tháng này.");
            }

            var last = await _meterRepo.GetLatestBeforeDateAsync(
                dto.RoomId,
                ResolveMonthlyReadingDate(normalizedBillingMonth));
            var previous = last?.CurrentReading ?? 0;

            if (dto.CurrentReading < previous)
            {
                throw new InvalidOperationException("Số điện mới không hợp lệ.");
            }

            var consumed = dto.CurrentReading - previous;
            var electricPrice = (await _pricingSettingsService.GetAsync()).ElectricityUnitPrice;
            var amount = consumed * electricPrice;

            var meter = new MeterReading
            {
                RoomId = contract.RoomId,
                ContractId = contract.ContractId,
                BillingMonth = ResolveMonthlyReadingDate(normalizedBillingMonth),
                PreviousReading = previous,
                CurrentReading = dto.CurrentReading,
                ConsumedUnits = consumed,
                UnitPrice = electricPrice,
                Amount = amount,
                CreatedAt = DateTime.UtcNow,
                Room = contract.Room,
                MeterImagePath = imageReference
            };

            if (draftFile != null) _images.PromoteDraft(draftFile);
            await _meterRepo.AddAsync(meter);
            try
            {
                await _meterRepo.SaveChangesAsync();
            }
            catch (DbUpdateException) when (imageReference != null)
            {
                var committed = await _meterRepo.GetByContractAndMonthAsync(contract.ContractId, normalizedBillingMonth);
                if (committed?.MeterImagePath == imageReference && committed.CurrentReading == dto.CurrentReading)
                    return MapToDto(committed);
                throw;
            }

            return MapToDto(meter);
        }

        public async Task<MeterReadingDto?> UploadImageAsync(int meterReadingId, IFormFile image, CancellationToken cancellationToken = default)
        {
            var meter = await _meterRepo.GetByIdAsync(meterReadingId);
            if (meter == null) return null;

            var upload = await MeterReadingImages.ReadUploadAsync(image, cancellationToken);
            var oldImage = meter.MeterImagePath;
            meter.MeterImagePath = await _images.SaveAsync(upload, cancellationToken);
            await _meterRepo.SaveChangesAsync();
            _images.Delete(oldImage);
            return MapToDto(meter);
        }

        public async Task<MeterReadingImages.StoredImage?> GetImageAsync(int meterReadingId)
        {
            var meter = await _meterRepo.GetByIdAsync(meterReadingId);
            return MeterReadingImages.Resolve(_environment, meter?.MeterImagePath);
        }

        public async Task<(byte[] Jpeg, string? ImageId, int? Previous)> PrepareOcrAsync(
            MeterReadingOcrRequest request, CancellationToken cancellationToken)
        {
            if (request.MeterReadingId.HasValue)
            {
                var meter = await _meterRepo.GetByIdAsync(request.MeterReadingId.Value);
                var stored = MeterReadingImages.Resolve(_environment, meter?.MeterImagePath);
                if (meter == null || stored == null) throw new ArgumentException("Không tìm thấy ảnh công tơ của bản ghi.");
                await using var stream = File.OpenRead(stored.FullPath);
                var image = new FormFile(stream, 0, stream.Length, "image", Path.GetFileName(stored.FullPath));
                var upload = await MeterReadingImages.ReadUploadAsync(image, cancellationToken);
                return (upload.OcrJpeg, null, meter.PreviousReading);
            }

            if (request.RoomId.HasValue != request.BillingMonth.HasValue)
                throw new ArgumentException("Vui lòng chọn cả phòng và kỳ ghi chỉ số điện.");

            if (!request.RoomId.HasValue)
            {
                if (request.Image == null) throw new ArgumentException("Vui lòng chọn ảnh công tơ điện.");
                var upload = await MeterReadingImages.ReadUploadAsync(request.Image, cancellationToken);
                return (upload.OcrJpeg, null, request.PreviousReading);
            }

            var room = await _roomRepo.GetByIdAsync(request.RoomId.Value)
                ?? throw new ArgumentException("Không tìm thấy phòng ghi chỉ số điện.");
            var month = NormalizeMonth(request.BillingMonth!.Value);
            if (month == default) throw new ArgumentException("Kỳ ghi chỉ số điện không hợp lệ.");
            var previous = (await _meterRepo.GetLatestBeforeDateAsync(room.RoomId, ResolveMonthlyReadingDate(month)))?.CurrentReading;
            if (!string.IsNullOrWhiteSpace(request.ImageId))
            {
                var fileName = _images.ValidateDraft(request.ImageId, room.OrganizationId, _currentUser.UserId, room.RoomId, month);
                var upload = await _images.ReadDraftAsync(fileName, cancellationToken);
                return (upload.OcrJpeg, request.ImageId, previous);
            }

            if (request.Image == null) throw new ArgumentException("Vui lòng chọn ảnh công tơ điện.");
            var newUpload = await MeterReadingImages.ReadUploadAsync(request.Image, cancellationToken);
            var imageId = await _images.StageAsync(newUpload, room.OrganizationId, _currentUser.UserId, room.RoomId, month, cancellationToken);
            return (newUpload.OcrJpeg, imageId, previous);
        }

        public async Task<MeterReadingPreviewDto> PreviewAsync(CreateMeterReadingDto dto)
        {
            var contract = await _contractRepo.GetActiveByRoomIdAsync(dto.RoomId);
            if (contract == null)
            {
                throw new InvalidOperationException("Hợp đồng không hợp lệ.");
            }

            if (dto.ContractId != contract.ContractId)
            {
                throw new InvalidOperationException("Hợp đồng ghi chỉ số không còn hiệu lực.");
            }

            var normalizedBillingMonth = NormalizeMonth(dto.BillingMonth);
            EnsureContractCoversMonth(contract, normalizedBillingMonth);
            var existing = await _meterRepo.GetByContractAndMonthAsync(contract.ContractId, normalizedBillingMonth);
            if (existing != null)
            {
                throw new InvalidOperationException("Đã có dữ liệu tháng này.");
            }

            var last = await _meterRepo.GetLatestBeforeDateAsync(
                dto.RoomId,
                ResolveMonthlyReadingDate(normalizedBillingMonth));
            var previous = last?.CurrentReading ?? 0;

            if (dto.CurrentReading < previous)
            {
                throw new InvalidOperationException("Số điện không hợp lệ.");
            }

            var consumed = dto.CurrentReading - previous;
            var electricPrice = (await _pricingSettingsService.GetAsync()).ElectricityUnitPrice;
            var amount = consumed * electricPrice;

            return new MeterReadingPreviewDto
            {
                RoomId = contract.RoomId,
                RoomCode = contract.Room?.RoomCode ?? string.Empty,
                ContractId = contract.ContractId,
                BillingMonth = normalizedBillingMonth,
                PreviousReading = previous,
                CurrentReading = dto.CurrentReading,
                ConsumedUnits = consumed,
                UnitPrice = electricPrice,
                Amount = amount
            };
        }

        public async Task<List<MeterReadingDto>> UpdateOriginalReadingAsync(UpdateOriginalMeterReadingDto dto)
        {
            if (string.IsNullOrWhiteSpace(dto.RoomCode))
                throw new ArgumentException("RoomCode không hợp lệ.");

            var room = await _roomRepo.GetByRoomCodeAsync(dto.RoomCode);
            if (room == null)
                throw new InvalidOperationException("Không tìm thấy phòng theo roomCode.");

            var billingMonth = NormalizeMonth(dto.BillingMonth);
            var readings = await _meterRepo.GetByRoomFromMonthAsync(room.RoomId, billingMonth);
            if (!readings.Any())
                throw new InvalidOperationException("Không tìm thấy chỉ số điện từ tháng cần sửa.");

            var monthReadings = readings
                .Where(x => SameMonth(x.BillingMonth, billingMonth))
                .OrderBy(x => x.BillingMonth)
                .ToList();

            var target = dto.MeterReadingId.HasValue
                ? monthReadings.FirstOrDefault(x => x.MeterReadingId == dto.MeterReadingId.Value)
                : monthReadings.OrderByDescending(x => x.BillingMonth).FirstOrDefault();
            if (target == null)
                throw new InvalidOperationException("Không tìm thấy chỉ số điện của tháng cần sửa.");

            var previousReading = await _meterRepo.GetLatestBeforeDateAsync(room.RoomId, target.BillingMonth);
            var runningPrevious = previousReading?.CurrentReading ?? 0;
            var electricPrice = (await _pricingSettingsService.GetAsync()).ElectricityUnitPrice;

            foreach (var reading in readings)
            {
                var desiredCurrentReading = reading.MeterReadingId == target.MeterReadingId
                    ? dto.CurrentReading
                    : reading.CurrentReading;

                if (desiredCurrentReading < runningPrevious)
                {
                    throw new InvalidOperationException(
                        $"Số điện tháng {reading.BillingMonth:yyyy-MM} không hợp lệ vì nhỏ hơn chỉ số tháng trước.");
                }

                reading.PreviousReading = runningPrevious;
                reading.CurrentReading = desiredCurrentReading;
                reading.ConsumedUnits = desiredCurrentReading - runningPrevious;
                reading.UnitPrice = electricPrice;
                reading.Amount = reading.ConsumedUnits * reading.UnitPrice;

                runningPrevious = desiredCurrentReading;
            }

            _meterRepo.UpdateRange(readings);
            await _meterRepo.SaveChangesAsync();

            if (target.ContractId.HasValue)
            {
                await SyncInvoiceElectricityAsync(target.ContractId.Value, billingMonth, target.Amount);
            }

            return readings.Select(MapToDto).ToList();
        }

        public async Task<DeleteMeterReadingsByEndedContractDto?> DeleteByEndedContractAsync(int contractId)
        {
            var contract = await _contractRepo.GetByIdAsync(contractId);
            if (contract == null)
            {
                return null;
            }

            if (!HasStatus(contract, "ended"))
            {
                throw new InvalidOperationException("Chỉ được xóa chỉ số điện của hợp đồng đã chấm dứt.");
            }

            var meterReadings = await _meterRepo.GetByContractIdAsync(contractId);
            var deletedCount = meterReadings.Count;

            if (deletedCount > 0)
            {
                _meterRepo.DeleteRange(meterReadings);
                await _meterRepo.SaveChangesAsync();
                foreach (var reading in meterReadings) _images.Delete(reading.MeterImagePath);
            }

            return new DeleteMeterReadingsByEndedContractDto
            {
                ContractId = contract.ContractId,
                RoomId = contract.RoomId,
                RoomCode = contract.Room?.RoomCode ?? string.Empty,
                DeletedCount = deletedCount
            };
        }

        public async Task<bool> DeleteAsync(int meterReadingId)
        {
            var target = await _meterRepo.GetByIdAsync(meterReadingId);
            if (target == null)
            {
                return false;
            }

            var month = NormalizeMonth(target.BillingMonth);
            var readings = await _meterRepo.GetByRoomFromMonthAsync(target.RoomId, month);
            var remainingReadings = readings
                .Where(x => x.MeterReadingId != meterReadingId)
                .OrderBy(x => x.BillingMonth)
                .ToList();

            var previousReading = await _meterRepo.GetLatestBeforeDateAsync(target.RoomId, target.BillingMonth);
            var runningPrevious = previousReading?.CurrentReading ?? 0;
            var changedReadings = new List<MeterReading>();

            foreach (var reading in remainingReadings)
            {
                if (reading.CurrentReading < runningPrevious)
                {
                    throw new InvalidOperationException(
                        $"Không thể xóa vì sẽ làm mốc {reading.BillingMonth:dd/MM/yyyy} nhỏ hơn chỉ số trước đó.");
                }

                if (reading.PreviousReading != runningPrevious || reading.ConsumedUnits != reading.CurrentReading - runningPrevious)
                {
                    reading.PreviousReading = runningPrevious;
                    reading.ConsumedUnits = reading.CurrentReading - runningPrevious;
                    reading.UnitPrice = reading.UnitPrice > 0
                        ? reading.UnitPrice
                        : (await _pricingSettingsService.GetAsync()).ElectricityUnitPrice;
                    reading.Amount = reading.ConsumedUnits * reading.UnitPrice;
                    changedReadings.Add(reading);
                }

                runningPrevious = reading.CurrentReading;
            }

            if (changedReadings.Count > 0)
            {
                _meterRepo.UpdateRange(changedReadings);
            }

            _meterRepo.Delete(target);
            await _meterRepo.SaveChangesAsync();
            _images.Delete(target.MeterImagePath);

            if (target.ContractId.HasValue)
            {
                await SyncInvoiceElectricityAsync(target.ContractId.Value, month, 0);
            }

            foreach (var reading in changedReadings)
            {
                if (reading.ContractId.HasValue)
                {
                    await SyncInvoiceElectricityAsync(reading.ContractId.Value, NormalizeMonth(reading.BillingMonth), reading.Amount);
                }
            }

            return true;
        }

        public async Task<List<MissingMeterDto>> GetMissingAsync(DateOnly month)
        {
            var activeContracts = await _contractRepo.GetAllAsync("active", null);
            var readings = await _meterRepo.GetAllAsync(null, month);

            var contractIdsWithReading = readings
                .Where(r => r.ContractId.HasValue)
                .Select(r => r.ContractId!.Value)
                .ToHashSet();

            var missingContracts = activeContracts
                .Where(c => ContractCoversMonth(c, NormalizeMonth(month)))
                .Where(c => !contractIdsWithReading.Contains(c.ContractId))
                .ToList();

            var results = new List<MissingMeterDto>();
            foreach (var c in missingContracts)
            {
                var last = await _meterRepo.GetLatestBeforeDateAsync(
                    c.RoomId,
                    ResolveMonthlyReadingDate(NormalizeMonth(month)));
                results.Add(new MissingMeterDto
                {
                    RoomId = c.RoomId,
                    RoomCode = c.Room?.RoomCode ?? string.Empty,
                    ContractId = c.ContractId,
                    PreviousReading = last?.CurrentReading ?? 0
                });
            }

            return results
                .OrderBy(x => RoomCodeSort.GetGroup(x.RoomCode))
                .ThenBy(x => RoomCodeSort.GetNumber(x.RoomCode))
                .ThenBy(x => x.RoomCode)
                .ToList();
        }

        private static DateOnly NormalizeMonth(DateOnly value)
        {
            return new DateOnly(value.Year, value.Month, 1);
        }

        private static DateOnly ResolveMonthlyReadingDate(DateOnly billingMonth)
        {
            return new DateOnly(billingMonth.Year, billingMonth.Month, 1)
                .AddMonths(1)
                .AddDays(-1);
        }

        private static bool SameMonth(DateOnly left, DateOnly right)
        {
            return left.Year == right.Year && left.Month == right.Month;
        }

        private static bool ContractCoversMonth(Contract contract, DateOnly billingMonth)
        {
            var monthStart = NormalizeMonth(billingMonth);
            var monthEnd = monthStart.AddMonths(1).AddDays(-1);
            return contract.StartDate <= monthEnd
                && (!contract.ActualEndDate.HasValue || contract.ActualEndDate.Value >= monthStart);
        }

        private static void EnsureContractCoversMonth(Contract contract, DateOnly billingMonth)
        {
            if (!ContractCoversMonth(contract, billingMonth))
            {
                throw new InvalidOperationException(
                    $"Hợp đồng không có hiệu lực trong tháng {billingMonth:MM/yyyy}.");
            }
        }

        private async Task SyncInvoiceElectricityAsync(int contractId, DateOnly billingMonth, decimal electricityAmount)
        {
            var invoice = await _invoiceRepo.GetByContractAndMonthAsync(contractId, billingMonth);
            if (invoice == null)
                return;

            invoice.ElectricityFee = electricityAmount;
            invoice.TotalAmount = invoice.RoomFee
                + invoice.ElectricityFee
                + invoice.WaterFee
                + invoice.TrashFee
                + invoice.ExtraFee
                + invoice.DebtAmount
                + invoice.DepositDebtAmount
                - invoice.DiscountAmount;

            if (invoice.TotalAmount < 0)
                invoice.TotalAmount = 0;

            invoice.UpdatedAt = DateTime.UtcNow;
            _invoiceRepo.Update(invoice);
            await _invoiceRepo.SaveChangesAsync();
        }

        private static bool HasStatus(Contract contract, string expectedStatus)
        {
            return string.Equals(contract.Status?.Trim(), expectedStatus, StringComparison.OrdinalIgnoreCase);
        }

        private static MeterReadingDto MapToDto(MeterReading m)
        {
            return new MeterReadingDto
            {
                MeterReadingId = m.MeterReadingId,
                RoomId = m.RoomId,
                RoomCode = m.Room?.RoomCode ?? m.Contract?.Room?.RoomCode ?? string.Empty,
                ContractId = m.ContractId,
                BillingMonth = m.BillingMonth,
                PreviousReading = m.PreviousReading,
                CurrentReading = m.CurrentReading,
                ConsumedUnits = m.ConsumedUnits,
                UnitPrice = m.UnitPrice,
                Amount = m.Amount,
                MeterImagePath = m.MeterImagePath,
                CreatedAt = m.CreatedAt
            };
        }

        public async Task<List<MeterReadingDto>> CreateBulkAsync(CreateMeterReadingBulkDto dto)
        {
            if (dto.Readings == null || !dto.Readings.Any())
            {
                return new List<MeterReadingDto>();
            }

            var normalizedBillingMonth = NormalizeMonth(dto.BillingMonth);
            var results = new List<MeterReading>();

            foreach (var item in dto.Readings)
            {
                var contract = await _contractRepo.GetActiveByRoomIdAsync(item.RoomId);
                if (contract == null)
                {
                    throw new InvalidOperationException($"Hợp đồng không hợp lệ cho phòng ID {item.RoomId}.");
                }

                if (item.ContractId != contract.ContractId)
                {
                    throw new InvalidOperationException($"Lỗi hợp đồng không khớp cho phòng {contract.Room?.RoomCode ?? item.RoomId.ToString()}.");
                }

                EnsureContractCoversMonth(contract, normalizedBillingMonth);

                var existing = await _meterRepo.GetByContractAndMonthAsync(contract.ContractId, normalizedBillingMonth);
                if (existing != null)
                {
                    throw new InvalidOperationException($"Phòng {contract.Room?.RoomCode ?? item.RoomId.ToString()} đã có chỉ số điện cho tháng này.");
                }

                var last = await _meterRepo.GetLatestBeforeDateAsync(
                    item.RoomId,
                    ResolveMonthlyReadingDate(normalizedBillingMonth));
                var previous = last?.CurrentReading ?? 0;

                if (item.CurrentReading < previous)
                {
                    throw new InvalidOperationException($"Số điện mới cho phòng {contract.Room?.RoomCode ?? item.RoomId.ToString()} không hợp lệ (phải >= {previous}).");
                }

                var consumed = item.CurrentReading - previous;
                var electricPrice = (await _pricingSettingsService.GetAsync()).ElectricityUnitPrice;
                var amount = consumed * electricPrice;

                var meter = new MeterReading
                {
                    RoomId = contract.RoomId,
                    ContractId = contract.ContractId,
                    BillingMonth = ResolveMonthlyReadingDate(normalizedBillingMonth),
                    PreviousReading = previous,
                    CurrentReading = item.CurrentReading,
                    ConsumedUnits = consumed,
                    UnitPrice = electricPrice,
                    Amount = amount,
                    CreatedAt = DateTime.UtcNow,
                    Room = contract.Room
                };

                await _meterRepo.AddAsync(meter);
                results.Add(meter);
            }

            await _meterRepo.SaveChangesAsync();

            return results.Select(MapToDto).ToList();
        }

    }
}
