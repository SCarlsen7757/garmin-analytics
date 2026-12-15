# Garmin Analytics

Garmin Analytics is a self-hosted dashboard for one person's running, sleep, and health data. The C# backend imports data from the official [Garmin Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) into PostgreSQL. The Next.js frontend displays the data on your private network. The dashboard runs without an AI service.

- **Overview** shows totals for the selected period, the latest readings, 28-day trends, and a contour chart of recent runs.
- **Running** shows your run history, weekly and monthly trends, and lap details. It also charts pace, heart rate, and elevation using data from FIT files.
- **Sleep and health** shows sleep duration, score, stages, and timing alongside resting heart rate, heart rate variability (HRV), stress, Body Battery, steps, and weight.
- **Explorer** lets you view trends, compare readings from the same day, and see how values are distributed.
- **System** shows service health, the last refresh and any scheduled retry, import progress, which kinds of Garmin data are available, and how many Garmin requests failed or were rate limited since the backend started.

The dashboard refreshes its data every hour. It also refreshes when you open a page with stale data, or when you choose Sync now on the System page or in the out-of-date banner. Open pages reload their charts when a sync finishes, and at most once a minute while an import adds history, so they do not poll for new data.

The date range and grouping are part of the page address, such as `/sleep?range=year&bucket=week`, so bookmarks, reloads and the back button keep them. Sleep, Health and Explorer share one set of filters, and Running and its run list share another.

## Install

You need Docker Engine with the Compose plugin on a 64-bit x86 or ARM host, and a Garmin Personal API key. Download the release files into a directory you can keep between upgrades.

```sh
mkdir garmin-analytics && cd garmin-analytics
curl -fLO https://github.com/SCarlsen7757/garmin-analytics/releases/latest/download/compose.release.yaml
curl -fL -o .env https://github.com/SCarlsen7757/garmin-analytics/releases/latest/download/env.example
chmod 600 .env
```

