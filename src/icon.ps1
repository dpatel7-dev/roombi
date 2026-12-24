# Puts roombi in the Start menu and on the desktop, then looks whether it's really there.
# Run by the installer, and by: roombi icon
# Says one line for each place: "ok <file>" or "no <place> <reason>"
param([string]$Root = (Join-Path $env:USERPROFILE '.roombi'))

$node = Join-Path $Root 'node\node.exe'
if (-not (Test-Path $node)) { $c = Get-Command node -ErrorAction SilentlyContinue; if ($c) { $node = $c.Source } }
$js = Join-Path $Root 'app\bin\roombi.js'
$cmd = Join-Path $Root 'bin\roombi.cmd'
$ico = Join-Path $Root 'app\web\roombi.ico'

# Nicest first. If something on this computer won't have one kind, the next one gets a go.
$kinds = @(
  @{ Target = (Join-Path $env:SystemRoot 'System32\conhost.exe'); Arguments = "--headless `"$node`" `"$js`" open" },
  @{ Target = $cmd; Arguments = 'open' }
)
$bad = 0
foreach ($place in 'Programs', 'Desktop') {
  $dir = [Environment]::GetFolderPath($place)
  if (-not $dir) { "no $place (Windows doesn't say where it is)"; $bad++; continue }
  $done = $false; $why = 'it disappeared again'
  try { if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null } } catch { $why = $_.Exception.Message }
  $file = Join-Path $dir 'roombi.lnk'
  foreach ($k in $kinds) {
    if ($done -or -not (Test-Path $k.Target)) { continue }
    try {
      $l = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
      $l.TargetPath = $k.Target; $l.Arguments = $k.Arguments; $l.IconLocation = "$ico,0"
      $l.WorkingDirectory = $Root; $l.WindowStyle = 7; $l.Description = 'Control your Roomba'
      $l.Save()
      Start-Sleep -Milliseconds 700
      $done = Test-Path $file
    } catch { $why = $_.Exception.Message }
  }
  if (-not $done) {
    # no shortcuts allowed at all: a web link works in both places too
    $file = Join-Path $dir 'roombi.url'
    try { Set-Content -Path $file -Encoding ASCII -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:7675/`r`nIconFile=$ico`r`nIconIndex=0"; $done = Test-Path $file } catch { $why = $_.Exception.Message }
  }
  if ($done) { "ok $file" } else { "no $place ($why)"; $bad++ }
}
exit $bad
