using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GarminAnalytics.Migrations;

/// <summary>
/// Renames runs to activities in place, keeping every row: tables, key columns, constraints and indexes
/// take their new names, Sport is set to running for the existing rows, and TypeKey is filled from the
/// activity list rows already stored in Payloads, so no re-import is needed.
/// </summary>
public partial class GeneralizeRunsToActivities : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.RenameTable(name: "Runs", newName: "Activities");
        migrationBuilder.RenameTable(name: "Laps", newName: "ActivityLaps");
        migrationBuilder.RenameTable(name: "Samples", newName: "ActivitySamples");
        migrationBuilder.RenameColumn(name: "RunId", table: "ActivityLaps", newName: "ActivityId");
        migrationBuilder.RenameColumn(name: "RunId", table: "ActivitySamples", newName: "ActivityId");
        migrationBuilder.Sql("""
            ALTER TABLE "Activities" RENAME CONSTRAINT "PK_Runs" TO "PK_Activities";
            ALTER TABLE "Activities" RENAME CONSTRAINT "CK_Runs_DetailStatus" TO "CK_Activities_DetailStatus";
            ALTER TABLE "ActivityLaps" RENAME CONSTRAINT "PK_Laps" TO "PK_ActivityLaps";
            ALTER TABLE "ActivityLaps" RENAME CONSTRAINT "FK_Laps_Runs_RunId" TO "FK_ActivityLaps_Activities_ActivityId";
            ALTER TABLE "ActivitySamples" RENAME CONSTRAINT "PK_Samples" TO "PK_ActivitySamples";
            ALTER TABLE "ActivitySamples" RENAME CONSTRAINT "FK_Samples_Runs_RunId" TO "FK_ActivitySamples_Activities_ActivityId";
            ALTER SEQUENCE IF EXISTS "Runs_Id_seq" RENAME TO "Activities_Id_seq";
            """);
        migrationBuilder.RenameIndex(name: "IX_Runs_Date", table: "Activities", newName: "IX_Activities_Date");

        // Every activity imported so far came from the running list.
        migrationBuilder.AddColumn<string>(name: "Sport", table: "Activities", type: "text", nullable: false, defaultValue: "running");
        migrationBuilder.Sql("""ALTER TABLE "Activities" ALTER COLUMN "Sport" DROP DEFAULT;""");
        migrationBuilder.AddColumn<string>(name: "TypeKey", table: "Activities", type: "text", nullable: true);
        migrationBuilder.Sql("""
            UPDATE "Activities" a SET "TypeKey" = p."Json"->'activityType'->>'typeKey'
            FROM "Payloads" p
            WHERE p."Key" = 'run/' || a."Id" AND p."Json"->'activityType'->>'typeKey' IS NOT NULL;
            """);
        migrationBuilder.CreateIndex(name: "IX_Activities_Sport_Date", table: "Activities", columns: ["Sport", "Date"]);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(name: "IX_Activities_Sport_Date", table: "Activities");
        migrationBuilder.DropColumn(name: "TypeKey", table: "Activities");
        migrationBuilder.DropColumn(name: "Sport", table: "Activities");
        migrationBuilder.RenameIndex(name: "IX_Activities_Date", table: "Activities", newName: "IX_Runs_Date");
        migrationBuilder.Sql("""
            ALTER SEQUENCE IF EXISTS "Activities_Id_seq" RENAME TO "Runs_Id_seq";
            ALTER TABLE "ActivitySamples" RENAME CONSTRAINT "FK_ActivitySamples_Activities_ActivityId" TO "FK_Samples_Runs_RunId";
            ALTER TABLE "ActivitySamples" RENAME CONSTRAINT "PK_ActivitySamples" TO "PK_Samples";
            ALTER TABLE "ActivityLaps" RENAME CONSTRAINT "FK_ActivityLaps_Activities_ActivityId" TO "FK_Laps_Runs_RunId";
            ALTER TABLE "ActivityLaps" RENAME CONSTRAINT "PK_ActivityLaps" TO "PK_Laps";
            ALTER TABLE "Activities" RENAME CONSTRAINT "CK_Activities_DetailStatus" TO "CK_Runs_DetailStatus";
            ALTER TABLE "Activities" RENAME CONSTRAINT "PK_Activities" TO "PK_Runs";
            """);
        migrationBuilder.RenameColumn(name: "ActivityId", table: "ActivitySamples", newName: "RunId");
        migrationBuilder.RenameColumn(name: "ActivityId", table: "ActivityLaps", newName: "RunId");
        migrationBuilder.RenameTable(name: "ActivitySamples", newName: "Samples");
        migrationBuilder.RenameTable(name: "ActivityLaps", newName: "Laps");
        migrationBuilder.RenameTable(name: "Activities", newName: "Runs");
    }
}
