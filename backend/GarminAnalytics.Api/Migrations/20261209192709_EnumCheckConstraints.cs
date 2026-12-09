using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations;

/// <inheritdoc />
public partial class EnumCheckConstraints : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddCheckConstraint(
            name: "CK_Runs_DetailStatus",
            table: "Runs",
            sql: "\"DetailStatus\" IN ('pending', 'available', 'unavailable', 'unsupported-format')");

        migrationBuilder.AddCheckConstraint(
            name: "CK_Jobs_Status",
            table: "Jobs",
            sql: "\"Status\" IN ('queued', 'running', 'completed')");

        migrationBuilder.AddCheckConstraint(
            name: "CK_Capabilities_Status",
            table: "Capabilities",
            sql: "\"Status\" IN ('unknown', 'available', 'available-no-data', 'unavailable')");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "CK_Runs_DetailStatus",
            table: "Runs");

        migrationBuilder.DropCheckConstraint(
            name: "CK_Jobs_Status",
            table: "Jobs");

        migrationBuilder.DropCheckConstraint(
            name: "CK_Capabilities_Status",
            table: "Capabilities");
    }
}
