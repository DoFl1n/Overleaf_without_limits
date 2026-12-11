<#
.SYNOPSIS
  Overleaf Without Limits — One-Line Auto-Installer for Windows (PowerShell)
.DESCRIPTION
  Usage:
    irm https://raw.githubusercontent.com/DoFl1n/Overleaf_without_limits/main/install.ps1 | iex
#>

param(
  [string]$InstallDir = "$env:USERPROFILE\Overleaf-Without-Limits",
  [string]$RepoUrl = "https://github.com/DoFl1n/Overleaf_without_limits.git",
  [switch]$WithTex,
  [switch]$NoTex,
  [switch]$NoShortcut,
  [switch]$Launch
)

$ErrorActionPreference = "Stop"

function Write-Info($msg) { Write-Host "-> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "[OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "[!] $msg" -ForegroundColor Yellow }

function Refresh-Path {
  $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
  $user    = [System.Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$machine;$user"
}

function Has-Command($cmd) {
  return [bool](Get-Command $cmd -ErrorAction SilentlyContinue)
}

Write-Host ""
Write-Host "Overleaf Without Limits — Auto-Installer (Windows)" -ForegroundColor Green
Write-Host "Repository : $RepoUrl"
Write-Host "Install dir: $InstallDir"
Write-Host ""

# 1. Ensure Git
if (Has-Command "git") {
  Write-Ok "Git found: $(git --version)"
} else {
  if (-not (Has-Command "winget")) {
    throw "Git not found and winget is unavailable. Install Git from https://git-scm.com/download/win"
  }
  Write-Info "Installing Git via winget..."
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
  Refresh-Path
  if (-not (Has-Command "git")) { throw "Git installed, please restart PowerShell and re-run." }
  Write-Ok "Git installed."
}

# 2. Ensure Node.js >= 18
$nodeMajor = 0
if (Has-Command "node") {
  try { $nodeMajor = [int](node -p "parseInt(process.versions.node.split('.')[0], 10)") } catch { $nodeMajor = 0 }
}
if ($nodeMajor -ge 18 -and (Has-Command "npm")) {
  Write-Ok "Node.js found: $(node -v)"
} else {
  if (-not (Has-Command "winget")) {
    throw "Node.js 18+ not found and winget is unavailable. Install Node.js LTS from https://nodejs.org"
  }
  Write-Info "Installing Node.js LTS via winget..."
  winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
  Refresh-Path
  if (-not (Has-Command "node")) { throw "Node.js installed, please restart PowerShell and re-run." }
  Write-Ok "Node.js installed: $(node -v)"
}

# 3. Clone or update repository (auto-repairs partial working trees!)
if (Test-Path (Join-Path $InstallDir ".git")) {
  Write-Info "Updating existing installation in $InstallDir..."
  git -C $InstallDir fetch --all --prune
  if (-not (Test-Path (Join-Path $InstallDir "package.json"))) {
    Write-Warn "Working tree files were partially deleted (hidden .git remained) - restoring from origin/main..."
    git -C $InstallDir reset --hard origin/main
  } else {
    git -C $InstallDir pull --ff-only origin main
  }
  Write-Ok "Repository updated."
} elseif ((Test-Path $InstallDir) -and ((Get-ChildItem -Force $InstallDir | Measure-Object).Count -eq 0)) {
  Write-Info "Cloning repository into $InstallDir..."
  git clone --depth 1 $RepoUrl $InstallDir
  Write-Ok "Repository cloned."
} elseif (Test-Path $InstallDir) {
  throw "Directory $InstallDir already exists and is not a git repository."
} else {
  Write-Info "Cloning repository into $InstallDir..."
  git clone --depth 1 $RepoUrl $InstallDir
  Write-Ok "Repository cloned."
}

# 4. Install dependencies, ensure Electron binary, & build
Push-Location $InstallDir
try {
  Write-Info "Installing npm dependencies..."
  npm install
  Write-Info "Verifying Electron binary..."
  node scripts/ensure-electron.mjs
  Write-Ok "Dependencies and Electron installed."

  Write-Info "Building Overleaf Without Limits..."
  npm run build
  Write-Ok "Build completed."
} finally {
  Pop-Location
}

# 5. Check / auto-install LaTeX (MiKTeX / TeX Live)
$hasTex = (Has-Command "pdflatex") -or (Has-Command "lualatex") -or (Has-Command "xelatex")
if ($hasTex) {
  Write-Ok "LaTeX engine found."
} else {
  Write-Warn "LaTeX (MiKTeX / TeX Live) was not found in PATH."
  $shouldInstallTex = $false
  if ($WithTex) {
    $shouldInstallTex = $true
  } elseif (-not $NoTex) {
    $ans = Read-Host "Install MiKTeX automatically via winget? [Y/n]"
    if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match "^[YyДд]$") {
      $shouldInstallTex = $true
    }
  }
  if ($shouldInstallTex -and (Has-Command "winget")) {
    Write-Info "Installing MiKTeX via winget..."
    winget install --id MiKTeX.MiKTeX -e --source winget --accept-package-agreements --accept-source-agreements
    Refresh-Path
    Write-Ok "MiKTeX installed."
  } else {
    Write-Warn "Skipped LaTeX install. Install MiKTeX (https://miktex.org) or TeX Live to compile PDFs."
  }
}

# 6. Create Desktop & Start Menu shortcuts
if (-not $NoShortcut) {
  $electronExe = Join-Path $InstallDir "node_modules\electron\dist\electron.exe"
  if (Test-Path $electronExe) {
    $wsh = New-Object -ComObject WScript.Shell
    $desktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Overleaf Without Limits.lnk"
    $startMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
    $startLnk = Join-Path $startMenuDir "Overleaf Without Limits.lnk"

    foreach ($lnkPath in @($desktopLnk, $startLnk)) {
      $sc = $wsh.CreateShortcut($lnkPath)
      $sc.TargetPath = $electronExe
      $sc.Arguments = "`"$InstallDir`""
      $sc.WorkingDirectory = $InstallDir
      $sc.Description = "Overleaf Without Limits — Local LaTeX Editor"
      $sc.Save()
    }
    Write-Ok "Created Desktop and Start Menu shortcuts."
  }
}

Write-Host ""
Write-Host "Done! Overleaf Without Limits is ready." -ForegroundColor Green
Write-Host "Launch from Desktop shortcut or run: cd `"$InstallDir`"; npm start"
Write-Host ""

if ($Launch) {
  $electronExe = Join-Path $InstallDir "node_modules\electron\dist\electron.exe"
  if (Test-Path $electronExe) {
    Start-Process -FilePath $electronExe -ArgumentList "`"$InstallDir`"" -WorkingDirectory $InstallDir
  }
}
