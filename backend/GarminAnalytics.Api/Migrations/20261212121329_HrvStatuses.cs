using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations;

/// <inheritdoc />
public partial class HrvStatuses : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "HrvStatuses",
            columns: table => new
            {
                Date = table.Column<DateOnly>(type: "date", nullable: false),
                WeeklyAvgMs = table.Column<double>(type: "double precision", nullable: true),
                BalancedLowMs = table.Column<double>(type: "double precision", nullable: true),
                BalancedHighMs = table.Column<double>(type: "double precision", nullable: true),
                Status = table.Column<string>(type: "text", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_HrvStatuses", x => x.Date);
                table.CheckConstraint("CK_HrvStatuses_Status", "\"Status\" IN ('balanced', 'unbalanced', 'low', 'poor')");
            });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "HrvStatuses");
    }
}
