# Project guidance

## Purpose and structure

Garmin Analytics is a self-hosted dashboard for one person's Garmin running, sleep, and health data on a private network, published for any Garmin user to run. The C# backend owns Garmin ingestion, persistence, and analytics; the Next.js frontend presents the data. Read `README.md` for setup, data semantics, and operational procedures.

- `backend/GarminAnalytics.Api/`: .NET 11 ASP.NET Core API, Garmin Personal API integration, FIT decoding, EF Core, and PostgreSQL persistence.
  Code is grouped by feature: `Configuration/` (typed options and `LocalCalendar`, the injected source of today and of the configured time zone), `Data/` (entities, `AppDb`, one `IEntityTypeConfiguration` per entity), `Garmin/` (API client and JSON helpers), `Import/` (`GarminFetcher`, `ImportStore`, FIT details, `ActivitySports`, and one `IImportSource` per kind of Garmin data under `Sources/`, each with its own `SourceCheckpoint`; register new sources in `AddImportSources`). Sources read back only to the injected `ImportHistory.Start` (`GARMIN_HISTORY_START`), decide whether work is left from their checkpoint against that start, and report their share of history imported through `ProgressAsync`. Sources store each Garmin record as its own payload and map it through `IPayloadMapper`; raise a source's `MapperVersion` when its mapping changes, and stored payloads are mapped again at startup, `Sync/` (job coordination, worker, telemetry), `Analytics/` (metric registry and aggregation; a metric is one entry in `Metrics.All`, which says where its values come from, how a bucket is reduced, and its `DisplayKind`, so the frontend formats values by display kind rather than by unit; `Analytics/Insights/` computes the insight endpoints under `/api/insights`, so the frontend only lays out what they return), and `Api/` (endpoint groups and response contracts). `Program.cs` only composes services and maps the endpoint groups. Status and option fields are C# enums, stored and sent as kebab-case names (`unsupported-format`) through `KebabCaseEnumConverter<T>` with a check constraint per column; query parameters bind them with `QueryEnum<T>`.
- `backend/GarminAnalytics.Tests/`: xUnit tests, including integration tests using disposable PostgreSQL containers.
- `backend/Directory.Build.props` and `backend/Directory.Packages.props`: shared project settings (CI treats warnings as errors) and central NuGet versions. Add a package's version there and reference it without `Version` in the project.
- `frontend/`: Next.js App Router, React, TypeScript, and ECharts. Follow `frontend/AGENTS.md` when working here, including its requirement to consult the installed Next.js documentation. Routes live in `src/app/(dashboard)/`, whose layout renders the shared shell (sidebar, status banner and page title) from `src/features/shell/`; pages are thin and read the selected range through `useDashboard()`. The date filters live in the URL (`src/lib/filters.ts`), owned by the shell, while each page places the `src/components/date-controls.tsx` controls next to the charts they change. Fetch through the `queryOptions` factories in `src/lib/queries.ts`, which key each query by its endpoint and parameters. Only the sync status and the System page poll; when a sync finishes, or at most once a minute while an import progresses, the shell invalidates every query not marked `meta.notGarminData`. Page features live in `src/features/{overview,running,daily,explorer,system}/`, and pieces shared between them stay in `src/components/`. Format numbers, durations, times of day and display kinds through `src/lib/format.ts`, and create charts through the `useECharts` hook in `src/components/echart.tsx`, which owns each instance's lifecycle. Insight chart builders stay pure: they return their options as functions of the chart theme (`src/components/insights/options.ts`), which `Plot` reads once its canvas exists.
- `docs/openapi.json`: checked-in application API contract.
- `frontend/src/lib/api.generated.ts`: generated API types; regenerate instead of editing manually.
- `tools/openapi-codegen/`: isolated generator package for those types. It pins TypeScript 5 because openapi-typescript needs the TypeScript 5 compiler API, while the frontend uses TypeScript 7.
- `tools/lint/`: isolated ESLint package with `eslint-config-next`, run by `npm --prefix frontend run lint`. It pins TypeScript 6 because typescript-eslint needs the TypeScript 6 compiler API. Keep its `next` and `eslint-config-next` versions equal to the frontend's `next`.
- `docs/garmin-openapi.json`: reference Garmin API contract.
- `scripts/Test-Deployment.ps1`: CI smoke test for `compose.release.yaml`. Keep the two in step.
- `.github/release.yml`: groups merged pull requests by label in generated release notes.
- `docs/releases/`: optional `vX.Y.Z.md` highlights or migration steps, placed above the generated notes.
- `compose.yaml`: frontend, backend, and PostgreSQL services built from source.
- `compose.release.yaml`: the same services from published GHCR images, attached to each release.

