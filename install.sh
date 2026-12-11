#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Overleaf Without Limits — One-Line Auto-Installer for macOS & Linux
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/DoFl1n/Overleaf_without_limits/main/install.sh | bash
# Options:
#   --with-tex      Automatically install LaTeX (BasicTeX / TeX Live) if missing
#   --no-tex        Skip LaTeX installation prompt
#   --no-shortcut   Do not create Desktop / Dock / Application menu shortcut
#   --launch        Launch the app immediately after installation
#   --dir <path>    Custom installation directory (default: ~/Overleaf-Without-Limits)
# ==============================================================================

REPO_URL="${OWL_REPO_URL:-https://github.com/DoFl1n/Overleaf_without_limits.git}"
INSTALL_DIR="${OWL_INSTALL_DIR:-$HOME/Overleaf-Without-Limits}"
TEX_MODE="ask" # ask | yes | no
CREATE_SHORTCUT="yes"
AUTO_LAUNCH="no"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-tex)    TEX_MODE="yes"; shift ;;
    --no-tex)      TEX_MODE="no"; shift ;;
    --no-shortcut) CREATE_SHORTCUT="no"; shift ;;
    --launch)      AUTO_LAUNCH="yes"; shift ;;
    --dir)         INSTALL_DIR="$2"; shift 2 ;;
    *)             echo "Unknown option: $1"; exit 1 ;;
  esac
done

# Colors
if [[ -t 1 ]]; then
  GREEN='\033[0;32m'; CYAN='\033[0;36m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; BOLD='\033[1m'; NC='\033[0m'
else
  GREEN=''; CYAN=''; YELLOW=''; RED=''; BOLD=''; NC=''
fi

info()  { printf "${CYAN}➜${NC} %s\n" "$1"; }
ok()    { printf "${GREEN}✓${NC} %s\n" "$1"; }
warn()  { printf "${YELLOW}!${NC} %s\n" "$1"; }
fail()  { printf "${RED}✗${NC} %s\n" "$1" >&2; exit 1; }

ask_yes_no() {
  local prompt="$1"
  local default="${2:-Y}"
  local reply=""
  if [[ -r /dev/tty ]]; then
    printf "${BOLD}?${NC} %s [%s]: " "$prompt" "$( [[ "$default" == "Y" ]] && echo "Y/n" || echo "y/N" )" > /dev/tty
    read -r reply < /dev/tty || true
  fi
  reply="${reply:-$default}"
  [[ "$reply" =~ ^[YyДд]$ ]]
}

OS_NAME="$(uname -s)"
case "$OS_NAME" in
  Darwin) PLATFORM="macos" ;;
  Linux)  PLATFORM="linux" ;;
  *)      fail "Неподдерживаемая ОС: $OS_NAME. Для Windows используйте install.ps1." ;;
esac

# Make sure standard paths (Homebrew, MacTeX, local bin) are visible
export PATH="/Library/TeX/texbin:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

printf "\n${BOLD}${GREEN}Overleaf Without Limits${NC} — Автоматическая установка (%s)\n" "$PLATFORM"
printf "Репозиторий: %s\n" "$REPO_URL"
printf "Папка установки: %s\n\n" "$INSTALL_DIR"

# ------------------------------------------------------------------------------
# 1. Package manager detection (macOS Homebrew / Linux apt, dnf, pacman, zypper)
# ------------------------------------------------------------------------------
ensure_brew() {
  if command -v brew >/dev/null 2>&1; then
    return 0
  fi
  info "Устанавливаю Homebrew (нужен для автоустановки Node.js / Git / TeX)..."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  if [[ -x /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
  elif [[ -x /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
  fi
  command -v brew >/dev/null 2>&1 || fail "Не удалось установить Homebrew."
  ok "Homebrew установлен."
}

linux_pkg_manager() {
  if command -v apt-get >/dev/null 2>&1; then echo "apt"
  elif command -v dnf >/dev/null 2>&1; then echo "dnf"
  elif command -v pacman >/dev/null 2>&1; then echo "pacman"
  elif command -v zypper >/dev/null 2>&1; then echo "zypper"
  else echo "unknown"
  fi
}

# ------------------------------------------------------------------------------
# 2. Ensure Git
# ------------------------------------------------------------------------------
if command -v git >/dev/null 2>&1; then
  ok "Git найден: $(git --version)"
else
  info "Git не найден — устанавливаю автоматически..."
  if [[ "$PLATFORM" == "macos" ]]; then
    ensure_brew
    brew install git
  else
    PM="$(linux_pkg_manager)"
    case "$PM" in
      apt)    sudo apt-get update && sudo apt-get install -y git curl ;;
      dnf)    sudo dnf install -y git curl ;;
      pacman) sudo pacman -Sy --noconfirm git curl ;;
      zypper) sudo zypper install -y git curl ;;
      *)      fail "Не удалось определить пакетный менеджер Linux. Установите git вручную." ;;
    esac
  fi
  ok "Git установлен."
