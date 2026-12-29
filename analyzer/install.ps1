# Kopplar den här datorn till Karaokay som analysdator. Kräver inte administratör. Allt hamnar i en egen mapp.
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $url = '@URL@'; $code = '@CODE@'
  $reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KaraokayAnalysdator'; $std = Join-Path $env:LOCALAPPDATA 'Karaokay'
  $root = if ($env:KARAOKAY_HOME) { $env:KARAOKAY_HOME } elseif ((Test-Path $reg) -and (Test-Path (Join-Path (Get-ItemProperty $reg).InstallLocation 'config.json'))) { (Get-ItemProperty $reg).InstallLocation } else { $null }
  if (-not $root) {
    Write-Host 'Var ska analysprogrammet ligga? Det tar 3 till 8 GB.' -ForegroundColor Yellow; Write-Host "  $std"
    while (-not $root) {
      $a = "$(Read-Host 'Enter = den mappen, V = välj en annan')".Trim(' ', '"'); if (-not $a) { $root = $std; break }
      if ($a -eq 'v') { Add-Type -AssemblyName System.Windows.Forms; $w = New-Object Windows.Forms.FolderBrowserDialog; $w.Description = 'Var ska analysprogrammet ligga? Mappen Karaokay skapas där du väljer.'; if ("$($w.ShowDialog((New-Object Windows.Forms.Form -Property @{ TopMost = $true })))" -ne 'OK') { continue }; $a = $w.SelectedPath }
      if ($a -notmatch '^[A-Za-z]:\\') { Write-Host 'Skriv hela sökvägen, till exempel D:\Program.'; continue }
      if ((Split-Path $a -Leaf) -ne 'Karaokay') { $a = Join-Path $a 'Karaokay' }
      if ((Test-Path $a) -and (Get-ChildItem -Force $a | Where-Object Name -notin 'Karaokay-låtar', 'Karaokay-inspelningar') -and -not (Test-Path "$a\avinstallera.ps1")) { Write-Host "$a används redan till annat. Välj en annan mapp."; continue }; $root = $a
    }
  }
  Write-Host "Mapp: $root"
  $app = Join-Path $root 'app'; $venv = Join-Path $root 'venv'; $py = Join-Path $venv 'Scripts\python.exe'; $uv = Join-Path $root 'uv.exe'; $conf = Join-Path $root 'config.json'
  $utf8 = New-Object Text.UTF8Encoding $false
  function Step($t) { Write-Host "`n$t" -ForegroundColor Cyan }
  function Run($exe, [string[]]$a) { & $exe @a; if ($LASTEXITCODE -ne 0) { throw "$(Split-Path $exe -Leaf) misslyckades (kod $LASTEXITCODE)" } }
  try {
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'Datorn behöver 64-bitars Windows.' }
    New-Item -ItemType Directory -Force $app | Out-Null
    $gpu = $null; try { $gpu = (& nvidia-smi --query-gpu=name --format=csv,noheader | Select-Object -First 1) } catch {}
    Write-Host 'Karaokay: kopplar den här datorn' -ForegroundColor Yellow
    if ($gpu) { Write-Host "Grafikkort: $gpu" } else { Write-Host 'Inget Nvidia-kort hittades. Datorn fungerar ändå, men är långsammare.' }
    $gb = if ($gpu) { 12 } else { 6 }
    $free = [math]::Floor((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($root))).AvailableFreeSpace / 1GB)
    if ($free -lt $gb) { throw "Det behövs $gb GB ledigt utrymme, men det finns bara $free GB." }

    # Avinstallationen skrivs först, så att även en avbruten installation går att ta bort
    [IO.File]::WriteAllText((Join-Path $root 'avinstallera.ps1'), @'
# Avinstallerar analysprogrammet. Startas från Installerade appar i Windows.
$ErrorActionPreference = 'Stop'; $root = $PSScriptRoot; Set-Location $env:TEMP; Add-Type -AssemblyName System.Windows.Forms
function Box($t, $b, $i) { if ($env:KARAOKAY_AVSVAR) { Write-Host $t; return $env:KARAOKAY_AVSVAR }; [string][Windows.Forms.MessageBox]::Show((New-Object Windows.Forms.Form -Property @{ TopMost = $true }), $t, 'Karaokay', $b, $i) }
try {
  $q = 'Vill du avinstallera Karaokays analysprogram? Låtarna i spelet påverkas inte.'
  $takes = @()
  if (Test-Path "$root\lagring.json") {
    $takes = @((Get-Content -Raw -Encoding UTF8 "$root\lagring.json" | ConvertFrom-Json).takes | Where-Object { $_ -and (Split-Path $_ -Leaf) -eq 'Karaokay-inspelningar' -and (Test-Path $_) })
    $m = (Get-Content -Raw -Encoding UTF8 "$root\lagring.json" | ConvertFrom-Json); $m = @(@($m.place) + @($m.old) | Where-Object { $_ -and (Test-Path $_) -and (Get-ChildItem $_ -Directory) })
    if ($m) { $q = "Den här datorn har spelets låtar i $($m -join ' och '). De raderas inte, men går inte att spela när programmet är borta.`n`nVill du ha dem kvar i spelet, välj Nej och flytta dem först i Adminpanel, Datorer.`n`nAvinstallera ändå?" }
  }
  if ((Box $q 'YesNo' 'Question') -ne 'Yes') { return }
  $c = $null; if (Test-Path "$root\config.json") { $c = Get-Content -Raw -Encoding UTF8 "$root\config.json" | ConvertFrom-Json }
  Get-CimInstance Win32_Process -Filter "Name='python.exe' or Name='pythonw.exe' or Name='deno.exe'" | Where-Object { ($_.ExecutablePath -and $_.ExecutablePath.StartsWith("$root\")) -or ($_.CommandLine -and $_.CommandLine.Contains("$root\app\")) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 1
  if ($c) { try { $null = Invoke-RestMethod -Method Post "$($c.url)/worker/leave" -Headers @{ Authorization = "Bearer $($c.key)" } -TimeoutSec 10 } catch {}; if ($c.start -and (Test-Path $c.start)) { Remove-Item $c.start -Force } }
  $menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Karaokay analysdator.lnk'; if ((Test-Path $menu) -and (New-Object -ComObject WScript.Shell).CreateShortcut($menu).Arguments.Contains("$root\app\")) { Remove-Item $menu -Force }
  # Mikrofonljudet ska inte bli kvar när inget längre raderar det efter en vecka. Bara spelets egna filer rörs.
  foreach ($t in $takes) { Get-ChildItem $t -Directory | Where-Object Name -match '^\d{4}(-\d\d){5}-[A-Z0-9]{1,8}$' | ForEach-Object { Get-ChildItem $_.FullName -File | Where-Object Name -match '^(take\.json|\d{1,6}\.mic|svar\.json|sent)(\.part)?$' | Remove-Item -Force; if (-not (Get-ChildItem -Force $_.FullName)) { Remove-Item $_.FullName } }; if (-not (Get-ChildItem -Force $t)) { Remove-Item $t } }
  foreach ($n in 'app', 'larande', 'venv', 'python', 'cache', 'modeller', 'uv.exe', 'uvx.exe', 'uvw.exe', 'lock', 'logg.txt', 'logg.txt.old', 'yt-dlp.txt', 'lagring.json', 'config.json', 'avinstallera.ps1') { if (Test-Path "$root\$n") { Remove-Item "$root\$n" -Recurse -Force } }
  if (-not (Get-ChildItem -Force $root)) { Remove-Item $root -Force }
  $r = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KaraokayAnalysdator'; if ((Test-Path $r) -and (Get-ItemProperty $r).InstallLocation -eq $root) { Remove-Item $r -Recurse -Force }
  $null = Box 'Analysprogrammet är avinstallerat och datorn är bortkopplad från spelet.' 'OK' 'Information'
} catch { $null = Box "Det gick inte: $($_.Exception.Message)`n`nFörsök igen." 'OK' 'Error' }
'@, (New-Object Text.UTF8Encoding $true))
    New-Item -Force $reg | Out-Null; $un = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\avinstallera.ps1`""
    foreach ($p in @{ DisplayName = 'Karaokay (analysdator)'; Publisher = 'Karaokay'; InstallLocation = $root; UninstallString = $un; DisplayIcon = "$venv\Scripts\pythonw.exe" }.GetEnumerator()) { Set-ItemProperty $reg $p.Key $p.Value }; foreach ($p in 'NoModify', 'NoRepair') { New-ItemProperty $reg $p -Value 1 -PropertyType DWord -Force | Out-Null }

    # Körs installationen igen stannar vi det som redan är igång från den här mappen
    Get-CimInstance Win32_Process -Filter "Name='python.exe' or Name='pythonw.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($app) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

    Step '1/4  Hämtar Python'
    if (-not (Test-Path $uv)) { $env:UV_INSTALL_DIR = $root; $env:UV_NO_MODIFY_PATH = '1'; Invoke-RestMethod 'https://astral.sh/uv/install.ps1' | Invoke-Expression | Out-Null }
    $env:UV_PYTHON_INSTALL_DIR = Join-Path $root 'python'; $env:UV_CACHE_DIR = Join-Path $root 'cache'
    if (-not (Test-Path $py)) { Run $uv @('venv', '--quiet', '--python', '3.13', '--managed-python', $venv) }

    Step '2/4  Hämtar analysprogrammet (det här tar en stund)'
    if (-not (Test-Path $conf) -or (Get-Content -Raw $conf | ConvertFrom-Json).url -ne $url) {
      $pair = Invoke-RestMethod -Method Post "$url/dator/$code" -ContentType 'application/json; charset=utf-8' -Body $utf8.GetBytes((@{ name = $env:COMPUTERNAME } | ConvertTo-Json))
      [IO.File]::WriteAllText($conf, (@{ url = $url; key = $pair.key; id = $pair.id; start = '' } | ConvertTo-Json), $utf8)
    }
    $c = Get-Content -Raw -Encoding UTF8 $conf | ConvertFrom-Json
    try { $b = Invoke-RestMethod "$url/worker/bundle" -Headers @{ Authorization = "Bearer $($c.key)" } }
    catch { Remove-Item $conf; throw 'Servern känner inte igen datorn. Kör raden en gång till.' }
    foreach ($f in $b.files.PSObject.Properties) { if ($f.Name -match '^[\w-]+\.(py|txt)$') { [IO.File]::WriteAllText((Join-Path $app $f.Name), $f.Value, $utf8) } }
    [IO.File]::WriteAllText((Join-Path $app 'version'), $b.v, $utf8)
    $index = if ($gpu) { 'cu128' } else { 'cpu' }
    Run $uv @('pip', 'install', '--python', $py, 'torch==2.7.1', 'torchaudio==2.7.1', '--index-url', "https://download.pytorch.org/whl/$index")
    Run $uv @('pip', 'install', '--python', $py, '-r', (Join-Path $app 'requirements.txt'))
    Remove-Item -Recurse -Force $env:UV_CACHE_DIR -ErrorAction SilentlyContinue

    Step '3/4  Hämtar modellerna och mäter hur snabb datorn är'
    $env:PYTHONIOENCODING = 'utf-8'; $had = $env:KARAOKAY_HOME; $env:KARAOKAY_HOME = $root; $old = [Console]::OutputEncoding; [Console]::OutputEncoding = [Text.Encoding]::UTF8
    Push-Location $app; try { $ErrorActionPreference = 'Continue'; & $py -W ignore -c 'import worker; worker.measure_speed()'; $ok = $LASTEXITCODE } finally { $ErrorActionPreference = 'Stop'; $env:KARAOKAY_HOME = $had; Pop-Location; [Console]::OutputEncoding = $old }
    if ($ok -ne 0) { throw 'Provkörningen misslyckades. Se felet ovan.' }

    Step '4/4  Startar'
    $pyw = Join-Path $venv 'Scripts\pythonw.exe'; $arg = '"' + (Join-Path $app 'runner.py') + '"'
    if (-not $env:KARAOKAY_NO_AUTOSTART) {
      $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Karaokay analysdator.lnk'
      $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath = $pyw; $s.Arguments = $arg; $s.WorkingDirectory = $root; $s.Save()
      $c.start = $lnk; [IO.File]::WriteAllText($conf, ($c | ConvertTo-Json), $utf8)
    }
    Start-Process $pyw $arg -WorkingDirectory $root
    Write-Host "`nKlart! Datorn är kopplad och startar själv när du loggar in i Windows." -ForegroundColor Green
    Write-Host "Ikonen vid klockan visar vad den gör. Där väljer du också om den ska starta med Windows."
    Write-Host "Avinstallera i Windows under Installerade appar: Karaokay (analysdator)."
  } catch { Write-Host "`nDet gick inte: $($_.Exception.Message)" -ForegroundColor Red; Write-Host 'Kör samma rad igen för att fortsätta där det slutade.' }
}