## Working conventions

- Keep changes focused and follow the surrounding code. C# style is defined in `.editorconfig`; run `dotnet format GarminAnalytics.slnx` before committing, and CI rejects unformatted code. Preserve unrelated working-tree changes.
- Keep ingestion and analytics in the backend, and use the typed application API from the frontend.
- Update relevant documentation when behavior, setup, or data semantics change.
- Add or update meaningful tests for behavior changes, and run checks appropriate to the affected code.
- Use the official Garmin Personal API; keep imports idempotent and resumable, and preserve source availability, rate-limit handling, and durable checkpoints.

## Versioning and breaking changes

- Until the repository has a release tag `v1.0.0` or higher, breaking changes are allowed. Check GitHub release tags rather than package versions to determine whether this policy applies.
- Apply the GitHub label `breaking change` to every issue or pull request that introduces a breaking change. Explain the incompatibility and any required migration or re-import in its description. Label other pull requests so release notes group them; their titles become the release-note entries. Use `enhancement` and `bug` only for changes users of the app notice, `maintenance`, `documentation`, or `ci` for refactors, tooling, docs, and workflows, and `dependencies` for updates. Label a pull request `skip changelog` only when listing it adds nothing, such as one that prepares a release's notes.
- From `v1.0.0` onward, preserve compatibility unless a breaking change is explicitly authorized and planned for an appropriate release.
- Garmin is the source of truth; the local database is a rebuildable copy, not an independent archive. Pre-v1 breaking schema changes may reset the application database and re-import the history Garmin currently provides instead of preserving existing records. Do not add backup scripts, scheduled backups, or mandatory backup procedures for this model.
- A database reset is permitted when needed to implement an authorized pre-v1 schema change. Explain the reset and re-import in the corresponding issue or pull request labeled `breaking change`; do not reset data for unrelated work or routine tests.

## Data and operational constraints

- Treat health records, raw Garmin payloads, FIT files, and database contents as private. Keep credentials and personal data out of source control, logs, and test fixtures.
- Supply credentials through the gitignored `.env` file documented in `.env.example`. Never hardcode or print secrets, and never add scripts that read secrets from a password manager or other personal store.
- Keep the repository generic: no personal deployment details such as hostnames, domains, IP addresses, email addresses, or account and vault names.
- Preserve nulls for missing readings and gaps for running weeks without imported activities. Do not invent measurements or treat missing data as zero.
- Preserve metric units, the configured IANA `TZ` (default `Europe/Copenhagen`), Monday-start weeks, source activity dates, and Garmin-attributed sleep dates.
- Preserve documented aggregation rules, including distance-weighted pace and duration-weighted running heart rate. Consult the README before changing calculations.
- Use disposable or dedicated development databases for tests and experimental schemas. Reset the application database only under the pre-v1 breaking-change policy above.
- Add reviewed EF Core migrations for schema changes. The backend applies checked-in migrations at startup.
- Only the frontend publishes a port, bound to `127.0.0.1` by default; the backend and database stay internal. There is no application login, so public exposure requires an authenticating proxy and TLS.

## Development and verification

Requirements: .NET 11 SDK, Node.js 26, and Docker Desktop with Linux containers.

From the repository root:

```powershell
dotnet tool restore
dotnet format GarminAnalytics.slnx --verify-no-changes
dotnet build GarminAnalytics.slnx
dotnet test backend/GarminAnalytics.Tests
npm --prefix frontend ci
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run test
npm --prefix frontend run build
```

Backend integration tests require Docker and create disposable databases. Frontend unit tests (`src/**/*.test.ts`, Vitest) cover pure modules; browser behavior belongs in the Playwright specs under `frontend/tests/`. Browser checks require the Compose stack running; data-dependent checks may also need imported activities:

```powershell
cd frontend
npx playwright install chromium
npm run test:e2e
```

For API contract changes, run the local backend, refresh the checked-in schema, and regenerate the frontend types:

```powershell
Invoke-WebRequest http://127.0.0.1:5080/openapi/v1.json -OutFile docs/openapi.json
npm --prefix frontend run generate:api
```

For schema changes:

```powershell
dotnet ef migrations add NAME --project backend/GarminAnalytics.Api
```

Copy `.env.example` to `.env`, set `GARMIN_API_KEY`, and run `docker compose up -d --build` to start the stack. Refer to the README for local backend/frontend configuration.