fi

# ------------------------------------------------------------------------------
# 3. Ensure Node.js >= 18 (recommends Node 22 LTS)
# ------------------------------------------------------------------------------
node_major_version() {
  if ! command -v node >/dev/null 2>&1; then
    echo 0
    return
  fi
  node -p "parseInt(process.versions.node.split('.')[0], 10)" 2>/dev/null || echo 0
}

NODE_MAJOR="$(node_major_version)"
if [[ "$NODE_MAJOR" -ge 18 ]] && command -v npm >/dev/null 2>&1; then
  ok "Node.js найден: $(node -v) (npm $(npm -v))"
else
  info "Node.js 18+ не найден (текущая версия: ${NODE_MAJOR}) — устанавливаю Node.js..."
  if [[ "$PLATFORM" == "macos" ]]; then
    ensure_brew
    brew install node
  else
    PM="$(linux_pkg_manager)"
    case "$PM" in
      apt)
        sudo apt-get update
        sudo apt-get install -y ca-certificates curl gnupg
        curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
        sudo apt-get install -y nodejs
        ;;
      dnf)    sudo dnf install -y nodejs npm ;;
      pacman) sudo pacman -Sy --noconfirm nodejs npm ;;
      zypper) sudo zypper install -y nodejs22 npm22 || sudo zypper install -y nodejs npm ;;
      *)      fail "Установите Node.js 20+ вручную с https://nodejs.org и повторите запуск." ;;
    esac
  fi
  ok "Node.js установлен: $(node -v)"
fi

# ------------------------------------------------------------------------------
# 4. Clone or update repository (auto-repairs partial working trees!)
# ------------------------------------------------------------------------------
if [[ -d "$INSTALL_DIR/.git" ]]; then
  info "Обновляю существующую установку в $INSTALL_DIR..."
  git -C "$INSTALL_DIR" fetch --all --prune
  if [[ ! -f "$INSTALL_DIR/package.json" ]]; then
    warn "Файлы в $INSTALL_DIR были частично удалены (осталась скрытая папка .git) — восстанавливаю из origin/main..."
    git -C "$INSTALL_DIR" reset --hard origin/main
  else
    git -C "$INSTALL_DIR" checkout -- package-lock.json >/dev/null 2>&1 || true
    git -C "$INSTALL_DIR" pull --ff-only origin main || warn "Не удалось выполнить fast-forward pull; использую текущие локальные файлы."
  fi
  ok "Репозиторий обновлён."
elif [[ -d "$INSTALL_DIR" ]] && [[ -z "$(ls -A "$INSTALL_DIR")" ]]; then
  info "Клонирую репозиторий в $INSTALL_DIR..."
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
  ok "Репозиторий склонирован."
elif [[ -e "$INSTALL_DIR" ]]; then
  fail "Папка $INSTALL_DIR уже существует и не является git-репозиторием. Удалите её полностью (rm -rf \"$INSTALL_DIR\") или укажите другую через --dir."
else
  info "Клонирую репозиторий в $INSTALL_DIR..."
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
  ok "Репозиторий склонирован."
fi

# ------------------------------------------------------------------------------
# 5. Install npm dependencies, ensure Electron binary, & build app
# ------------------------------------------------------------------------------
cd "$INSTALL_DIR"
info "Устанавливаю npm-зависимости (Electron, React, CodeMirror, PDF.js)..."
npm install
info "Проверяю бинарник Electron (обход блокировки install-scripts в npm 11+)..."
node scripts/ensure-electron.mjs || fail "Не удалось скачать бинарник Electron. Проверьте доступ к GitHub Releases и повторите запуск."
ok "Зависимости и Electron установлены."

