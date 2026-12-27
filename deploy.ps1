# Publishes Karaokay to the VPS: a Docker stack on 127.0.0.1:<port>, reached via https://<domain>/<path>/
# Songs and scores live in <stack>/data and are never touched by this script.
# Usage:  .\deploy.ps1            (test, build and publish)
#         .\deploy.ps1 -DryRun    (test, build and write the remote script, but contact no server)
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$file = Join-Path $PSScriptRoot 'deploy.json'
if (-not (Test-Path $file)) { throw 'deploy.json is missing. Copy deploy.example.json to deploy.json and fill it in.' }
$cfg = Get-Content -Raw -Encoding UTF8 $file | ConvertFrom-Json
if ($cfg.path -notmatch '^[a-z0-9-]+$') { throw "Invalid path in deploy.json: $($cfg.path)" }
if ($cfg.stack -notmatch '^/[\w./-]*karaokay[\w./-]*$') { throw 'stack must be an absolute path that contains "karaokay"' }
if ($cfg.nginxConf -notmatch '^/[\w./-]+\.conf$') { throw 'nginxConf must be an absolute path to a .conf file' }
if ($cfg.listing -and $cfg.listing -notmatch '^/[\w./-]+/karaokay$') { throw 'listing must be an absolute path that ends with /karaokay' }
if ("$($cfg.port)" -notmatch '^\d{4,5}$') { throw 'port must be a number' }
if ("$($cfg.password)".Length -lt 6 -or $cfg.password -match "['\r\n]") { throw 'Choose a password in deploy.json: at least 6 characters, without apostrophes.' }
if (-not $cfg.workerKey) {
  $bytes = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $cfg.workerKey = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  [IO.File]::WriteAllText($file, ($cfg | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}
if ($cfg.workerKey -notmatch '^\w{16,}$') { throw 'workerKey must be at least 16 letters and digits' }
function Invoke-Native([string]$exe, [string[]]$argv) { & $exe @argv; if ($LASTEXITCODE -ne 0) { throw "$exe failed (code $LASTEXITCODE)" } }

if (-not (Test-Path node_modules)) { Invoke-Native 'npm' @('install', '--no-audit', '--no-fund') }
$tests = 'tools/test-score.mjs', 'tools/test-ultrastar.mjs', 'tools/test-jobs.mjs', 'tools/test-catalog.mjs', 'tools/test-group.mjs', 'tools/test-folder.mjs', 'tools/test-playlist.mjs', 'tools/test-admin.mjs', 'tools/test-store.mjs', 'tools/test-mics.mjs', 'tools/test-contest.mjs', 'tools/test-sections.mjs', 'tools/test-purify.mjs', 'tools/test-align.mjs', 'tools/test-solo.mjs', 'tools/test-net.mjs', 'tools/test-learn.mjs', 'tools/test-edit.mjs', 'tools/test-vibrato.mjs', 'tools/test-sync.mjs', 'tools/test-keep.mjs', 'tools/test-retune.mjs' | ForEach-Object { $p = Start-Process node $_ -NoNewWindow -PassThru; $null = $p.Handle; $p }
$tests | ForEach-Object { $_.WaitForExit() }
# The sound test uses all the processor it can get, and would starve the tests above that play in real time
$p = Start-Process node 'tools/test-dsp.mjs' -NoNewWindow -PassThru; $null = $p.Handle; $p.WaitForExit(); $tests = @($tests) + $p
if ($tests | Where-Object { $_.ExitCode -ne 0 }) { throw 'The tests failed. Nothing was published.' }
Invoke-Native 'node' @('tools/build.mjs')

$tmp = Join-Path $env:TEMP "karaokay-deploy-$PID"
New-Item -ItemType Directory -Force $tmp | Out-Null
try {
  $tar = Join-Path $tmp 'karaokay-app.tar.gz'
  Invoke-Native "$env:SystemRoot\System32\tar.exe" @('-czf', $tar, '-C', 'dist', '.')
  $envFile = Join-Path $tmp 'karaokay.env'
  [IO.File]::WriteAllText($envFile, "SITE_PASSWORD='$($cfg.password)'`nWORKER_KEY='$($cfg.workerKey)'`n", (New-Object Text.UTF8Encoding $false))
  $remote = @'
set -e
umask 022
HERE=$(cd "$(dirname "$0")" && pwd)
STACK='@STACK@'; CONF='@CONF@'; PORT='@PORT@'; LIST='@LIST@'
if [ -e "$CONF" ] && ! head -n 1 "$CONF" | grep -q '^# Karaokay'; then echo "$CONF exists and belongs to something else. Choose another nginxConf."; exit 1; fi
if [ -e "$STACK/compose.yaml" ] && ! grep -q 'karaokay:' "$STACK/compose.yaml"; then echo "$STACK belongs to something else. Choose another stack."; exit 1; fi
mkdir -p "$STACK/data" "$STACK/app.new"
find "$STACK/app.new" -mindepth 1 -delete
tar -xzf "$HERE/karaokay-app.tar.gz" -C "$STACK/app.new" --no-same-owner
rm -rf "$STACK/app.old"; if [ -d "$STACK/app" ]; then mv "$STACK/app" "$STACK/app.old"; fi; mv "$STACK/app.new" "$STACK/app"
install -m 600 "$HERE/karaokay.env" "$STACK/karaokay.env"
chown -R 1000:1000 "$STACK/app" "$STACK/data" "$STACK/karaokay.env"
cat > "$STACK/compose.yaml" <<'YAML'
services:
  karaokay:
    image: node:22-alpine
    user: "1000:1000"
    restart: unless-stopped
    ports:
      - 127.0.0.1:@PORT@:@PORT@
    working_dir: /app
    environment:
      PORT: "@PORT@"
      NODE_ENV: production
      DATA_DIR: /data
      GROUP_HUB: "@HUB@"
      HOME: /tmp
    volumes:
      - ./app:/app
      - ./data:/data
      - ./karaokay.env:/run/karaokay.env:ro
    # The secrets are read from the file, not set as container settings: those can be read through the Docker API
    command: sh -c "npm install --omit=dev --no-audit --no-fund && set -a && . /run/karaokay.env && set +a && exec node server/server.js"
YAML
CONFBAK="$HERE/nginx.bak"; if [ -e "$CONF" ]; then cp "$CONF" "$CONFBAK"; fi
cat > "$CONF" <<'NGINX'
# Karaokay (Docker stack on 127.0.0.1:@PORT@)
location = /@PATH@ { return 301 /@PATH@/; }
location ^~ /@PATH@/ {
    set $karaokay_proto $scheme;
    if ($http_x_forwarded_proto = "https") { set $karaokay_proto https; }
    proxy_pass http://127.0.0.1:@PORT@/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $karaokay_proto;
    proxy_set_header X-Karaokay-Path /@PATH@;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_request_buffering off;
    client_max_body_size 160m;
}
NGINX
cd "$STACK" && docker compose up -d --force-recreate
OK=
for i in $(seq 1 45); do
  if wget -qO- "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 || curl -fs "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then OK=1; break; fi
  sleep 2
done
if [ -z "$OK" ]; then docker compose logs --tail 30; echo "The server did not start. The previous version is in $STACK/app.old"; exit 1; fi
if ! nginx -t; then
  if [ -e "$CONFBAK" ]; then cp "$CONFBAK" "$CONF"; else rm -f "$CONF"; fi
  echo "nginx rejected the config. The previous one was restored and nginx was not reloaded."; exit 1
fi
systemctl reload nginx
# The games page lists every folder that has a manifest. The app itself serves the address, this folder only announces it.
if [ -n "$LIST" ]; then
  if [ -e "$LIST" ] && ! grep -q '"Karaokay"' "$LIST/manifest.webmanifest" 2>/dev/null; then echo "$LIST belongs to something else and was left alone."; exit 1; fi
  rm -rf "$LIST.new"; mkdir "$LIST.new"; cp "$STACK/app/public/manifest.webmanifest" "$STACK/app/public/icon.svg" "$LIST.new/"
  chmod 755 "$LIST.new"; chmod 644 "$LIST.new"/*; chown -R --reference="$(dirname "$LIST")/games" "$LIST.new"
  rm -rf "$LIST"; mv "$LIST.new" "$LIST"
fi
if nginx -T 2>/dev/null | grep -q '^# Karaokay (Docker'; then echo "Server running on port $PORT"; else echo "NOTE: add this line to the server block for @DOMAIN@ and reload nginx:  include $CONF;"; fi
'@
  $remote = $remote.Replace('@STACK@', $cfg.stack).Replace('@CONF@', $cfg.nginxConf).Replace('@PORT@', "$($cfg.port)").Replace('@PATH@', $cfg.path).Replace('@DOMAIN@', $cfg.domain).Replace('@HUB@', "$([int][bool]$cfg.hub)").Replace('@LIST@', "$($cfg.listing)")
  $script = Join-Path $tmp 'karaokay-remote.sh'
  [IO.File]::WriteAllText($script, ($remote -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding $false))
  if ($DryRun) { Copy-Item $script (Join-Path $PSScriptRoot 'dist/remote.sh'); Write-Host 'Dry run: nothing was sent. The remote script is in dist/remote.sh'; return }
  $ssh = @('-i', ($cfg.key -replace '^~', $HOME), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new'); $target = "$($cfg.user)@$($cfg.server)"
  # A private folder, so that no other user on the server can read the password file
  Invoke-Native 'ssh' ($ssh + @($target, 'umask 077; mkdir -p .karaokay-deploy; chmod 700 .karaokay-deploy'))
  Invoke-Native 'scp' ($ssh + @($tar, $envFile, $script, "${target}:.karaokay-deploy/"))
  Invoke-Native 'ssh' ($ssh + @($target, 'sh .karaokay-deploy/karaokay-remote.sh; rc=$?; rm -rf .karaokay-deploy; exit $rc'))
  Write-Host "Published: https://$($cfg.domain)/$($cfg.path)/   Start the analysis computer with: npm run worker"
} finally { Remove-Item -Recurse -Force $tmp }
