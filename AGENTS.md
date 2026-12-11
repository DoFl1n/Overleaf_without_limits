# AGENTS.md — Инструкция для ИИ-агентов (Overleaf Without Limits)

**Overleaf Without Limits** — локальный десктоп-редактор LaTeX с живым PDF-просмотром, двусторонним SyncTeX, библиотекой проектов, галереей стилей и встроенным доступом для локальных ИИ-агентов.

Все изменения, сделанные через MCP или Local HTTP API, **мгновенно отображаются в открытом окне редактора и PDF-просмотрщике пользователя**.

---

## Быстрое подключение

### Способ 1 — MCP-сервер (рекомендуется)
Подходит для Antigravity, Claude Desktop, Claude Code, Cursor, Windsurf и любых MCP-клиентов:

```json
{
  "mcpServers": {
    "overleaf-without-limits": {
      "command": "node",
      "args": ["/path/to/Overleaf-Without-Limits/mcp/server.mjs"]
    }
  }
}
```
*(Готовый JSON с точным путём на вашем компьютере можно скопировать в один клик через кнопку **AI** на верхней панели приложения.)*

### Способ 2 — Прямой Local HTTP + JSON API
Подходит для Python-скриптов, локальных агентов (Ollama, OpenWebUI, LangChain, AutoGen) и CLI:

1. Прочитайте файл подключения `~/.overleaf-without-limits/api.json` (создаётся автоматически при запуске приложения с правами `0600`):
   ```json
   {
     "running": true,
     "baseUrl": "http://127.0.0.1:43821",
     "token": "<bearer-token>",
     "workspaceDir": "/Users/<user>/Documents/Overleaf Without Limits"
   }
   ```
2. Передавайте заголовок `Authorization: Bearer <token>` во всех запросах к `baseUrl`.

---

## Доступные инструменты (MCP / HTTP)

| MCP инструмент | HTTP эндпоинт | Назначение |
|---|---|---|
| `owl_health` | `GET /api/health` | Проверить статус приложения, открытый проект и TeX-движки |
| `owl_list_projects` | `GET /api/projects` | Список всех проектов в библиотеке |
| `owl_list_templates` | `GET /api/templates` | Список встроенных и пользовательских стилей |
| `owl_create_project` | `POST /api/projects` | Создать новый проект из стиля и сразу открыть его в окне |
| `owl_open_project` | `POST /api/projects/open` | Открыть существующую папку проекта в окне |
| `owl_save_custom_style` | `POST /api/templates` | Сохранить свой стиль / преамбулу LaTeX |
| `owl_list_files` | `GET /api/files` | Дерево файлов проекта |
| `owl_read_file` | `GET /api/file?path=main.tex` | Прочитать `.tex` / `.bib` / `.sty` файл |
| `owl_write_file` | `PUT /api/file` | Записать файл с живым обновлением редактора |
| `owl_insert_block` | `POST /api/insert-block` | Вставить блок LaTeX/TikZ на строку + автодобавить пакеты в преамбулу |
| `owl_import_file` | `POST /api/import-file` | Импортировать изображение/файл в проект (`images/`) |
| `owl_compile` | `POST /api/compile` | Скомпилировать PDF, обновить просмотрщик и вернуть ошибки/логи |
| `owl_synctex_forward` | `POST /api/synctex/forward` | Код (файл + строка) → страница и координаты PDF |
| `owl_synctex_inverse` | `POST /api/synctex/inverse` | PDF (страница + x, y) → файл и строка кода |

---

## Встроенные ID стилей (`templateId`)

- `kostrikin` — Стиль А. И. Кострикина («Введение в алгебру», `§` параграфы, упражнения, `tempora`)
- `shiryaev` — Стиль А. Н. Ширяева («Вероятность», макросы `\Prob`, `\Expect`, `\Var`, `paratype`)
- `classic-textbook` — Классический учебник (`book`, оглавление, `booktabs`)
- `modern-notes` — Современный конспект лекций (`tcolorbox` карточки)
- `scientific-article` — Научная статья в 2 колонки (`twocolumn`, `abstract`)
- `gost-report` — Курсовая / Диплом по ГОСТ 7.32 (`14pt`, полуторный интервал, поля ГОСТ)
- `beamer-metropolis` — Презентация 16:9 (`beamer` + `metropolis`)
- `minimal-clean` — Чистый минимальный документ

---

## Рекомендуемый рабочий цикл агента

1. Вызовите `owl_health`, чтобы убедиться, что приложение запущено, и узнать текущий проект.
2. При создании нового документа вызовите `owl_list_templates` → `owl_create_project`.
3. Вносите правки через `owl_write_file` или `owl_insert_block` (для TikZ-графиков передавайте `requiredPackages: ["tikz", "float"]`).
4. После каждого существенного изменения вызывайте `owl_compile` и проверяйте `success` и массив `logs` — при наличии ошибок исправьте их и пересоберите документ.
5. Для русского языка с `pdflatex` подключайте пакет шрифта (`\usepackage{paratype}` или `\usepackage{tempora}`) **до** `\usepackage[T2A]{fontenc}` и ставьте `russian` последним в `babel`: `\usepackage[english,russian]{babel}`.

Подробные примеры запросов (`curl`, Python, TikZ) см. в [docs/AI_AGENT_GUIDE.md](docs/AI_AGENT_GUIDE.md).
