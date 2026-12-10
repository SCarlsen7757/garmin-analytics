using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations;

/// <inheritdoc />
public partial class ActivityRoutes : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "ActivityRoutes",
            columns: table => new
            {
                ActivityId = table.Column<long>(type: "bigint", nullable: false),
                ShapeVersion = table.Column<int>(type: "integer", nullable: false),
                TrimMeters = table.Column<int>(type: "integer", nullable: false),
                Segments = table.Column<string>(type: "jsonb", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ActivityRoutes", x => x.ActivityId);
                table.CheckConstraint("CK_ActivityRoutes_TrimMeters", "\"TrimMeters\" > 0");
                table.ForeignKey(
                    name: "FK_ActivityRoutes_Activities_ActivityId",
                    column: x => x.ActivityId,
                    principalTable: "Activities",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "ActivityRoutes");
    }
}
