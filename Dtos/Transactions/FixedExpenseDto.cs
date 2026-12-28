using System.ComponentModel.DataAnnotations;

namespace NhaTro.Dtos.Transactions
{
    public record FixedExpenseDto(int FixedExpenseId, string Name, DateOnly StartsOn);

    public class RenameFixedExpenseDto
    {
        [Required, MaxLength(255)]
        public string Name { get; set; } = string.Empty;
    }
}
