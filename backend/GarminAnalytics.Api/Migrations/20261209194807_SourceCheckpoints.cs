using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations;

/// <summary>
/// Moves backfill progress from the single SyncStates row into one checkpoint per import source, carrying
/// existing progress over so an upgrade resumes where the import stopped. A database without a SyncStates row
/// gets its checkpoints when the worker first needs them.
/// </summary>
public partial class SourceCheckpoints : Migration
{
    private static readonly string[] OldColumns = ["ActivitiesComplete", "ActivityOffset", "DiscoveryYear", "EarliestDate", "HistoryComplete", "HistoryCursor"];

    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "SourceCheckpoints",
            columns: table => new
            {
                Source = table.Column<string>(type: "text", nullable: false),
                Cursor = table.Column<DateOnly>(type: "date", nullable: true),
                Offset = table.Column<int>(type: "integer", nullable: false),
                Complete = table.Column<bool>(type: "boolean", nullable: false),
                LastSuccess = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                Error = table.Column<string>(type: "text", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_SourceCheckpoints", x => x.Source);
            });

        // DiscoveryYear was the next year to fetch, stored now as January 1 of that year. HistoryCursor was the
        // inclusive upper bound of the next sleep, HRV and weight window; it was null until discovery finished,
        // in which case those sources start fresh from a week ago. The file queue needs no row: it is derived
        // from pending activities.
        migrationBuilder.Sql("""
            INSERT INTO "SourceCheckpoints" ("Source", "Cursor", "Offset", "Complete")
            SELECT 'activities:running', NULL, "ActivityOffset", "ActivitiesComplete" FROM "SyncStates" WHERE "Id" = 1
            UNION ALL
            SELECT 'daily-summary', make_date(GREATEST("DiscoveryYear", 1999), 1, 1), 0, "DiscoveryYear" < 2000 FROM "SyncStates" WHERE "Id" = 1
            UNION ALL
            SELECT s.source, st."HistoryCursor", 0, st."HistoryComplete" OR COALESCE(st."HistoryCursor" < DATE '2000-01-01', false)
            FROM "SyncStates" st CROSS JOIN (VALUES ('sleep'), ('hrv'), ('weight')) AS s(source)
            WHERE st."Id" = 1;
            """);

        foreach (var column in OldColumns)
            migrationBuilder.DropColumn(name: column, table: "SyncStates");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<bool>(name: "ActivitiesComplete", table: "SyncStates", type: "boolean", nullable: false, defaultValue: false);
        migrationBuilder.AddColumn<int>(name: "ActivityOffset", table: "SyncStates", type: "integer", nullable: false, defaultValue: 0);
        migrationBuilder.AddColumn<int>(name: "DiscoveryYear", table: "SyncStates", type: "integer", nullable: false, defaultValue: 0);
        migrationBuilder.AddColumn<DateOnly>(name: "EarliestDate", table: "SyncStates", type: "date", nullable: true);
        migrationBuilder.AddColumn<bool>(name: "HistoryComplete", table: "SyncStates", type: "boolean", nullable: false, defaultValue: false);
        migrationBuilder.AddColumn<DateOnly>(name: "HistoryCursor", table: "SyncStates", type: "date", nullable: true);
        // Carry progress back where the old columns can express it; anything else restarts.
        migrationBuilder.Sql("""
            UPDATE "SyncStates" SET "DiscoveryYear" = EXTRACT(YEAR FROM NOW())::integer;
            UPDATE "SyncStates" st SET "ActivityOffset" = c."Offset", "ActivitiesComplete" = c."Complete"
            FROM "SourceCheckpoints" c WHERE c."Source" = 'activities:running';
            UPDATE "SyncStates" st SET "DiscoveryYear" = EXTRACT(YEAR FROM c."Cursor")::integer
            FROM "SourceCheckpoints" c WHERE c."Source" = 'daily-summary' AND c."Cursor" IS NOT NULL;
            UPDATE "SyncStates" st SET "HistoryCursor" = c."Cursor"
            FROM "SourceCheckpoints" c WHERE c."Source" = 'sleep';
            """);
        migrationBuilder.DropTable(name: "SourceCheckpoints");
    }
}
