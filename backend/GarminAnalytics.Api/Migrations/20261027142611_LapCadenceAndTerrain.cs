using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations
{
    /// <inheritdoc />
    public partial class LapCadenceAndTerrain : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "DetailVersion",
                table: "Runs",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<double>(
                name: "AscentM",
                table: "Laps",
                type: "double precision",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "AverageCadence",
                table: "Laps",
                type: "double precision",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "DescentM",
                table: "Laps",
                type: "double precision",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DetailVersion",
                table: "Runs");

            migrationBuilder.DropColumn(
                name: "AscentM",
                table: "Laps");

            migrationBuilder.DropColumn(
                name: "AverageCadence",
                table: "Laps");

            migrationBuilder.DropColumn(
                name: "DescentM",
                table: "Laps");
        }
    }
}
