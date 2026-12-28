namespace NhaTro.Models
{
    public class FixedExpense
    {
        public int FixedExpenseId { get; set; }
        public int OrganizationId { get; set; }
        public string Name { get; set; } = string.Empty;
        public DateOnly StartsOn { get; set; }
        public bool IsArchived { get; set; }
    }
}
