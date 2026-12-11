# Overleaf Without Limits - One-Line Auto-Installer for Windows (PowerShell 5.1 & 7+)
# Usage:
#   irm https://raw.githubusercontent.com/DoFl1n/Overleaf_without_limits/main/install.ps1 | iex
# Optional env vars:
#   $env:OWL_INSTALL_DIR = "C:\Tools\Overleaf-Without-Limits"
#   $env:OWL_WITH_TEX = "1"
#   $env:OWL_NO_TEX = "1"
#   $env:OWL_NO_SHORTCUT = "1"
#   $env:OWL_LAUNCH = "1"

function Install-OverleafWithoutLimits {
  $ErrorActionPreference = "Stop"

  $InstallDir = if ($env:OWL_INSTALL_DIR) { $env:OWL_INSTALL_DIR } else { Join-Path $env:USERPROFILE "Overleaf-Without-Limits" }
  $RepoUrl    = if ($env:OWL_REPO_URL) { $env:OWL_REPO_URL } else { "https://github.com/DoFl1n/Overleaf_without_limits.git" }
  $WithTex    = ($env:OWL_WITH_TEX -eq "1" -or $env:OWL_WITH_TEX -eq "true")
  $NoTex      = ($env:OWL_NO_TEX -eq "1" -or $env:OWL_NO_TEX -eq "true")
  $NoShortcut = ($env:OWL_NO_SHORTCUT -eq "1" -or $env:OWL_NO_SHORTCUT -eq "true")
  $AutoLaunch = ($env:OWL_LAUNCH -eq "1" -or $env:OWL_LAUNCH -eq "true")

  function Write-Info([string]$msg) { Write-Host "-> $msg" -ForegroundColor Cyan }
  function Write-Ok([string]$msg)   { Write-Host "[OK] $msg" -ForegroundColor Green }
  function Write-Warn([string]$msg) { Write-Host "[!] $msg" -ForegroundColor Yellow }

  function Refresh-Path {
    $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $user    = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machine;$user"
  }

  function Has-Command([string]$cmd) {
    return [bool](Get-Command $cmd -ErrorAction SilentlyContinue)
  }

  function Invoke-Checked([string]$exe, [string[]]$cmdArgs) {
    & $exe @cmdArgs
    if ($LASTEXITCODE -ne 0) {
      throw "Command failed ($LASTEXITCODE): $exe $($cmdArgs -join ' ')"
    }
  }

  Write-Host ""
  Write-Host "Overleaf Without Limits - Auto-Installer (Windows)" -ForegroundColor Green
  Write-Host "Repository : $RepoUrl"
  Write-Host "Install dir: $InstallDir"
  Write-Host ""

  # 1. Ensure Git
  if (Has-Command "git") {
    $gitVer = (& git --version)
    Write-Ok "Git found: $gitVer"
  } else {
    if (-not (Has-Command "winget")) {
      throw "Git not found and winget is unavailable. Install Git from https://git-scm.com/download/win"
    }
    Write-Info "Installing Git via winget..."
    & winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
    Refresh-Path
    if (-not (Has-Command "git")) {
      throw "Git installed. Please close and reopen PowerShell, then run the install command again."
    }
    Write-Ok "Git installed."
  }

  # 2. Ensure Node.js >= 18
  $nodeMajor = 0
  if (Has-Command "node") {
    try {
      $nodeMajor = [int](& node -p "parseInt(process.versions.node.split('.')[0], 10)")
    } catch {
      $nodeMajor = 0
    }
  }
  if ($nodeMajor -ge 18 -and (Has-Command "npm.cmd")) {
    $nodeVer = (& node -v)
    Write-Ok "Node.js found: $nodeVer"
  } else {
    if (-not (Has-Command "winget")) {
      throw "Node.js 18+ not found and winget is unavailable. Install Node.js LTS from https://nodejs.org"
    }
    Write-Info "Installing Node.js LTS via winget..."
    & winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
    Refresh-Path
    if (-not (Has-Command "node") -or -not (Has-Command "npm.cmd")) {
      throw "Node.js installed. Please close and reopen PowerShell, then run the install command again."
    }
    $nodeVer = (& node -v)
    Write-Ok "Node.js installed: $nodeVer"
  }

  # 3. Clone or update repository (auto-repairs partial working trees)
  $gitDir = Join-Path $InstallDir ".git"
  $pkgJson = Join-Path $InstallDir "package.json"

  if (Test-Path $gitDir) {
    Write-Info "Updating existing installation in $InstallDir..."
    Invoke-Checked "git" @("-C", $InstallDir, "fetch", "--all", "--prune")
    if (-not (Test-Path $pkgJson)) {
      Write-Warn "Working tree files were partially deleted (hidden .git remained) - restoring from origin/main..."
      Invoke-Checked "git" @("-C", $InstallDir, "reset", "--hard", "origin/main")
    } else {
      & git -C $InstallDir pull --ff-only origin main
      if ($LASTEXITCODE -ne 0) {
        Write-Warn "Fast-forward pull skipped; keeping current local files."
      }
    }
    Write-Ok "Repository updated."
  } elseif ((Test-Path $InstallDir) -and ((Get-ChildItem -Force $InstallDir | Measure-Object).Count -eq 0)) {
    Write-Info "Cloning repository into $InstallDir..."
    Invoke-Checked "git" @("clone", "--depth", "1", $RepoUrl, $InstallDir)
    Write-Ok "Repository cloned."
  } elseif (Test-Path $InstallDir) {
    throw "Directory $InstallDir already exists and is not a git repository. Delete it or set OWL_INSTALL_DIR."
  } else {
    Write-Info "Cloning repository into $InstallDir..."
    Invoke-Checked "git" @("clone", "--depth", "1", $RepoUrl, $InstallDir)
    Write-Ok "Repository cloned."
  }

  # 4. Install dependencies, ensure Electron binary, and build
  # Note: invoke npm.cmd explicitly (not npm.ps1) so Windows ExecutionPolicy=Restricted never blocks it!
  Push-Location $InstallDir
  try {
    Write-Info "Installing npm dependencies..."
    Invoke-Checked "npm.cmd" @("install")

    Write-Info "Verifying Electron binary..."
    Invoke-Checked "node" @("scripts/ensure-electron.mjs")
    Write-Ok "Dependencies and Electron installed."

    Write-Info "Building Overleaf Without Limits..."
    Invoke-Checked "npm.cmd" @("run", "build")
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
      if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match "^[Yy]$") {
        $shouldInstallTex = $true
      }
    }
    if ($shouldInstallTex -and (Has-Command "winget")) {
      Write-Info "Installing MiKTeX via winget..."
      & winget install --id MiKTeX.MiKTeX -e --source winget --accept-package-agreements --accept-source-agreements
      Refresh-Path
      Write-Ok "MiKTeX installed."
    } else {
      Write-Warn "Skipped LaTeX install. Install MiKTeX (https://miktex.org) or TeX Live to compile PDFs."
    }
  }

  # 6. Create Desktop and Start Menu shortcuts
  if (-not $NoShortcut) {
    $electronExe = Join-Path $InstallDir "node_modules\electron\dist\electron.exe"
    $iconIco = Join-Path $InstallDir "assets\AppIcon.ico"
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
        $sc.Description = "Overleaf Without Limits - Local LaTeX Editor"
        if (Test-Path $iconIco) {
          $sc.IconLocation = $iconIco
        }
        $sc.Save()
      }
      Write-Ok "Created Desktop and Start Menu shortcuts."
    }
  }

  Write-Host ""
  Write-Host "Done! Overleaf Without Limits is ready." -ForegroundColor Green
  Write-Host "Launch from Desktop shortcut or run: cd `"$InstallDir`"; npm.cmd start"
  Write-Host ""

  if ($AutoLaunch) {
    $electronExe = Join-Path $InstallDir "node_modules\electron\dist\electron.exe"
    if (Test-Path $electronExe) {
      Start-Process -FilePath $electronExe -ArgumentList "`"$InstallDir`"" -WorkingDirectory $InstallDir
    }
  }
}

Install-OverleafWithoutLimits
