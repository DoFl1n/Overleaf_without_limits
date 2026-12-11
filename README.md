# Overleaf Without Limits

Локальный кроссплатформенный десктоп-редактор **LaTeX** (macOS, Windows, Linux) без ограничений на время компиляции и размер проекта: живой предпросмотр PDF, двусторонний SyncTeX, перетаскивание изображений прямо в PDF, галерея стилей, интерактивный конструктор графиков и решений ОДУ, генератор рукописного шрифта `.otf` и встроенный MCP/HTTP-интерфейс для локальных ИИ-агентов.

<p align="center">
  <a href="https://github.com/DoFl1n/Overleaf_without_limits/releases/latest">
    <img src="https://img.shields.io/badge/Скачать_установщик_(macOS_•_Windows_•_Linux)-GitHub_Releases-10b981?style=for-the-badge&logo=github" alt="Скачать установщик" />
  </a>
  <a href="https://github.com/DoFl1n/Overleaf_without_limits/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/DoFl1n/Overleaf_without_limits/ci.yml?style=for-the-badge&label=CI_%26_B%C3%BCchi_Verification" alt="CI Status" />
  </a>
</p>

---

## Быстрая установка

### Способ 1 — Кнопкой прямо из GitHub (готовый установщик)

Откройте [**Releases → Latest**](https://github.com/DoFl1n/Overleaf_without_limits/releases/latest) и скачайте файл для вашей ОС:
- **macOS (Apple Silicon / Intel):** `.dmg` или `.zip`
- **Windows:** `.exe` (установщик NSIS или portable)
- **Linux:** `.AppImage` или `.deb`

> Node.js в этом варианте **не требуется** — нужно только наличие LaTeX (`MacTeX` / `BasicTeX`, `MiKTeX` или `TeX Live`).
>
> *macOS:* так как сборка не подписана платным сертификатом Apple Developer, при первом запуске откройте приложение через **правый клик → Открыть** или выполните `xattr -cr "/Applications/Overleaf Without Limits.app"`.

---

### Способ 2 — Одной командой в терминале (с автоустановкой всех зависимостей)

Скрипт сам проверит и при необходимости **автоматически установит** `git`, `Node.js`, склонирует проект, установит npm-пакеты, соберёт приложение, создаст ярлык (на macOS — на Рабочем столе и в Dock) и предложит установить LaTeX (`BasicTeX` / `TeX Live` / `MiKTeX`), если движок ещё не установлен.

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/DoFl1n/Overleaf_without_limits/main/install.sh | bash
```

Полностью автоматический режим (включая установку LaTeX и мгновенный запуск):
```bash
curl -fsSL https://raw.githubusercontent.com/DoFl1n/Overleaf_without_limits/main/install.sh | bash -s -- --with-tex --launch
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/DoFl1n/Overleaf_without_limits/main/install.ps1 | iex
```

---

## Основные возможности

- **Живой PDF + двусторонний SyncTeX:** двойной клик по слову в PDF переводит курсор на нужную строку `.tex`, а кнопка «В PDF» подсвечивает соответствующее место на странице.
- **Drag-and-Drop фото прямо в PDF:** перетащите изображение на нужный абзац PDF — редактор через SyncTeX найдёт безопасное место вне формул/таблиц, скопирует файл в `images/`, добавит нужные пакеты в преамбулу и вставит блок `\begin{figure}`. Также поддерживаются `Cmd/Ctrl+V` и импорт файлов в дерево проекта.
- **Библиотека проектов и 9 встроенных стилей + свои преамбулы:** стили Кострикина, Ширяева, классический учебник, современный конспект, научная статья, ГОСТ 7.32, презентация Beamer Metropolis, рукописная тетрадь (`LuaLaTeX`) и минимальный шаблон.
- **Конструктор графиков TikZ:** формулы, рисование кривых от руки со сглаживанием, прямые, векторы, окружности, точки и подписи → чистый код TikZ.
- **Визуализатор ОДУ произвольного порядка (задача Коши):** численный решатель RK45, поле направлений, фазовые портреты, поиск особых решений и огибающих + выделение формулы/ОДУ прямо в коде для мгновенного построения графика.
- **Генератор рукописного шрифта (`.otf`):** рисование символов или сканирование бланка А4 с 1–3 вариантами на букву и автоподключением к «Рукописной тетради».
- **Доступ для локальных ИИ-агентов:** встроенный MCP-сервер (`mcp/server.mjs`) и локальный loopback HTTP API (`127.0.0.1:43821`) с живой синхронизацией окна редактора. Подробнее — [AGENTS.md](AGENTS.md) и [docs/AI_AGENT_GUIDE.md](docs/AI_AGENT_GUIDE.md).
- **Встроенные обновления:** приложение само проверяет новые версии на GitHub Releases и показывает кнопку обновления в верхней панели — на Windows (`.exe`) и Linux (`.AppImage`), а также при установке из терминала (`install.sh` / `install.ps1`) обновляется автоматически в 1 клик; на macOS (`.dmg`) скачивает свежий образ и открывает его сразу в Finder.
- **Формальная верификация:** встроенный LTL Model Checker на автоматах Бюхи (`Tarjan SCC` + `Nested DFS`) и магазинный автомат (PDA) для LaTeX-вставок и парсеров формул (`npm run verify:formal`).

---

## Ручная установка и разработка

```bash
git clone https://github.com/DoFl1n/Overleaf_without_limits.git
cd Overleaf_without_limits
npm install
npm run start        # сборка и запуск
npm run dev          # режим разработки (hot reload)
npm run typecheck    # проверка TypeScript
npm run verify:formal # формальная верификация (автоматы Бюхи + PDA + CFG)
```

Архитектура и кроссплатформенный слой описаны в [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