info "Собираю приложение (Electron + Renderer)..."
npm run build
ok "Приложение успешно собрано."

# ------------------------------------------------------------------------------
# 6. Check / Auto-install LaTeX distribution (pdflatex / lualatex / latexmk)
# ------------------------------------------------------------------------------
has_tex_engine() {
  command -v pdflatex >/dev/null 2>&1 || command -v lualatex >/dev/null 2>&1 || command -v xelatex >/dev/null 2>&1
}

has_usable_tex() {
  has_tex_engine || return 1
  if command -v kpsewhich >/dev/null 2>&1; then
    kpsewhich article.cls >/dev/null 2>&1 || return 1
    kpsewhich tcolorbox.sty >/dev/null 2>&1 || return 1
    kpsewhich russian.ldf >/dev/null 2>&1 || return 1
  fi
  return 0
}

install_tex() {
  if [[ "$PLATFORM" == "macos" ]]; then
    ensure_brew
    if ! has_tex_engine; then
      info "Устанавливаю BasicTeX (компактный MacTeX, ~100 МБ)..."
      brew install --cask basictex
    fi
    export PATH="/Library/TeX/texbin:$PATH"
    if command -v tlmgr >/dev/null 2>&1; then
      info "Доустанавливаю latexmk, кириллицу и базовые пакеты для стилей..."
      sudo /Library/TeX/texbin/tlmgr update --self || true
      sudo /Library/TeX/texbin/tlmgr install latexmk collection-langcyrillic paratype tempora pgf float titlesec fancyhdr tcolorbox booktabs geometry hyperref xcolor || true
    fi
  else
    PM="$(linux_pkg_manager)"
    info "Устанавливаю пакеты TeX Live (pdflatex, lualatex, article.cls, кириллица, TikZ, latexmk)..."
    case "$PM" in
      apt)
        sudo apt-get update
        sudo apt-get install -y texlive-latex-base texlive-latex-recommended texlive-latex-extra texlive-lang-cyrillic texlive-fonts-recommended texlive-fonts-extra texlive-pictures texlive-luatex texlive-xetex latexmk
        ;;
      dnf)
        sudo dnf install -y texlive-scheme-medium texlive-collection-langcyrillic texlive-tcolorbox texlive-paratype texlive-latexmk
        ;;
      pacman)
        sudo pacman -Sy --noconfirm --needed texlive-basic texlive-latex texlive-latexrecommended texlive-latexextra texlive-fontsrecommended texlive-fontsextra texlive-langcyrillic texlive-luatex texlive-xetex texlive-pictures texlive-binextra
        ;;
      zypper)
        sudo zypper install -y texlive-scheme-medium texlive-collection-langcyrillic texlive-latexmk
        ;;
      *)
        warn "Установите TeX Live вручную: https://tug.org/texlive/"
        return 0
        ;;
    esac
  fi
  ok "LaTeX-окружение установлено."
}

if has_usable_tex; then
  ok "LaTeX готов к работе ($(command -v pdflatex || command -v lualatex || command -v xelatex), article.cls + кириллица найдены)."
else
  if has_tex_engine; then
    warn "Движок LaTeX найден, но не хватает базовых пакетов (article.cls / tcolorbox / кириллица) — документы не соберутся."
  else
    warn "Движки LaTeX (pdflatex/lualatex/xelatex) не найдены — без них PDF не сможет собираться."
  fi
  if [[ "$TEX_MODE" == "yes" ]]; then
    install_tex
  elif [[ "$TEX_MODE" == "ask" ]]; then
    if ask_yes_no "Установить недостающие пакеты LaTeX (TeX Live / BasicTeX + кириллица) автоматически?" "Y"; then
      install_tex
    else
      warn "Установка LaTeX пропущена. Позже можно установить пакеты TeX Live вручную."
    fi
  fi
fi

# ------------------------------------------------------------------------------
# 7. Create Desktop / Dock / Application menu / CLI launcher shortcuts
# ------------------------------------------------------------------------------
mkdir -p "$HOME/.local/bin"
NODE_BIN_DIR="$(dirname "$(command -v node)")"
LAUNCHER_BIN="$HOME/.local/bin/overleaf-without-limits"

