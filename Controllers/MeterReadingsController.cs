using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NhaTro.Authorization;
using NhaTro.Dtos.MeterReadings;
using NhaTro.Interfaces.Services;
using NhaTro.Services;
using System.Diagnostics;

namespace NhaTro.Controllers
{
    [Authorize(Policy = "AdminOnly")]
    [RequireAdminPagePermission("meter-readings")]
    [ApiController]
    [Route("api/[controller]")]
    public class MeterReadingsController : ControllerBase
    {
        private readonly IMeterReadingService _service;
        private readonly MeterReadingAgent _agent;

        public MeterReadingsController(IMeterReadingService service, MeterReadingAgent agent)
        {
            _service = service;
            _agent = agent;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll([FromQuery] int? roomId, [FromQuery] DateOnly? month)
        {
            var data = await _service.GetAllAsync(roomId, month);
            return Ok(data);
        }

        [HttpPost]
        public async Task<IActionResult> Create([FromBody] CreateMeterReadingDto dto)
        {
            try
            {
                var result = await _service.CreateAsync(dto);
                return Ok(result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }
        [HttpPost("preview")]
        public async Task<IActionResult> Preview([FromBody] CreateMeterReadingDto dto)
        {
            try
            {
                var result = await _service.PreviewAsync(dto);
                return Ok(result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost("{id:int}/image")]
        [Consumes("multipart/form-data")]
        public async Task<IActionResult> UploadImage(int id, [FromForm] UploadMeterReadingImageDto dto, CancellationToken cancellationToken)
        {
            try
            {
                if (dto.Image == null)
                {
                    return BadRequest(new { message = "Vui lòng chọn ảnh công tơ điện." });
                }

                var result = await _service.UploadImageAsync(id, dto.Image, cancellationToken);
                if (result == null)
                {
                    return NotFound(new { message = "Không tìm thấy bản ghi chỉ số điện." });
                }

                return Ok(result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpGet("{id:int}/image")]
        [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
        public async Task<IActionResult> GetImage(int id)
        {
            var image = await _service.GetImageAsync(id);
            if (image == null) return NotFound();
            Response.Headers.XContentTypeOptions = "nosniff";
            return PhysicalFile(image.FullPath, image.ContentType);
        }

        [HttpPatch("current-reading")]
        public async Task<IActionResult> UpdateOriginalReading([FromBody] UpdateOriginalMeterReadingDto dto)
        {
            try
            {
                var result = await _service.UpdateOriginalReadingAsync(dto);
                return Ok(result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpDelete("by-ended-contract/{contractId:int}")]
        public async Task<IActionResult> DeleteByEndedContract(int contractId)
        {
            try
            {
                var result = await _service.DeleteByEndedContractAsync(contractId);
                if (result == null)
                {
                    return NotFound(new { message = "Không tìm thấy hợp đồng." });
                }

                return Ok(result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpDelete("{id:int}")]
        public async Task<IActionResult> Delete(int id)
        {
            try
            {
                var deleted = await _service.DeleteAsync(id);
                if (!deleted)
                {
                    return NotFound(new { message = "Không tìm thấy bản ghi chỉ số điện." });
                }

                return Ok(new { message = "Đã xóa bản ghi chỉ số điện." });
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpGet("missing")]
        public async Task<IActionResult> GetMissing([FromQuery] DateOnly month)
        {
            var result = await _service.GetMissingAsync(month);
            return Ok(result);
        }

        [HttpPost("bulk")]
        public async Task<IActionResult> CreateBulk([FromBody] CreateMeterReadingBulkDto dto)
        {
            try
            {
                var result = await _service.CreateBulkAsync(dto);
                return Ok(result);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpGet("ocr/status")]
        public async Task<IActionResult> CheckOcrRoute(CancellationToken cancellationToken)
        {
            var status = await _agent.CheckRouteAsync(cancellationToken);
            return Ok(new { status });
        }

        [HttpPost("ocr")]
        [Consumes("multipart/form-data")]
        [RequestSizeLimit(6 * 1024 * 1024)]
        public async Task<IActionResult> ScanMeterImage([FromForm] MeterReadingOcrRequest request, CancellationToken cancellationToken)
        {
            try
            {
                var result = await ReadAsync(request, cancellationToken);
                return result.Success && !result.RequiresManualConfirmation && result.Reading.HasValue
                    ? Ok(new { reading = result.Reading.Value })
                    : BadRequest(new { message = result.Reason ?? "Không thể đọc được số điện từ ảnh này." });
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost("read-image")]
        [Consumes("multipart/form-data")]
        [RequestSizeLimit(6 * 1024 * 1024)]
        public async Task<IActionResult> ReadMeterImage([FromForm] MeterReadingOcrRequest request, CancellationToken cancellationToken)
        {
            try
            {
                return Ok(await ReadAsync(request, cancellationToken));
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        private async Task<OcrResultDto> ReadAsync(MeterReadingOcrRequest request, CancellationToken cancellationToken)
        {
            var started = Stopwatch.GetTimestamp();
            var prepared = await _service.PrepareOcrAsync(request, cancellationToken);
            var result = await _agent.ReadAsync(prepared.Jpeg, prepared.Previous, Stopwatch.GetElapsedTime(started), cancellationToken);
            result.ImageId = prepared.ImageId;
            return result;
        }
    }
}
