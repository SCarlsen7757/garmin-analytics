using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace GarminAnalytics.Migrations;

[DbContext(typeof(AppDb))]
[Migration("20261026223000_NormalizeWeightUnits")]
public sealed class NormalizeWeightUnits : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("UPDATE \"Metrics\" SET \"Value\" = \"Value\" / 1000 WHERE \"Metric\" = 'weight' AND \"Value\" > 1000");
    protected override void Down(MigrationBuilder migrationBuilder) { /* Keep corrected measurements on rollback. */ }
}
