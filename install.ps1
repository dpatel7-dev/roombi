# roombi installer for Windows (PowerShell 5.1 or newer, Windows 10+).
#
#   curl.exe -fsSL https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.ps1 | powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::In.ReadToEnd() | iex"
#
# (or, in PowerShell:  irm https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.ps1 | iex )
#
# What it does - no admin rights, only for you:
#   1. downloads roombi into  %USERPROFILE%\.roombi\app
#   2. uses your Node.js if it is v18 or newer; otherwise downloads a private
#      copy into %USERPROFILE%\.roombi\node (your system is left alone)
#   3. creates the `roombi` command in %USERPROFILE%\.roombi\bin and adds that
#      folder to your user PATH
#   4. adds roombi to the Start menu and desktop, and starts it when you sign in
#      so timetables and your phone work (change your mind with: roombi off)
#
# Uninstall: roombi uninstall   (this deletes your saved data too)

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # makes downloads much faster on PowerShell 5.1

  $repo     = if ($env:ROOMBI_REPO)        { $env:ROOMBI_REPO }        else { 'dpatel7-dev/roombi' }
  $branch   = if ($env:ROOMBI_BRANCH)      { $env:ROOMBI_BRANCH }      else { 'main' }
  $root     = if ($env:ROOMBI_INSTALL_DIR) { $env:ROOMBI_INSTALL_DIR } else { Join-Path $env:USERPROFILE '.roombi' }
  $nodeDist = if ($env:ROOMBI_NODE_DIST)   { $env:ROOMBI_NODE_DIST }   else { 'https://nodejs.org/dist/latest-v24.x' }
  $binDir   = Join-Path $root 'bin'
  $appDir   = Join-Path $root 'app'
  $nodeDir  = Join-Path $root 'node'

  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  } catch { }

  function Say([string]$Text) { Write-Host "  > $Text" }

  function Test-Node([string]$Exe) {
    try {
      $v = & $Exe -p "process.versions.node.split('.')[0]" 2>$null
      return ([int]$v -ge 18)
    } catch {
      return $false
    }
  }

  # curl.exe comes with Windows 10 and is quicker than PowerShell's own downloader
  function Get-File([string]$Uri, [string]$OutFile) {
    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
      & curl.exe -fsSL --retry 2 -o $OutFile $Uri
      if ($LASTEXITCODE -eq 0) { return }
    }
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $OutFile
  }
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  Write-Host ''
  Write-Host "  Installing roombi from github.com/$repo"
  Write-Host ''

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('roombi-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp -Force | Out-Null

  try {
    # 1. roombi itself ---------------------------------------------------------
    Say 'Downloading roombi'
    $zip = Join-Path $tmp 'app.zip'
    try {
      Get-File "https://github.com/$repo/archive/refs/heads/$branch.zip" $zip
    } catch {
      throw "Couldn't download roombi from github.com/$repo. Is the repository public, and is your internet working?"
    }
    $unpacked = Join-Path $tmp 'unpacked'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $unpacked)
    $src = Get-ChildItem -Path $unpacked -Directory | Select-Object -First 1
    if (-not $src -or -not (Test-Path (Join-Path $src.FullName 'bin\roombi.js'))) {
      throw "The download doesn't look like roombi."
    }

    # 2. Node.js ---------------------------------------------------------------
    $privateNode = Join-Path $nodeDir 'node.exe'
    if ((Test-Path $privateNode) -and (Test-Node $privateNode)) {
      Say "Using roombi's private Node.js"
    } elseif ((Get-Command node -ErrorAction SilentlyContinue) -and (Test-Node 'node')) {
      Say "Using your Node.js ($(& node -v))"
    } else {
      if (-not [Environment]::Is64BitOperatingSystem) {
        throw 'roombi needs 64-bit Windows (or install Node.js 18+ yourself and run this again).'
      }
      Say 'Node.js 18+ not found - downloading a private copy (stays inside the roombi folder)'
      $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
      $sums = [string](Invoke-RestMethod -UseBasicParsing -Uri "$nodeDist/SHASUMS256.txt")
      $m = [regex]::Match($sums, "(?m)^([0-9a-f]{64})\s+(node-v[0-9.]+-win-$arch\.zip)\s*$")
      if (-not $m.Success) { throw "nodejs.org has no download for Windows $arch. Install Node.js 18+ yourself, then run this again." }
      $want = $m.Groups[1].Value
      $file = $m.Groups[2].Value
      $nodeZip = Join-Path $tmp 'node.zip'
      Get-File "$nodeDist/$file" $nodeZip
      $got = (Get-FileHash -Path $nodeZip -Algorithm SHA256).Hash.ToLower()
      if ($got -ne $want) { throw 'The Node.js download was damaged (checksum mismatch). Please try again.' }
      # roombi needs one file out of the thousands in there
      $nodeNew = Join-Path $tmp 'node'
      New-Item -ItemType Directory -Path $nodeNew -Force | Out-Null
      $z = [IO.Compression.ZipFile]::OpenRead($nodeZip)
      try {
        foreach ($e in $z.Entries) {
          if ($e.FullName -match '^[^/]+/(node\.exe|LICENSE)$') { [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $nodeNew $e.Name), $true) }
        }
      } finally { $z.Dispose() }
      if (-not (Test-Node (Join-Path $nodeNew 'node.exe'))) {
        throw "The downloaded Node.js doesn't run on this machine."
      }
      New-Item -ItemType Directory -Path $root -Force | Out-Null
      if (Test-Path $nodeDir) { Remove-Item -Recurse -Force $nodeDir }
      Move-Item -Path $nodeNew -Destination $nodeDir
    }

    # 3. Put everything in place ------------------------------------------------
    # an older roombi may be running: let it finish what it's saying first
    $old = Join-Path $binDir 'roombi.cmd'
    if (Test-Path $old) { try { & $old quit | Out-Null } catch { } }
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    New-Item -ItemType Directory -Path $binDir -Force | Out-Null
    if (Test-Path $appDir) { try { Remove-Item -Recurse -Force $appDir } catch { Start-Sleep -Seconds 2; Remove-Item -Recurse -Force $appDir } }
    Move-Item -Path $src.FullName -Destination $appDir

    $launcher = @'
