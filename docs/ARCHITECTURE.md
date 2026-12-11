# Кроссплатформенная архитектура (macOS / Windows / Linux)

Приложение построено по принципу **Platform Abstraction Layer (PAL)**: вся прикладная логика редактора, компиляции LaTeX, SyncTeX, графиков TikZ, стилей и ИИ-API полностью независима от ОС. Любая новая функция работы с документом или конспектом автоматически работает одинаково на **macOS, Windows и Linux**.

---

## Граница ответственности слоёв

### 1. Слой ОС (единственное место с OS-зависимым кодом)
- **`electron/platform/index.ts`** — единый адаптер операционной системы:
  - `detectPlatformInfo()` — определяет ОС (`macos` / `windows` / `linux`), модификатор клавиш (`⌘` / `Ctrl+`), название файлового менеджера (`Finder` / `Проводник` / `Файловый менеджер`) и стиль заголовка окна.
  - `getExtraTexPaths()` и `getEnhancedEnv()` — пути к TeX Live / MacTeX / MiKTeX / TinyTeX с учётом `path.delimiter` (`:` или `;`) и регистра переменной `Path`/`PATH`.
  - `findExecutable()` — кроссплатформенный поиск бинарников без вызова `which`/`where` (учитывает `PATHEXT` `.exe`/`.cmd`/`.bat` на Windows).
  - `execTool()` — запуск TeX-утилит со скрытием консольного окна на Windows (`windowsHide: true`) и поддержкой `.bat`/`.cmd` обёрток.
  - `readClipboardFilePaths()` — чтение скопированных файлов из буфера обмена (`NSFilenamesPboardType`/`public.file-url` на macOS, `FileNameW` на Windows, `text/uri-list` на Linux).
  - `isPathInside()` / `arePathsEqual()` — сравнение путей с учётом регистронезависимости Windows.
  - `writePrivateFile()` — права `0600` на POSIX и стандартные права пользователя на Windows.
  - `getWindowChromeOptions()` / `shouldQuitOnAllWindowsClosed()` — нативное поведение окна на каждой ОС.
- **`src/utils/platform.ts`** — лёгкая обёртка для UI (`getPlatform()`, `shortcutLabel('S')`), читающая метаданные из `window.api.platform`.

### 2. Кроссплатформенное ядро (100% OS-agnostic)
Все остальные модули не содержат проверок `process.platform` и автоматически масштабируются на все ОС:
- `electron/services/latexCompiler.ts` — компиляция через `latexmk` с автоматическим fallback на прямой вызов `pdflatex`/`xelatex`/`lualatex` (для минимальных сборок MiKTeX без Perl) и установкой пакетов через `tlmgr` или `mpm`.
- `electron/services/synctexService.ts` — двусторонний SyncTeX с использованием относительных POSIX-путей (исключает конфликт двоеточий `C:\...` на Windows).
- `electron/services/projectService.ts`, `projectsLibrary.ts`, `templates.ts`, `customTemplates.ts`, `texInserter.ts`, `agentApiServer.ts`.
- `src/components/*`, `src/utils/graphTikz.ts`, `mcp/server.mjs`.

---

## Сборка дистрибутивов под разные ОС

Конфигурация упаковки описана в `electron-builder.yml` (для сборки установщиков достаточно установить `electron-builder` в `devDependencies`):
- **macOS:** `.dmg`, `.zip` (`arm64`, `x64`)
- **Windows:** NSIS-установщик `.exe` и `portable` (`x64`, `arm64`)
- **Linux:** `.AppImage`, `.deb` (`x64`, `arm64`)