cat > "$LAUNCHER_BIN" <<EOF
#!/usr/bin/env bash
export PATH="$NODE_BIN_DIR:/Library/TeX/texbin:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:\$PATH"
PROJECT_DIR="$INSTALL_DIR"
cd "\$PROJECT_DIR" || exit 1

if [[ "\$(uname -s)" == "Darwin" ]]; then
  ELECTRON_BIN="\$PROJECT_DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
else
  ELECTRON_BIN="\$PROJECT_DIR/node_modules/electron/dist/electron"
fi

if [[ ! -x "\$ELECTRON_BIN" ]]; then
  node "\$PROJECT_DIR/scripts/ensure-electron.mjs" >/dev/null 2>&1 || true
fi

if [[ ! -f "\$PROJECT_DIR/dist/index.html" ]] || [[ ! -f "\$PROJECT_DIR/dist-electron/main.cjs" ]]; then
  npm run build >/dev/null 2>&1 || true
fi

if [[ -x "\$ELECTRON_BIN" ]]; then
  exec "\$ELECTRON_BIN" "\$PROJECT_DIR" "\$@"
fi
exec "\$PROJECT_DIR/node_modules/.bin/electron" "\$PROJECT_DIR" "\$@"
EOF
chmod +x "$LAUNCHER_BIN"
ok "Создана CLI-команда: $LAUNCHER_BIN"

if [[ "$CREATE_SHORTCUT" == "yes" ]]; then
  if [[ "$PLATFORM" == "macos" ]]; then
    info "Создаю ярлык в ~/Applications, на Рабочем столе и в Dock..."
    node "$INSTALL_DIR/scripts/install-mac-shortcut.mjs" || warn "Не удалось создать ярлык Dock; запускайте через npm start."
  else
    info "Создаю ярлык в меню приложений Linux..."
    DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
    APPS_DIR="$DATA_HOME/applications"
    ICON_DIR="$DATA_HOME/icons/hicolor/512x512/apps"
    PIXMAPS_DIR="$DATA_HOME/pixmaps"
    mkdir -p "$APPS_DIR" "$ICON_DIR" "$PIXMAPS_DIR"

    ICON_TARGET="$ICON_DIR/overleaf-without-limits.png"
    cp "$INSTALL_DIR/assets/AppIcon.png" "$ICON_TARGET"
    cp "$INSTALL_DIR/assets/AppIcon.png" "$PIXMAPS_DIR/overleaf-without-limits.png"

    if [[ "$LAUNCHER_BIN" == *" "* ]]; then
      EXEC_LINE="\"$LAUNCHER_BIN\" %F"
    else
      EXEC_LINE="$LAUNCHER_BIN %F"
    fi

    DESKTOP_FILE="$APPS_DIR/overleaf-without-limits.desktop"
    cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Overleaf Without Limits
GenericName=LaTeX Editor
Comment=Local LaTeX Editor with Live PDF Preview and SyncTeX
Exec=$EXEC_LINE
Icon=$ICON_TARGET
Terminal=false
NoDisplay=false
Hidden=false
Categories=Office;Education;Development;TextEditor;
Keywords=latex;tex;overleaf;pdf;editor;math;
MimeType=text/x-tex;application/x-tex;
StartupNotify=true
StartupWMClass=overleaf-without-limits
EOF
    chmod 644 "$DESKTOP_FILE"

    # If custom XDG_DATA_HOME is set, also mirror to ~/.local/share/applications for launchers that hardcode it
    if [[ "$APPS_DIR" != "$HOME/.local/share/applications" ]]; then
      mkdir -p "$HOME/.local/share/applications"
      cp "$DESKTOP_FILE" "$HOME/.local/share/applications/overleaf-without-limits.desktop"
      chmod 644 "$HOME/.local/share/applications/overleaf-without-limits.desktop"
    fi

    # Also register system-wide in /usr/share/applications (guarantees visibility in wofi/rofi/fuzzel/Hyprland)
    if [[ -w /usr/share/applications ]] || command -v sudo >/dev/null 2>&1; then
      SYS_TMP_DESKTOP="$(mktemp)"
      cat > "$SYS_TMP_DESKTOP" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Overleaf Without Limits
