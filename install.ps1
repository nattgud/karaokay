# Installerar, uppdaterar, flyttar eller avinstallerar Karaokay-servern i Windows. Kräver inte administratör. Samma rad gör allt:
#   irm https://raw.githubusercontent.com/nattgud/karaokay/main/install.ps1 | iex
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $zip = if ($env:KARAOKAY_ZIP) { $env:KARAOKAY_ZIP } else { 'https://github.com/nattgud/karaokay/archive/refs/heads/main.zip' }
  $reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KaraokayServer'; $utf8 = New-Object Text.UTF8Encoding $false; $bom = New-Object Text.UTF8Encoding $true
  $svar = New-Object Collections.Queue; if ($env:KARAOKAY_SVAR) { $env:KARAOKAY_SVAR.Split('|') | ForEach-Object { $svar.Enqueue($_) } } # för automatiska prov
  function Step($t) { Write-Host "`n$t" -ForegroundColor Cyan }
  function Ask($t) { if ($svar.Count) { return $svar.Dequeue() }; Read-Host $t }
  function Test-Taken($p, $mark) { (Test-Path $p) -and (Get-ChildItem -Force $p) -and -not ($mark | Where-Object { Test-Path (Join-Path $p $_) }) }
  function Pick($what, $default) {
    Write-Host "`n$what" -ForegroundColor Yellow; Write-Host "  $default"
    while ($true) {
      $a = "$(Ask 'Enter = den mappen, V = välj en annan')".Trim(' ', '"'); if (-not $a) { return $default }
      if ($a -eq 'v') { Add-Type -AssemblyName System.Windows.Forms; $w = New-Object Windows.Forms.FolderBrowserDialog; $w.Description = "$what En egen mapp skapas där du väljer."; if ("$($w.ShowDialog((New-Object Windows.Forms.Form -Property @{ TopMost = $true })))" -ne 'OK') { continue }; $a = $w.SelectedPath }
      if ($a -notmatch '^[A-Za-z]:\\') { Write-Host 'Skriv hela sökvägen, till exempel D:\Karaoke.'; continue }
      $leaf = Split-Path $default -Leaf; if ((Split-Path $a -Leaf) -ne $leaf) { $a = Join-Path $a $leaf }; Write-Host "  $a"; return $a
    }
  }
  function Stop-Server { Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith("$root\") } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Milliseconds 800 }
  try {
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'Datorn behöver 64-bitars Windows.' }
    Write-Host 'Karaokay: servern på den här datorn' -ForegroundColor Yellow
    $root = $null; if (Test-Path $reg) { $root = (Get-ItemProperty $reg).InstallLocation }; $what = 'ny'
    if ($root -and (Test-Path "$root\local.json")) {
      Write-Host "Karaokay finns i $root"; $a = Ask 'Enter = uppdatera, F = flytta låtbiblioteket, A = avinstallera'; $what = if ($a -like 'f*') { 'flytta' } elseif ($a -like 'a*') { 'avinstallera' } else { 'uppdatera' }
    }
    if ($what -eq 'avinstallera') { & powershell -NoProfile -ExecutionPolicy Bypass -File "$root\avinstallera.ps1"; return }
    if ($what -eq 'flytta') {
      $c = [IO.File]::ReadAllText("$root\local.json") | ConvertFrom-Json; $old = $c.songs; Write-Host "Låtarna ligger nu i $old"; $new = Pick 'Vart ska låtbiblioteket flyttas?' (Join-Path $root 'Karaokay-låtar')
      if ($new -eq $old -or "$new\".StartsWith("$old\")) { throw 'Välj en annan mapp än den gamla.' }; if (Test-Taken $new '.karaokay') { throw 'Mappen används redan till annat.' }
      Stop-Server; Step 'Kopierar låtarna'; & robocopy $old $new /E /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null; if ($LASTEXITCODE -ge 8) { throw 'Det gick inte att kopiera. Låtarna ligger kvar på den gamla platsen.' }
      $c.songs = $new; [IO.File]::WriteAllText("$root\local.json", ($c | ConvertTo-Json), $utf8)
      Get-ChildItem -Directory $old | Where-Object { (Test-Path "$($_.FullName)\song.json") -and (Test-Path "$new\$($_.Name)\song.json") } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force }; Remove-Item "$old\.karaokay" -Force; if (-not (Get-ChildItem -Force $old)) { Remove-Item $old -Force }
      Write-Host "`nKlart! Låtarna ligger nu i $new. Starta Karaokay från skrivbordet igen." -ForegroundColor Green; return
    }
    if ($what -eq 'ny') {
      $root = Pick 'Var ska servern ligga?' (Join-Path $env:LOCALAPPDATA 'Karaokay-server'); if (Test-Taken $root 'avinstallera.ps1', 'Karaokay-låtar') { throw "Mappen $root används redan till annat." }
      $songs = Pick 'Var ska låtbiblioteket ligga? Varje låt tar ungefär 35 MB.' (Join-Path $root 'Karaokay-låtar'); if (Test-Taken $songs '.karaokay') { throw "Mappen $songs används redan till annat." }
    }
    New-Item -ItemType Directory -Force $root | Out-Null; if ($what -eq 'uppdatera') { Stop-Server }
    # Avinstallationen skrivs först, så att även en avbruten installation går att ta bort
    [IO.File]::WriteAllText("$root\avinstallera.ps1", @'
# Avinstallerar Karaokay-servern. Startas från Installerade appar i Windows.
$ErrorActionPreference = 'Stop'; $root = $PSScriptRoot; Set-Location $env:TEMP; Add-Type -AssemblyName System.Windows.Forms
$svar = New-Object Collections.Queue; if ($env:KARAOKAY_AVSVAR) { $env:KARAOKAY_AVSVAR.Split('|') | ForEach-Object { $svar.Enqueue($_) } }
function Box($t, $b, $i) { if ($env:KARAOKAY_AVSVAR) { Write-Host $t; if ($svar.Count) { return $svar.Dequeue() }; return 'OK' }; [string][Windows.Forms.MessageBox]::Show((New-Object Windows.Forms.Form -Property @{ TopMost = $true }), $t, 'Karaokay', $b, $i) }
try {
  $songs = $null; if (Test-Path "$root\local.json") { $songs = ([IO.File]::ReadAllText("$root\local.json") | ConvertFrom-Json).songs }
  if ((Box 'Vill du avinstallera Karaokay-servern? Topplistor och inställningar tas bort.' 'YesNo' 'Question') -ne 'Yes') { return }
  $keep = $true; $l = @(); if ($songs -and (Test-Path "$songs\.karaokay")) { $l = @(Get-ChildItem -Directory $songs | Where-Object { Test-Path "$($_.FullName)\song.json" }); $a = Box "Vill du behålla låtarna i ${songs}? De är $($l.Count) stycken." 'YesNoCancel' 'Question'; if ($a -notin 'Yes', 'No') { return }; $keep = $a -eq 'Yes' }
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith("$root\") } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 1
  if (-not $keep) { $l | ForEach-Object { Remove-Item $_.FullName -Recurse -Force }; Remove-Item "$songs\.karaokay" -Force; if (-not (Get-ChildItem -Force $songs)) { Remove-Item $songs -Force } }
  foreach ($d in 'Desktop', 'Programs') { $k = Join-Path ([Environment]::GetFolderPath($d)) 'Karaokay.lnk'; if (Test-Path $k) { Remove-Item $k -Force } }
  foreach ($n in 'app', 'app.ny', 'node', 'data', 'temp', 'local.json', 'avinstallera.ps1') { if (Test-Path "$root\$n") { Remove-Item "$root\$n" -Recurse -Force } }
  if (-not (Get-ChildItem -Force $root)) { Remove-Item $root -Force }
  $r = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KaraokayServer'; if (Test-Path $r) { Remove-Item $r -Recurse -Force }
  $null = Box "Karaokay är avinstallerat.$(if ($keep -and $l.Count) { " Låtarna finns kvar i $songs." })" 'OK' 'Information'
} catch { $null = Box "Det gick inte: $($_.Exception.Message)`n`nFörsök igen." 'OK' 'Error' }
'@, $bom)
    New-Item -Force $reg | Out-Null; $un = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\avinstallera.ps1`""
    foreach ($p in @{ DisplayName = 'Karaokay (server)'; Publisher = 'Karaokay'; InstallLocation = $root; UninstallString = $un; DisplayIcon = "$root\node\node.exe" }.GetEnumerator()) { Set-ItemProperty $reg $p.Key $p.Value }; foreach ($p in 'NoModify', 'NoRepair') { New-ItemProperty $reg $p -Value 1 -PropertyType DWord -Force | Out-Null }
    if ($what -eq 'ny') { New-Item -ItemType Directory -Force $songs | Out-Null; [IO.File]::WriteAllText("$songs\.karaokay", '', $utf8); [IO.File]::WriteAllText("$root\local.json", (@{ songs = $songs } | ConvertTo-Json), $utf8) }

    $tmp = "$root\temp"; if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }; New-Item -ItemType Directory $tmp | Out-Null; Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (-not (Test-Path "$root\node\node.exe")) {
      Step '1/3  Hämtar Node.js'
      $v = ((Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts } | Select-Object -First 1).version; $n = "node-$v-win-x64"
      Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$v/$n.zip" -OutFile "$tmp\node.zip"; $sum = "$(Invoke-RestMethod "https://nodejs.org/dist/$v/SHASUMS256.txt")" -split "`n" | Where-Object { $_.Trim().EndsWith(" $n.zip") }
      if (-not $sum -or (Get-FileHash "$tmp\node.zip").Hash -ne ("$sum" -split '\s')[0]) { throw 'Node.js hämtades inte rätt.' }
      [IO.Compression.ZipFile]::ExtractToDirectory("$tmp\node.zip", "$tmp\n"); if (Test-Path "$root\node") { Remove-Item "$root\node" -Recurse -Force }; Move-Item "$tmp\n\$n" "$root\node"
    }
    Step '2/3  Hämtar Karaokay'
    if (Test-Path $zip -ErrorAction SilentlyContinue) { Copy-Item $zip "$tmp\k.zip" } else { Invoke-WebRequest -UseBasicParsing $zip -OutFile "$tmp\k.zip" }
    [IO.Compression.ZipFile]::ExtractToDirectory("$tmp\k.zip", "$tmp\k"); if (Test-Path "$root\app.ny") { Remove-Item "$root\app.ny" -Recurse -Force }; Move-Item (Get-ChildItem -Directory "$tmp\k" | Select-Object -First 1).FullName "$root\app.ny"
    $path = $env:PATH; $env:PATH = "$root\node;$path"; Push-Location "$root\app.ny"; try { $ErrorActionPreference = 'Continue'; & "$root\node\npm.cmd" ci --omit=dev --no-audit --no-fund --loglevel=error --no-update-notifier --cache "$tmp\npm" | Out-Null; $ok = $LASTEXITCODE } finally { $ErrorActionPreference = 'Stop'; Pop-Location; $env:PATH = $path }; if ($ok -ne 0) { throw 'Kunde inte hämta serverns delar.' }
    if (Test-Path "$root\app") { Remove-Item "$root\app" -Recurse -Force }; Move-Item "$root\app.ny" "$root\app"; Remove-Item $tmp -Recurse -Force

    Step '3/3  Skapar genvägar'
    $arg = "`"$root\app\tools\local.mjs`" --open"
    if (-not $env:KARAOKAY_NO_AUTOSTART) {
      $sh = New-Object -ComObject WScript.Shell; foreach ($d in 'Desktop', 'Programs') { $s = $sh.CreateShortcut((Join-Path ([Environment]::GetFolderPath($d)) 'Karaokay.lnk')); $s.TargetPath = "$root\node\node.exe"; $s.Arguments = $arg; $s.WorkingDirectory = $root; $s.Description = 'Starta Karaokay'; $s.Save() }
      Start-Process "$root\node\node.exe" $arg -WorkingDirectory $root
    }
    Write-Host "`nKlart! Starta Karaokay från skrivbordet. Fönstret som öppnas är servern: stäng det när ni har sjungit klart." -ForegroundColor Green
    Write-Host 'Frågar Windows om nätverket, tryck Tillåt, så att mobilerna når spelet. För nya låtar: starta ett rum och öppna Adminpanel, Datorer.'
    Write-Host 'Kör samma rad igen för att uppdatera eller flytta låtarna. Avinstallera under Installerade appar i Windows.'
  } catch { Write-Host "`nDet gick inte: $($_.Exception.Message)" -ForegroundColor Red; Write-Host 'Kör samma rad igen för att försöka på nytt.' }
}
