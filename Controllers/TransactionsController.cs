using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NhaTro.Authorization;
using NhaTro.Dtos.Transactions;
using NhaTro.Interfaces.Services;

namespace NhaTro.Controllers
{
    [Authorize(Policy = "AdminOnly")]
    [RequireAdminPagePermission("payments")]
    [ApiController]
    [Route("api/[controller]")]
    public class TransactionsController : ControllerBase
    {
        private readonly ITransactionService _transactionService;
        private readonly IRealtimeService _realtimeService;

        public TransactionsController(ITransactionService transactionService, IRealtimeService realtimeService)
        {
            _transactionService = transactionService;
            _realtimeService = realtimeService;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll([FromQuery] DateOnly? month = null, [FromQuery] string? type = null)
        {
            try
            {
                var data = await _transactionService.GetAllAsync(month, type);
                return Ok(data);
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpGet("fixed-expenses")]
        public async Task<IActionResult> GetFixedExpenses()
        {
            return Ok(await _transactionService.GetFixedExpensesAsync());
        }

        [HttpPut("fixed-expenses/{id:int}")]
        public async Task<IActionResult> RenameFixedExpense(int id, RenameFixedExpenseDto dto)
        {
            try
            {
                if (!await _transactionService.RenameFixedExpenseAsync(id, dto.Name))
                {
                    return NotFound(new { message = "Không tìm thấy khoản chi cố định." });
                }

                await _realtimeService.PublishAsync("fixed-expense.updated", "transactions");
                return NoContent();
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpDelete("fixed-expenses/{id:int}")]
        public async Task<IActionResult> ArchiveFixedExpense(int id)
        {
            if (!await _transactionService.ArchiveFixedExpenseAsync(id))
            {
                return NotFound(new { message = "Không tìm thấy khoản chi cố định." });
            }

            await _realtimeService.PublishAsync("fixed-expense.archived", "transactions");
            return NoContent();
        }

        [HttpGet("{id:int}")]
        public async Task<IActionResult> GetById(int id)
        {
            var transaction = await _transactionService.GetByIdAsync(id);
            if (transaction == null)
            {
                return NotFound(new { message = "Không tìm thấy giao dịch." });
            }

            return Ok(transaction);
        }

        [HttpPost]
        public async Task<IActionResult> Create([FromBody] CreateTransactionDto dto)
        {
            try
            {
                var created = await _transactionService.CreateAsync(dto);
                await _realtimeService.PublishAsync("transaction.created", "transactions", "invoices", "reports");
                return CreatedAtAction(nameof(GetById), new { id = created.TransactionId }, created);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPut("{id:int}")]
        public async Task<IActionResult> Update(int id, [FromBody] UpdateTransactionDto dto)
        {
            try
            {
                var updated = await _transactionService.UpdateAsync(id, dto);
                if (updated == null)
                {
                    return NotFound(new { message = "Không tìm thấy giao dịch." });
                }

                await _realtimeService.PublishAsync("transaction.updated", "transactions", "invoices", "reports");
                return Ok(updated);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpDelete("{id:int}")]
        public async Task<IActionResult> Delete(int id)
        {
            var deleted = await _transactionService.DeleteAsync(id);
            if (!deleted)
            {
                return NotFound(new { message = "Không tìm thấy giao dịch." });
            }

            await _realtimeService.PublishAsync("transaction.deleted", "transactions", "invoices", "reports");
            return NoContent();
        }
    }
}
