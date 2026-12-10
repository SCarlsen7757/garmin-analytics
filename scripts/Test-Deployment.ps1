param([Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9_.-]*$')][string]$Version)
$ErrorActionPreference = 'Stop'
$project = 'garmin-smoke-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
$directory = Join-Path ([IO.Path]::GetTempPath()) $project
$null = New-Item -ItemType Directory -Path $directory
Copy-Item (Join-Path $PSScriptRoot '../compose.release.yaml') (Join-Path $directory 'compose.release.yaml')
[IO.File]::WriteAllText((Join-Path $directory '.env'), "APP_VERSION=$Version`nPOSTGRES_PASSWORD=smoke-only-password`nGARMIN_API_KEY=smoke-not-a-real-key`n")
[IO.File]::WriteAllText((Join-Path $directory 'smoke.yaml'), "services:`n  backend:`n    environment:`n      DisableWorker: 'true'`n")
$compose = @('compose', '--project-name', $project, '--env-file', (Join-Path $directory '.env'), '-f', (Join-Path $directory 'compose.release.yaml'), '-f', (Join-Path $directory 'smoke.yaml'))
function Invoke-Compose {
    & docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw "Compose failed: $($args[0])" }
}
try {
    # Never connect to Garmin, and never touch an application database.
    Invoke-Compose config --quiet
    Invoke-Compose pull db
    Invoke-Compose up -d --no-build --pull never --wait --wait-timeout 180 db backend frontend
    $dbId = Invoke-Compose ps -q db
    $mounts = (& docker inspect --format '{{json .Mounts}}' $dbId | ConvertFrom-Json)
    if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect database mounts.' }
    if (@($mounts | Where-Object Type -eq 'volume').Count -gt 0 -or
        @($mounts | Where-Object { $_.Type -eq 'bind' -and $_.Destination -eq '/var/lib/postgresql' }).Count -ne 1) {
        throw 'PostgreSQL must use a bind mount and no Docker volumes.'
    }
    foreach ($id in (Invoke-Compose ps -q)) {
        $service = & docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' $id
        $bindings = & docker inspect --format '{{json .HostConfig.PortBindings}}' $id | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect published ports.' }
        $published = @($bindings.PSObject.Properties.Value | Where-Object { $_ })
        if ($service -eq 'frontend') {
            if ($published.Count -ne 1 -or $published[0].HostIp -ne '127.0.0.1') { throw 'The frontend must publish one port, bound to 127.0.0.1 by default.' }
        } elseif ($published.Count -gt 0) { throw "$service published a host port." }
    }
    $check = @'
import http from 'node:http';
const assert = (condition, message) => { if (!condition) throw new Error(message); };
for (const path of ['/', '/api/health', '/api/metrics', '/api/config', '/api/overview', '/api/system', '/api/routes']) {
  const response = await fetch(`http://127.0.0.1:3000${path}`);
  assert(response.ok, `${path}: ${response.status}`);
  if (path.startsWith('/api/')) assert(response.headers.get('cache-control')?.includes('no-store'), `${path}: caching enabled`);
}
const denied = await fetch('http://127.0.0.1:3000/api/sync', {method: 'POST', headers: {'Content-Type': 'application/json', 'Origin': 'https://untrusted.example', 'Sec-Fetch-Site': 'cross-site'}, body: '{"ifStale":false}'});
assert(denied.status === 403, `Cross-site POST: ${denied.status}`);
// Use node:http so the Host header accurately simulates a reverse proxy that preserves the Host header.
const accepted = await new Promise((resolve, reject) => {
  const request = http.request({hostname: '127.0.0.1', port: 3000, path: '/api/sync', method: 'POST', headers: {'Content-Type': 'application/json', 'Host': 'garmin.example.com', 'Origin': 'https://garmin.example.com'}}, response => {
    response.resume();
    response.on('end', () => resolve(response.statusCode));
  });
  request.on('error', reject);
  request.end('{"ifStale":false}');
});
assert(accepted === 200, `Same-origin POST: ${accepted}`);
console.log('Deployment routes, readiness, caching, and origin checks passed.');
'@
    $check | & docker @compose exec -T frontend node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw 'Deployment HTTP checks failed.' }
    # The accepted request writes a durable job while the worker is disabled.
    $sql = 'SELECT count(*) FROM "Jobs";'
    $before = $sql | & docker @compose exec -T db psql -U garmin -d garmin -At -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Unable to read persisted jobs.' }
    if ([int]$before -lt 1) { throw 'No persisted sync job was found.' }
    Invoke-Compose up -d --no-build --pull never --force-recreate --wait --wait-timeout 180 db backend frontend
    $after = $sql | & docker @compose exec -T db psql -U garmin -d garmin -At -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Unable to read jobs after recreation.' }
    if ($before -ne $after) { throw 'Sync jobs did not survive container recreation.' }
    Write-Host 'Deployment smoke test passed, including bind-mounted persistence.'
} finally {
    & docker @compose down --remove-orphans
    if ($LASTEXITCODE -ne 0) { Write-Warning "Smoke stack cleanup failed: $project" }
    # Bind-mounted PostgreSQL files can be owned by a Linux container user.
    # Leave this isolated temporary directory for the host's normal temp cleanup.
}
