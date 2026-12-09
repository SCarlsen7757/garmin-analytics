using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations;

/// <summary>
/// Stores Garmin payloads one record per row instead of one response per request URL, so each record can be mapped
/// again from storage. Responses already stored are split here; their records get mapper version 0, and the worker
/// maps them again at startup without calling Garmin, which also fills SleepWindows. Bedtime and wake time are
/// derived from SleepWindows when read, so their stored metrics are removed.
/// </summary>
public partial class PerRowPayloads : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "MapperVersion",
            table: "Payloads",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<string>(
            name: "Source",
            table: "Payloads",
            type: "text",
            nullable: false,
            defaultValue: "");

        migrationBuilder.CreateTable(
            name: "SleepWindows",
            columns: table => new
            {
                Date = table.Column<DateOnly>(type: "date", nullable: false),
                StartUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                EndUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_SleepWindows", x => x.Date);
            });

        migrationBuilder.CreateIndex(
            name: "IX_Payloads_Source_MapperVersion",
            table: "Payloads",
            columns: new[] { "Source", "MapperVersion" });

        // One statement per response shape, with the paths the importer read them by.
        migrationBuilder.Sql(Split("sleep", "/sleep-service/%", "", "calendarDate"));
        migrationBuilder.Sql(Split("hrv", "/hrv-service/%", "->'hrvSummaries'", "calendarDate"));
        migrationBuilder.Sql(Split("weight", "/weight-service/%", "->'dailyWeightSummaries'", "summaryDate"));
        migrationBuilder.Sql(Split("daily-summary", "/usersummary-service/%", "->'data'", "calendarDate"));
        // Activity list rows were already stored one per activity; activities imported so far are all running.
        migrationBuilder.Sql("""
            UPDATE "Payloads" SET "Key" = 'activity/' || substr("Key", 5), "Source" = 'activities:running' WHERE "Key" LIKE 'run/%';
            UPDATE "Payloads" SET "Source" = 'fit' WHERE "Key" LIKE 'fit/%';
            """);
        // What remains keyed by URL is now split, or was never read back: activity list pages, whose rows are stored
        // per activity, and activity records fetched before each FIT download.
        migrationBuilder.Sql("""
            DELETE FROM "Payloads" WHERE "Key" LIKE '/%';
            DELETE FROM "Metrics" WHERE "Metric" IN ('bedtime', 'wakeTime');
            """);
    }

    // Splits stored responses into one payload per day. A response that is not the expected array, such as an error
    // body, contributes nothing rather than failing the upgrade. When windows overlap, the newest response wins.
    private static string Split(string source, string keyPattern, string arrayPath, string dateField) => $$"""
        INSERT INTO "Payloads" ("Key", "Source", "MapperVersion", "Json", "RetrievedAt")
        SELECT DISTINCT ON (r.key) r.key, '{{source}}', 0, e.row, p."RetrievedAt"
        FROM "Payloads" p
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p."Json"{{arrayPath}}) = 'array' THEN p."Json"{{arrayPath}} ELSE '[]'::jsonb END) AS e(row)
        CROSS JOIN LATERAL (SELECT '{{source}}/' || (e.row->>'{{dateField}}') AS key) AS r
        WHERE p."Key" LIKE '{{keyPattern}}' AND (e.row->>'{{dateField}}') ~ '^\d{4}-\d{2}-\d{2}$'
        ORDER BY r.key, p."RetrievedAt" DESC
        ON CONFLICT ("Key") DO NOTHING;
        """;

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // The responses keyed by URL and the stored bedtime and wake time are not restored; the per-day payloads stay.
        migrationBuilder.Sql("""UPDATE "Payloads" SET "Key" = 'run/' || substr("Key", 10) WHERE "Key" LIKE 'activity/%';""");

        migrationBuilder.DropTable(
            name: "SleepWindows");

        migrationBuilder.DropIndex(
            name: "IX_Payloads_Source_MapperVersion",
            table: "Payloads");

        migrationBuilder.DropColumn(
            name: "MapperVersion",
            table: "Payloads");

        migrationBuilder.DropColumn(
            name: "Source",
            table: "Payloads");
    }
}
