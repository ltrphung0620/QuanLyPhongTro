using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NhaTro.Migrations
{
    /// <inheritdoc />
    public partial class AddFixedExpenses : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_transactions_OrganizationId",
                table: "transactions");

            migrationBuilder.AddColumn<int>(
                name: "fixed_expense_id",
                table: "transactions",
                type: "int",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "fixed_expenses",
                columns: table => new
                {
                    fixed_expense_id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    OrganizationId = table.Column<int>(type: "int", nullable: false),
                    name = table.Column<string>(type: "nvarchar(255)", maxLength: 255, nullable: false, collation: "Latin1_General_100_CI_AS"),
                    starts_on = table.Column<DateOnly>(type: "date", nullable: false),
                    is_archived = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_fixed_expenses", x => x.fixed_expense_id);
                    table.UniqueConstraint("AK_fixed_expenses_OrganizationId_fixed_expense_id", x => new { x.OrganizationId, x.fixed_expense_id });
                    table.ForeignKey(
                        name: "FK_fixed_expenses_organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "organizations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_transactions_OrganizationId_fixed_expense_id",
                table: "transactions",
                columns: new[] { "OrganizationId", "fixed_expense_id" });

            migrationBuilder.CreateIndex(
                name: "IX_fixed_expenses_OrganizationId_name",
                table: "fixed_expenses",
                columns: new[] { "OrganizationId", "name" },
                unique: true,
                filter: "[is_archived] = 0");

            migrationBuilder.AddForeignKey(
                name: "FK_transactions_fixed_expenses_OrganizationId_fixed_expense_id",
                table: "transactions",
                columns: new[] { "OrganizationId", "fixed_expense_id" },
                principalTable: "fixed_expenses",
                principalColumns: new[] { "OrganizationId", "fixed_expense_id" },
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.Sql("""
                INSERT INTO fixed_expenses (OrganizationId, [name], starts_on, is_archived)
                SELECT organization.id, item.[name], DATEFROMPARTS(1, 1, 1), 0
                FROM organizations AS organization
                CROSS JOIN (VALUES (N'Cáp'), (N'Rác'), (N'Tiền nước'), (N'Tiền điện')) AS item([name]);
                """);

            migrationBuilder.Sql("""
                EXEC(N'
                    UPDATE tx
                    SET fixed_expense_id = expense.fixed_expense_id
                    FROM transactions AS tx
                    INNER JOIN fixed_expenses AS expense
                        ON expense.OrganizationId = tx.OrganizationId
                        AND (expense.[name] = LTRIM(RTRIM(tx.item_name)) COLLATE Latin1_General_100_CI_AS
                            OR (expense.[name] = N''Tiền nước''
                                AND LTRIM(RTRIM(tx.item_name)) COLLATE Latin1_General_100_CI_AS = N''Tiền nc''))
                    WHERE tx.transaction_direction = ''expense'' AND tx.category = ''operating''
                        AND tx.related_room_id IS NULL AND tx.related_invoice_id IS NULL;
                ');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_transactions_fixed_expenses_OrganizationId_fixed_expense_id",
                table: "transactions");

            migrationBuilder.DropTable(
                name: "fixed_expenses");

            migrationBuilder.DropIndex(
                name: "IX_transactions_OrganizationId_fixed_expense_id",
                table: "transactions");

            migrationBuilder.DropColumn(
                name: "fixed_expense_id",
                table: "transactions");

            migrationBuilder.CreateIndex(
                name: "IX_transactions_OrganizationId",
                table: "transactions",
                column: "OrganizationId");
        }
    }
}
