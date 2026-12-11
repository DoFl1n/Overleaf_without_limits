# Кроссплатформенная архитектура (macOS / Windows / Linux)

Приложение построено по принципу **Platform Abstraction Layer (PAL)**: вся прикладная логика редактора, компиляции LaTeX, SyncTeX, графиков TikZ, стилей и ИИ-API полностью независима от ОС. Любая новая функция работы с документом или конспектом автоматически работает одинаково на **macOS, Windows и Linux**.

---

## Граница ответственности слоёв

### 1. Слой ОС (единственное место с OS-зависимым кодом)
- **`electron/platform/index.ts`** — единый адаптер операционной системы:
  - `detectPlatformInfo()` — определяет ОС (`macos` / `windows` / `linux`), модификатор клавиш (`⌘` / `Ctrl+`), название файлового менеджера (`Finder` / `Проводник` / `Файловый менеджер`) и стиль заголовка окна.
  - `getExtraTexPaths()`, `getUserFontsDir()` и `getEnhancedEnv()` — пути к TeX Live / MacTeX / MiKTeX / TinyTeX и пользовательским шрифтам (`OSFONTDIR`) с учётом `path.delimiter` (`:` или `;`) и регистра переменной `Path`/`PATH`.
  - `findExecutable()` — кроссплатформенный поиск бинарников без вызова `which`/`where` (учитывает `PATHEXT` `.exe`/`.cmd`/`.bat` на Windows; кэширует только найденные пути, чтобы свежеустановленный TeX подхватывался сразу).
  - `execTool()` — запуск TeX-утилит со скрытием консольного окна на Windows (`windowsHide: true`) и безопасным экранированием `.bat`/`.cmd` обёрток.
  - `refreshOsFontCache()` — обновление кэша шрифтов (`fc-cache` на Linux, `luaotfload-tool --update`) после автозагрузки новых шрифтов.
  - `readClipboardFilePaths()` — чтение скопированных файлов из буфера обмена (`NSFilenamesPboardType`/`public.file-url` на macOS, `FileNameW` на Windows, `text/uri-list` на Linux).
  - `isPathInside()` / `arePathsEqual()` — сравнение путей с учётом регистронезависимости Windows.
  - `writePrivateFile()` — права `0600` на POSIX и стандартные права пользователя на Windows.
  - `getWindowChromeOptions()` / `shouldQuitOnAllWindowsClosed()` — нативное поведение окна на каждой ОС.
  - `selectReleaseAssetForPlatform()` / `getUpdateInstallMode()` / `executeDownloadedUpdate()` — гибридное автообновление через `git` или установщики GitHub Releases.
- **`src/utils/platform.ts`** — лёгкая обёртка для UI (`getPlatform()`, `shortcutLabel('S')`), читающая метаданные из `window.api.platform`.

### 2. Кроссплатформенное ядро (100% OS-agnostic)
Все остальные модули не содержат проверок `process.platform` и автоматически масштабируются на все ОС:
- `electron/services/latexCompiler.ts` — компиляция через `latexmk` с автоматическим fallback на прямой вызов `pdflatex`/`xelatex`/`lualatex` (+ `biber`/`bibtex`/`makeindex` без Perl), автопереключение движка на `LuaLaTeX`/`XeLaTeX` при использовании `fontspec`/`luacode`, разбор 79-символьных переносов строк TeX и автоустановка пакетов через `tlmgr` / `mpm`.
- `electron/services/fontInstaller.ts` — автоматическая загрузка отсутствующих OpenType/TrueType-шрифтов из Google Fonts в пользовательский каталог без `sudo`.
- `electron/services/synctexService.ts` — двусторонний SyncTeX с нормализацией CRLF/LF и относительными POSIX-путями (исключает конфликт двоеточий `C:\...` на Windows).
- `electron/services/updateService.ts` — проверка релизов GitHub с белым списком HTTPS-хостов и автообновление.
- `electron/services/projectService.ts`, `projectsLibrary.ts`, `templates.ts`, `customTemplates.ts`, `texInserter.ts`, `agentApiServer.ts`.
- `src/components/*`, `src/utils/mathExpr.ts`, `src/utils/graphTikz.ts`, `src/utils/odeSolver.ts`, `mcp/server.mjs`.

---

## Верификация и тестирование

- `npm run typecheck` — строгая проверка типов TypeScript (renderer + Electron main).
- `npm test` — unit-тесты (`node:test`) на парсер логов, автовыбор движка, безопасность URL, математический парсер, чистоту PAL и формат `install.ps1`.
- `npm run verify:formal` — формальная верификация (автоматы Бюхи / LTL, PDA для LaTeX, CFG математических выражений и ОДУ, инварианты путей и обновлений).

---

## Сборка дистрибутивов под разные ОС

Конфигурация упаковки описана в `electron-builder.yml` (пакет `electron-builder` вызывается автоматически через `npx` скриптами `npm run dist:mac`, `npm run dist:win`, `npm run dist:linux` и в GitHub Actions `.github/workflows/release.yml`):
- **macOS:** `.dmg`, `.zip` (`arm64`, `x64`)
- **Windows:** NSIS-установщик `.exe` и `portable` (`x64`)
- **Linux:** `.AppImage`, `.deb` (`x64`)
