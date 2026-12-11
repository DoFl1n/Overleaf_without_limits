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
    $parts = @()
    if ($machine) { $parts += $machine }
    if ($user)    { $parts += $user }
    foreach ($fallbackDir in @("C:\Program Files\nodejs", "C:\Program Files\Git\cmd")) {
      if (Test-Path $fallbackDir) { $parts += $fallbackDir }
    }
    $env:Path = ($parts -join ";")
  }

  function Has-Command([string]$cmd) {
    return [bool](Get-Command $cmd -ErrorAction SilentlyContinue)
  }

  function Invoke-Native([string]$exe, [string[]]$cmdArgs) {
    # IMPORTANT in PowerShell: pipe native stdout to Out-Host so command output
    # streams live to the console and NEVER pollutes this function's return value!
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      $global:LASTEXITCODE = 0
      & $exe @cmdArgs | Out-Host
      if ($null -eq $LASTEXITCODE) {
        return 0
      }
      return [int]$LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
    }
  }

  function Invoke-Checked([string]$exe, [string[]]$cmdArgs) {
    $code = Invoke-Native $exe $cmdArgs
    if ($code -ne 0) {
      throw "Command failed ($code): $exe $($cmdArgs -join ' ')"
    }
  }

  function Find-MiktexTool([string]$exeName) {
    $cmd = Get-Command $exeName -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
      (Join-Path $env:LOCALAPPDATA "Programs\MiKTeX\miktex\bin\x64\$exeName"),
      (Join-Path $env:ProgramFiles "MiKTeX\miktex\bin\x64\$exeName"),
      (Join-Path $env:ProgramFiles "MiKTeX 2.9\miktex\bin\x64\$exeName")
    )
    foreach ($p in $candidates) {
      if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
  }

  function Configure-MiktexFontsAndPackages {
    $initexmf = Find-MiktexTool "initexmf.exe"
    $mpm = Find-MiktexTool "mpm.exe"
    if ($initexmf) {
      Write-Info "Configuring MiKTeX for silent automatic package/font installation..."
      $null = Invoke-Native $initexmf @("--set-config-value", "[MPM]AutoInstall=1")
    }
    if ($mpm) {
      Write-Info "Updating MiKTeX package database and installing Cyrillic fonts & style packages..."
      $null = Invoke-Native $mpm @("--update-db")
      $pkgs = @(
        "babel-russian", "cyrillic", "paratype", "tempora", "lh", "cm-super",
        "tcolorbox", "pgf", "fancyhdr", "titlesec", "geometry", "float",
        "booktabs", "hyperref", "xcolor", "enumitem", "setspace", "extsizes",
        "abstract", "beamer", "beamertheme-metropolis", "pgfopts", "eso-pic",
        "luacode", "unicode-math", "miama", "fontspec", "iftex", "environ",
        "trimspaces", "listings", "mathtools", "amsmath", "amsfonts"
      )
      $installArgs = @()
      foreach ($p in $pkgs) {
        $installArgs += "--install=$p"
      }
      $batchCode = Invoke-Native $mpm $installArgs
      if ($batchCode -ne 0) {
        foreach ($p in $pkgs) {
          $null = Invoke-Native $mpm @("--install=$p")
        }
      }
    }
    if ($initexmf) {
      Write-Info "Refreshing MiKTeX filename database and font maps..."
      $null = Invoke-Native $initexmf @("--update-fndb")
      $null = Invoke-Native $initexmf @("--mkmaps")
    }
  }

  function Test-HasWindowsTex {
    if ((Has-Command "pdflatex") -or (Has-Command "lualatex") -or (Has-Command "xelatex")) {
      return $true
    }
    $extraDirs = @(
      (Join-Path $env:LOCALAPPDATA "Programs\MiKTeX\miktex\bin\x64"),
      (Join-Path $env:ProgramFiles "MiKTeX\miktex\bin\x64"),
      (Join-Path $env:ProgramFiles "MiKTeX 2.9\miktex\bin\x64"),
      "C:\texlive\2026\bin\windows",
      "C:\texlive\2025\bin\windows",
      "C:\texlive\2024\bin\windows"
    )
    foreach ($dir in $extraDirs) {
      if ($dir -and (Test-Path (Join-Path $dir "pdflatex.exe"))) {
        return $true
      }
    }
    return $false
  }

  Write-Host ""
  Write-Host "Overleaf Without Limits - Auto-Installer (Windows)" -ForegroundColor Green
  Write-Host "Repository : $RepoUrl"
  Write-Host "Install dir: $InstallDir"
  Write-Host ""

  # 1. Ensure Git
  if (Has-Command "git") {
    $gitVer = (& git --version | Select-Object -First 1)
    Write-Ok "Git found: $gitVer"
  } else {
    if (-not (Has-Command "winget")) {
      throw "Git not found and winget is unavailable. Install Git from https://git-scm.com/download/win"
    }
    Write-Info "Installing Git via winget..."
    $null = Invoke-Native "winget" @("install", "--id", "Git.Git", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements")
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
      $nodeMajor = [int](& node -p "parseInt(process.versions.node.split('.')[0], 10)" | Select-Object -First 1)
    } catch {
      $nodeMajor = 0
    }
  }
  if ($nodeMajor -ge 18 -and (Has-Command "npm.cmd")) {
    $nodeVer = (& node -v | Select-Object -First 1)
    Write-Ok "Node.js found: $nodeVer"
  } else {
    if (-not (Has-Command "winget")) {
      throw "Node.js 18+ not found and winget is unavailable. Install Node.js LTS from https://nodejs.org"
    }
    Write-Info "Installing Node.js LTS via winget..."
    $null = Invoke-Native "winget" @("install", "--id", "OpenJS.NodeJS.LTS", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements")
    Refresh-Path
    if (-not (Has-Command "node") -or -not (Has-Command "npm.cmd")) {
      throw "Node.js installed. Please close and reopen PowerShell, then run the install command again."
    }
    $nodeVer = (& node -v | Select-Object -First 1)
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
      # npm 11+ can touch package-lock.json locally; restore it cleanly so fast-forward pull succeeds
      $null = Invoke-Native "git" @("-C", $InstallDir, "checkout", "--", "package-lock.json")
      $pullCode = Invoke-Native "git" @("-C", $InstallDir, "pull", "--ff-only", "origin", "main")
      if ($pullCode -ne 0) {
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
  if (Test-HasWindowsTex) {
    Write-Ok "LaTeX engine found."
    Configure-MiktexFontsAndPackages
  } else {
    Write-Warn "LaTeX (MiKTeX / TeX Live) was not found."
    $shouldInstallTex = $false
    if ($WithTex) {
      $shouldInstallTex = $true
    } elseif (-not $NoTex) {
      try {
        $ans = Read-Host "Install MiKTeX automatically via winget? [Y/n]"
        if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match "^[Yy]$") {
          $shouldInstallTex = $true
        }
      } catch {
        $shouldInstallTex = $false
      }
    }
    if ($shouldInstallTex -and (Has-Command "winget")) {
      Write-Info "Installing MiKTeX via winget..."
      $null = Invoke-Native "winget" @("install", "--id", "MiKTeX.MiKTeX", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements")
      Refresh-Path
      Configure-MiktexFontsAndPackages
      Write-Ok "MiKTeX installed."
    } else {
      Write-Warn "Skipped LaTeX install. Install MiKTeX (https://miktex.org) or TeX Live to compile PDFs."
    }
  }

  # 6. Create Desktop and Start Menu shortcuts + launcher .cmd
  $electronExe = Join-Path $InstallDir "node_modules\electron\dist\electron.exe"
  $iconIco = Join-Path $InstallDir "assets\AppIcon.ico"
  $cmdShim = Join-Path $InstallDir "overleaf-without-limits.cmd"
  $shimContent = "@echo off`r`ncd /d `"%~dp0`"`r`nstart `"`" `"%~dp0node_modules\electron\dist\electron.exe`" `"%~dp0`"`r`n"
  Set-Content -Path $cmdShim -Value $shimContent -Encoding Ascii

  if (-not $NoShortcut) {
    if (Test-Path $electronExe) {
      $wsh = New-Object -ComObject WScript.Shell
      $desktopDir = [Environment]::GetFolderPath("Desktop")
      $startMenuDir = Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs"
      if (-not (Test-Path $startMenuDir)) {
        New-Item -ItemType Directory -Force -Path $startMenuDir | Out-Null
      }

      $targets = @()
      if ($desktopDir -and (Test-Path $desktopDir)) {
        $targets += (Join-Path $desktopDir "Overleaf Without Limits.lnk")
      }
      $targets += (Join-Path $startMenuDir "Overleaf Without Limits.lnk")

      foreach ($lnkPath in $targets) {
        $sc = $wsh.CreateShortcut($lnkPath)
        $sc.TargetPath = $electronExe
        $sc.Arguments = "`"$InstallDir`""
        $sc.WorkingDirectory = $InstallDir
        $sc.Description = "Overleaf Without Limits - Local LaTeX Editor"
        if (Test-Path $iconIco) {
          $sc.IconLocation = "$iconIco,0"
        }
        $sc.Save()
      }
      Write-Ok "Created Desktop and Start Menu shortcuts."
    } else {
      Write-Warn "Skipped shortcuts because electron.exe was not found at $electronExe."
    }
  }

  Write-Host ""
  Write-Host "Done! Overleaf Without Limits is ready." -ForegroundColor Green
  Write-Host "Launch from Start Menu / Desktop shortcut or run: cd `"$InstallDir`"; npm.cmd start"
  Write-Host ""

  if ($AutoLaunch) {
    if (Test-Path $electronExe) {
      Start-Process -FilePath $electronExe -ArgumentList "`"$InstallDir`"" -WorkingDirectory $InstallDir
    }
  }
}

Install-OverleafWithoutLimits