Set the required values in `.env` as described in [Configuration](#configuration), then start the stack.

```sh
docker compose -f compose.release.yaml up -d --wait
```

Open [the dashboard](http://localhost:3000). The first import can take tens of minutes. You can use the dashboard while the import runs and follow its progress on the System page (`/system`).

To run from source, copy `.env.example` to `.env`, set `GARMIN_API_KEY`, and run `docker compose up -d --build`.

### Security

The dashboard has no login, so keep it on a private network. Only the frontend publishes a port, and it binds to `127.0.0.1` by default. For remote access, use a proxy that requires authentication and serves all paths on the hostname over TLS, including `/api/*`. Configure the proxy to preserve the `Host` header so sync requests pass the same-origin check.

## Configuration

Edit the settings in `.env`. Git ignores this file.

| Variable | Description |
| --- | --- |
| `GARMIN_API_KEY` | Your Garmin Personal API key (required). |
| `POSTGRES_PASSWORD` | Database password (required for release deployments). You can generate one with `openssl rand -hex 32`. After initialization, this value must match the password in PostgreSQL. |
| `APP_VERSION` | Release tag to run, such as `v0.1.0`, or `latest` to follow new releases. Applies only to release deployments. |
| `APP_BIND_ADDRESS`, `APP_PORT` | Address and port for the frontend. The default is `127.0.0.1:3000`. |
| `TZ` | IANA time zone for day boundaries and displayed times. The default is `Europe/Copenhagen`. Changing it applies to bedtime and wake time for all history; only run dates that Garmin gives without a local time keep the zone they were imported with. |
| `ROUTE_TRIM_METERS` | How many metres of each route outline to leave out at both ends, and the radius around the start and the end that no drawn part may enter (see [Route print](#route-print)). Use 100 to 2000; leave it empty for 250. Changing it redraws every outline from the stored activity files, without calling Garmin. |
| `GARMIN_HISTORY_START` | First day of history to import, as `yyyy-MM-dd`, such as `2018-01-01`. It must be `2000-01-01` or later and not in the future. Leave it empty to import everything Garmin has since 2000. Moving it earlier imports the missing history; moving it later stops the import there and keeps what is already stored. |

Enclose secret values in single quotes. After editing `.env`, rerun the Compose `up -d` command to apply your changes. Stopping and starting existing containers keeps their old settings.

## Operation

- **Database storage.** PostgreSQL stores its data in `./data/postgres` beside the Compose file. Keep the Compose file in the same directory between upgrades. Running `docker compose down` preserves the data. Deleting the data directory deletes the database.
- **Upgrades.** Read the release notes, download the new `compose.release.yaml`, set `APP_VERSION`, and rerun `up -d`. With `APP_VERSION=latest`, run `docker compose -f compose.release.yaml pull` before `up -d`. The backend applies migrations at startup. If you roll back, choose a version compatible with the migrations already applied.
- **Expired API keys.** Update `GARMIN_API_KEY` and rerun `up -d`.
- **Logs.** Run `docker compose logs backend` to view backend logs. Release deployments retain up to three 10 MB log files per service.

Releases before `v1.0.0` may include breaking changes. Garmin is the source of truth, so a change to the database schema may require a reset and a fresh import of the history Garmin still provides. Look for the `breaking change` label and follow the instructions in the release notes.

## How imports work

The backend exchanges your Garmin API key for a bearer token and keeps the token in memory. During each sync, the backend takes the following steps.

1. Refreshes the last seven days to pick up revised readings.
2. Fetches all running activities one page at a time. Running includes Garmin subtypes such as trail and treadmill runs; each activity keeps its sport (`running`) and Garmin type (`trail_running`).
3. Imports historical all-day health, sleep, HRV, and weight data back to `GARMIN_HISTORY_START` (2000 by default), processing each source independently. Running activities also stop at that date.
4. Downloads and decodes the original activity files, starting with recent runs.

Each kind of data (running activities, all-day health, sleep, HRV, weight, and activity files) is a separate import source with its own checkpoint, so one source failing or being denied does not hold back the others. The System page lists each source with a progress bar until it is complete, and says when a source is retrying after an error. A banner at the top of each dashboard page shows the overall progress while history is still importing. Garmin does not say how much data it holds, so progress measures time rather than records: a date-based source's progress is the share of the days from the history start to today that it has covered, and running activities count how far back in time their list has been read. Activity files count the files read out of all imported activities, so their bar can drop while new runs are still being listed. The overall bar is the average of the sources. The backend saves jobs and checkpoints in PostgreSQL so an interrupted import can resume. Repeating an import does not duplicate records. When Garmin limits requests, the backend respects the `Retry-After` header. It waits progressively longer between retries after temporary failures and marks a source as unavailable if Garmin denies access. The backend stores each Garmin record as it was received (one day of sleep, HRV, weight, or daily summary, one activity, or one activity file) and keeps credentials out of the database. When a new version changes how records are read, the backend applies the change to all stored history at startup, without calling Garmin.

### Data rules

- The dashboard uses metric units and displays times in the configured time zone (`TZ`). Weeks start on Monday. Each activity keeps its original local date, and each sleep record uses the date Garmin assigns to it.
- Missing readings appear as gaps. A week with no imported runs also appears as a gap. A chart may draw a line between recorded values on either side of a gap without adding readings for the missing dates.
- Distance, time, elevation, steps, and run count are totals for the period. The longest run is the greatest distance covered in a single run. Health and sleep averages use only days with readings. The latest running summary covers today and the previous six days.
- Running metrics count every activity imported under the running sport, whatever its Garmin subtype.
- Pace is total timer duration divided by total distance. Average running heart rate weights each run by its duration and includes only runs with heart rate data.
- Bedtime and wake time are calculated from when each night of sleep started and ended, in the configured time zone, so changing `TZ` applies to all history without a new import. The dashboard averages bedtime as hours since noon, so bedtimes on either side of midnight are averaged together correctly.
- Weekly and monthly summaries include partial weeks and months at the start and end of the selected period.
- Running insights group runs by the weekday of their activity date and by four-hour windows of their start time in the configured time zone. Scatter plots leave out runs that are missing either reading, and climbing per kilometre is shown only for runs with recorded ascent.
- The weekly streak counts consecutive weeks with at least one run, across the whole imported history. The current week only extends the streak; it does not break it until the week is over.
- Sleep and health insights use only days with the readings they compare: a pair needs both readings, sleep composition needs every stage, and the calorie split needs total, resting and sleep readings. Sleep is estimated as the resting burn for the hours slept, and activities are recorded runs.
- A 7-day average is the mean of the readings in the last seven days and needs at least three of them, so a lone reading after a gap is not shown as a trend. Distributions bin both periods with the same edges.
- Overnight HRV is Garmin's nightly average. The backend also stores Garmin's HRV status for each night: its 7-day average, the balanced range that average is judged against, and the status word. Garmin sets no range during its first weeks of readings, so those days count as having no baseline. Below, within and above range compare Garmin's 7-day average with that day's own range, and count only days that have both.
- The HRV spread covers the selected period from its first to its last recorded night, so years before a watch measured HRV are left out. It groups nights by Monday-start week when that span is up to 182 days and by month when it is longer, and treats a span under two weeks as one group. A box (median, middle half, and whiskers at the furthest nights within 1.5 times the middle half) needs at least five nights; every night is also drawn as a dot.
- HRV after a run compares each night with the median of the nights recorded in the 28 days before it, and needs at least 14 of them. A night counts as after a run when a run is recorded on the previous activity date. A night without one counts only from the first imported run onwards, since earlier days are unknown. This shows an association, not a cause.
- A 7-day total, drawn behind the Overview card for running in the last 7 days, adds the runs in the seven days up to each day, so its last point equals the card's number. Both rolling series count the days before the selected range. A seven-day window without runs is a gap, not zero.
- Garmin returns weight in grams despite the units in its schema. The backend treats weight values above 1,000 as grams and converts them to kilograms.

### Route print

The whole expanded sidebar is printed with the outlines of up to ten of your runs with GPS, like the race circuits printed on a steering wheel's rim. The routes come from your whole history, not from the page's date range, and the print shows each distinct shape once: starting with your latest run, a route is left out when its outline looks like one already chosen, so running the same route many times adds it only once. The comparison turns each outline back to its true heading and ignores the direction and the length of the run; it happens on the server, and its form is never sent. The outlines form one repeating pattern behind the navigation, turned and sized differently, and cut off at the sidebar's edges. The roundest routes take the largest places and nearly straight ones the small places. Every run appears once before any run appears a second time, and no run more than twice in each repeat, so with few runs the print stays sparse. Every run gets the same faint grey, so the print shows nothing about when or how often you ran a route. Large outlines are drawn as two thin lines, like the edges of a road. The print is still; nothing in it moves. The icon rail and the System page leave it out. A run's own page shows its outline beside its summary.

The outlines are computed by the backend from the stored activity files, and the API sends only the shape, never coordinates:

- Positions are split wherever the file has no position or the track jumps, and gaps are never bridged.
- The first and last `ROUTE_TRIM_METERS` (250 m by default) are left out, together with every part of the route within that distance of the start or the end, wherever the run passes there again. A simplified line is never allowed to cut through those areas either.
- The rest is simplified to at most 150 points, rotated by a fixed angle per run, and scaled into a unit square, so the outline has no location, size or compass direction.
- Runs without GPS, such as treadmill runs, or with less than 500 m left after trimming, have no outline. Nothing is invented to fill the space.

This reduces location clues, but it does not anonymize a route: a distinctive route can still be recognized by someone who knows the area. The print and the run outlines cannot be switched off, so keep that in mind before sharing your screen; collapsing the sidebar to its icon rail hides the print.

## Development

For local development, install the .NET 11 SDK, Node.js 26, and Docker Desktop. Run the following commands from the repository root.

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

Integration tests start disposable PostgreSQL containers. The frontend `test` script runs unit tests with Vitest, and `lint` runs ESLint from the separate `tools/lint` package. Browser tests require a running Compose stack, and some also require imported data.

```powershell
cd frontend
npx playwright install chromium
npm run test:e2e
```

To use frontend hot reload with the running stack, set `$env:BACKEND_URL='http://127.0.0.1:3000'` and run `npm run dev -- --port 3001` from the `frontend` directory.

To run the backend directly, run `dotnet run --project backend/GarminAnalytics.Api` from the repository root. It listens on `http://127.0.0.1:5080` in the Development environment, where `appsettings.Development.json` points at a local `garmin` database with the Compose default password. Set `DATABASE_URL` to use another database. Outside Development, the backend refuses to start without `DATABASE_URL`.

### API contract

The frontend types in `frontend/src/lib/api.generated.ts` come from the checked-in API contract in `docs/openapi.json`. After changing the API, start the updated backend locally. Then run these commands from the repository root to refresh the contract and regenerate the types.

```powershell
Invoke-WebRequest http://127.0.0.1:5080/openapi/v1.json -OutFile docs/openapi.json
npm --prefix frontend run generate:api
```

### Schema changes

Create a migration with `dotnet ef migrations add NAME --project backend/GarminAnalytics.Api`, then review the generated migration.

### Releases

Pushing a `vX.Y.Z` tag starts the [release workflow](.github/workflows/release.yml). The workflow tests the code, builds and smoke-tests the images on native amd64 and arm64 runners, and publishes them to GitHub Container Registry (GHCR) as `vX.Y.Z`, `latest`, and `sha-<commit>`. It then creates a release whose notes list the pull requests merged since the previous release, grouped by label as configured in [`.github/release.yml`](.github/release.yml). To add highlights or migration steps above that list, commit `docs/releases/vX.Y.Z.md` before tagging.