GenericName=LaTeX Editor
Comment=Local LaTeX Editor with Live PDF Preview and SyncTeX
Exec=/usr/local/bin/overleaf-without-limits %F
Icon=/usr/share/pixmaps/overleaf-without-limits.png
Terminal=false
NoDisplay=false
Hidden=false
Categories=Office;Education;Development;TextEditor;
Keywords=latex;tex;overleaf;pdf;editor;math;
MimeType=text/x-tex;application/x-tex;
StartupNotify=true
StartupWMClass=overleaf-without-limits
EOF
      if [[ -w /usr/share/applications ]] && [[ -w /usr/local/bin ]]; then
        install -m 755 "$LAUNCHER_BIN" /usr/local/bin/overleaf-without-limits || true
        install -Dm 644 "$INSTALL_DIR/assets/AppIcon.png" /usr/share/pixmaps/overleaf-without-limits.png || true
        install -Dm 644 "$SYS_TMP_DESKTOP" /usr/share/applications/overleaf-without-limits.desktop || true
        command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
      elif sudo -n true 2>/dev/null || [[ -r /dev/tty ]]; then
        info "Регистрирую ярлык в /usr/share/applications (для wofi / rofi / системного меню)..."
        if sudo install -m 755 "$LAUNCHER_BIN" /usr/local/bin/overleaf-without-limits \
          && sudo install -Dm 644 "$INSTALL_DIR/assets/AppIcon.png" /usr/share/pixmaps/overleaf-without-limits.png \
          && sudo install -Dm 644 "$SYS_TMP_DESKTOP" /usr/share/applications/overleaf-without-limits.desktop; then
          command -v update-desktop-database >/dev/null 2>&1 && sudo update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
          ok "Ярлык также добавлен в /usr/share/applications/overleaf-without-limits.desktop"
        fi
      fi
      rm -f "$SYS_TMP_DESKTOP"
    fi

    # Clear wofi drun cache and refresh desktop/icon caches (wofi, rofi, fuzzel, GNOME, KDE, XFCE)
    rm -f "${XDG_CACHE_HOME:-$HOME/.cache}/wofi-drun" "$HOME/.cache/wofi-drun" >/dev/null 2>&1 || true
    if command -v update-desktop-database >/dev/null 2>&1; then
      update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
    fi
    if command -v gtk-update-icon-cache >/dev/null 2>&1; then
      gtk-update-icon-cache -f -t "$DATA_HOME/icons/hicolor" >/dev/null 2>&1 || true
    fi
    if command -v kbuildsycoca6 >/dev/null 2>&1; then
      kbuildsycoca6 >/dev/null 2>&1 || true
    elif command -v kbuildsycoca5 >/dev/null 2>&1; then
      kbuildsycoca5 >/dev/null 2>&1 || true
    fi
    if command -v desktop-file-validate >/dev/null 2>&1; then
      desktop-file-validate "$DESKTOP_FILE" >/dev/null 2>&1 || warn "desktop-file-validate сообщил предупреждение для $DESKTOP_FILE"
    fi
    ok "Ярлык добавлен в меню приложений: $DESKTOP_FILE"
  fi
fi

printf "\n${BOLD}${GREEN}Готово! Overleaf Without Limits установлен.${NC}\n"
printf "Запуск:\n"
if [[ "$PLATFORM" == "macos" ]]; then
  printf "  • В Spotlight / ~/Applications / на Рабочем столе / в Dock: «Overleaf Without Limits»\n"
else
  printf "  • В меню приложений (rofi / wofi / fuzzel / GNOME / KDE): «Overleaf Without Limits»\n"
  printf "  • Или командой: ${CYAN}%s${NC}\n" "$LAUNCHER_BIN"
fi
printf "  • Или в терминале: ${CYAN}cd \"%s\" && npm start${NC}\n\n" "$INSTALL_DIR"

if [[ "$AUTO_LAUNCH" == "yes" ]]; then
  info "Запускаю Overleaf Without Limits..."
  if [[ "$PLATFORM" == "macos" ]] && [[ -d "$HOME/Applications/Overleaf Without Limits.app" ]]; then
    open "$HOME/Applications/Overleaf Without Limits.app"
  elif [[ "$PLATFORM" == "macos" ]] && [[ -d "$HOME/Desktop/Overleaf Without Limits.app" ]]; then
    open "$HOME/Desktop/Overleaf Without Limits.app"
  else
    nohup "$LAUNCHER_BIN" >/dev/null 2>&1 &
  fi
fi