@echo off
rem roombi launcher - written by install.ps1. Re-run the installer to recreate it.
setlocal
set "ROOMBI_ROOT=%~dp0.."
if exist "%ROOMBI_ROOT%\node\node.exe" (
  "%ROOMBI_ROOT%\node\node.exe" "%ROOMBI_ROOT%\app\bin\roombi.js" %*
) else (
  node "%ROOMBI_ROOT%\app\bin\roombi.js" %*
)
exit /b %ERRORLEVEL%
'@
    Set-Content -Path (Join-Path $binDir 'roombi.cmd') -Value $launcher -Encoding ASCII

    # 4. PATH (for this user only) ------------------------------------------------
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if (-not $userPath) { $userPath = '' }
    $parts = @($userPath.Split(';') | Where-Object { $_ })
    if ($parts -notcontains $binDir) {
      [Environment]::SetEnvironmentVariable('Path', (($parts + $binDir) -join ';'), 'User')
    }
    if (@($env:Path.Split(';')) -notcontains $binDir) { $env:Path = "$env:Path;$binDir" }

    $version = & (Join-Path $binDir 'roombi.cmd') --version
    if ($LASTEXITCODE -ne 0) { throw "roombi was installed but won't start. Try: $binDir\roombi.cmd --version" }

    $cmd = Join-Path $binDir 'roombi.cmd'
    # straight from here, not through roombi, and with a look whether it worked
    $icons = @()
    try {
      $iconScript = (Get-Content -Raw (Join-Path $appDir 'src\icon.ps1')) -replace '(?m)^exit \$bad\s*$', ''
      $icons = @(& ([scriptblock]::Create($iconScript)) -Root $root)
    } catch { $icons = @("no icon ($($_.Exception.Message))") }
    $first = Join-Path $root 'installed'
    if (($env:ROOMBI_NO_AUTOSTART -ne '1') -and -not (Test-Path $first)) { & $cmd on | Out-Null }
    Set-Content -Path $first -Value $version -Encoding ASCII
    $started = & $cmd restart | Out-String
    if ($LASTEXITCODE -ne 0) { throw "roombi is installed, but it would not start. Run this to see why: $cmd doctor`n$started" }

    Write-Host ''
    Write-Host "  Done. $version is installed." -ForegroundColor Green
    Write-Host ''
    if ($env:ROOMBI_NO_OPEN -ne '1') {
      if (@($icons | Where-Object { $_ -like 'ok *' }).Count) {
        Write-Host '  To open it next time: press the Windows key, type roombi, press Enter.'
        Write-Host '  (There is an icon on your desktop too.)'
      } else {
        Write-Host "  This computer would not take an icon. To open roombi, run: $cmd" -ForegroundColor Yellow
        $icons | ForEach-Object { Write-Host "    $_" }
      }
      Write-Host '  It starts when you sign in, so timetables work. Changed your mind? Type: roombi off'
      Write-Host '  (New terminal windows know the word "roombi". This one does not yet.)'
      Write-Host ''
      & $cmd open | Out-Null
    }
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}
