using NhaTro.Models;

namespace NhaTro.Interfaces.Repositories
{
    public interface ITransactionRepository
    {
        Task<List<Transaction>> GetAllAsync(DateOnly? month = null, string? type = null);
        Task<Transaction?> GetByIdAsync(int transactionId);
        Task<List<Transaction>> GetByRelatedInvoiceIdAsync(int invoiceId);
        Task<List<Transaction>> GetPendingRoomChargeTransactionsAsync(int roomId, DateOnly month);
        Task AddAsync(Transaction transaction);
        Task<List<FixedExpense>> GetFixedExpensesAsync();
        Task<FixedExpense?> GetFixedExpenseAsync(int fixedExpenseId);
        Task<bool> FixedExpenseNameExistsAsync(string name, int? excludeId = null);
        void Update(Transaction transaction);
        void Delete(Transaction transaction);
        Task<bool> SaveChangesAsync();
    }
}
