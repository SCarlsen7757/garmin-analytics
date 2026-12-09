using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations
{
    /// <inheritdoc />
    public partial class Calories : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "Calories",
                table: "Runs",
                type: "double precision",
                nullable: true);

            // Fill history from the Garmin responses already stored, so no re-sync is needed.
            migrationBuilder.Sql("""
                UPDATE "Runs" r SET "Calories" = (p."Json"->>'calories')::double precision
                FROM "Payloads" p
                WHERE p."Key" = 'run/' || r."Id" AND p."Json"->>'calories' IS NOT NULL;
                """);
            foreach (var (metric, field) in new[] { ("calories", "burnedTotal"), ("caloriesResting", "burnedResting") })
                migrationBuilder.Sql($$"""
                    INSERT INTO "Metrics" ("Date", "Metric", "Value")
                    SELECT DISTINCT ON (day) day, '{{metric}}', value FROM (
                        SELECT (d->>'calendarDate')::date AS day, (d->'calories'->>'{{field}}')::double precision AS value, p."RetrievedAt"
                        FROM "Payloads" p, jsonb_array_elements(p."Json"->'data') d
                        WHERE p."Key" LIKE '/usersummary-service/v2/dailysummaries%'
                          AND jsonb_typeof(p."Json"->'data') = 'array'
                          AND d->'calories'->>'{{field}}' IS NOT NULL
                    ) x ORDER BY day, "RetrievedAt" DESC
                    ON CONFLICT ("Date", "Metric") DO NOTHING;
                    """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""DELETE FROM "Metrics" WHERE "Metric" IN ('calories', 'caloriesResting');""");
            migrationBuilder.DropColumn(
                name: "Calories",
                table: "Runs");
        }
    }
}
