# Руководство по подключению локальных ИИ и ИИ-агентов

**Overleaf Without Limits** предоставляет два способа управления приложением со стороны локальных нейросетей и ИИ-агентов:

1. **MCP-сервер (Model Context Protocol over stdio)** — `mcp/server.mjs` (для Antigravity, Claude Desktop, Claude Code, Cursor, Windsurf, Cline, Zed и др.).
2. **Локальный HTTP + JSON API** — `http://127.0.0.1:43821` (для Python, Node.js, Ollama/OpenWebUI, LangChain, bash/curl).

Все операции через оба интерфейса **синхронизируются с графическим окном в реальном времени**: пользователь сразу видит созданный проект, отредактированный код LaTeX, вставленные графики TikZ и обновлённый PDF.

---

## 1. Безопасность и управление доступом

- API слушает **исключительно локальный loopback-интерфейс `127.0.0.1`** (недоступен из локальной сети и интернета).
- Каждый запрос требует заголовок `Authorization: Bearer <token>`.
- Параметры подключения (`baseUrl`, `port`, `token`, `workspaceDir`) автоматически сохраняются в файл:
  ```
  ~/.overleaf-without-limits/api.json
  ```
  с правами доступа `0600` (только текущий пользователь).
- В самом приложении доступ можно в любой момент включить/отключить и скопировать конфиг через кнопку **`AI`** на верхней панели.

---

## 2. Подключение через MCP (рекомендуется)

Добавьте сервер в конфигурацию вашего ИИ-клиента:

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
*(Точный путь на вашем устройстве приложение подставляет автоматически в окне кнопки **AI** на верхней панели.)*

> Сервер не требует внешних npm-зависимостей (работает на стандартном Node.js 18+) и сам подхватывает актуальный порт и токен из `~/.overleaf-without-limits/api.json`.

---

## 3. Подключение через Local HTTP + JSON API

### Пример на `curl`

```bash
CFG="$HOME/.overleaf-without-limits/api.json"
URL=$(node -pe "JSON.parse(require('fs').readFileSync('$CFG','utf8')).baseUrl")
TOKEN=$(node -pe "JSON.parse(require('fs').readFileSync('$CFG','utf8')).token")

# 1. Проверить статус
curl -s -H "Authorization: Bearer $TOKEN" "$URL/api/health"

# 2. Создать новый проект в стиле А. И. Кострикина
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Лекции по линейной алгебре","author":"И. Иванов","templateId":"kostrikin"}' \
  "$URL/api/projects"

# 3. Вставить векторный график TikZ (пакеты tikz и float добавятся сами)
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "snippet": "\\begin{figure}[H]\n  \\centering\n  \\begin{tikzpicture}\n    \\draw[->] (-3,0) -- (3,0) node[right] {$x$};\n    \\draw[->] (0,-2) -- (0,2) node[above] {$y$};\n    \\draw[blue, thick, domain=-2.5:2.5, smooth] plot (\\x, {sin(\\x r)});\n  \\end{tikzpicture}\n  \\caption{График $\\sin x$}\n\\end{figure}",
    "requiredPackages": ["tikz", "float"]
  }' \
  "$URL/api/insert-block"

# 4. Скомпилировать документ и обновить PDF на экране
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"engine":"pdflatex"}' \
  "$URL/api/compile"
```

### Пример на Python (для локальных агентов / Ollama / LangChain)

```python
import json
import os
import urllib.request

cfg_path = os.path.expanduser("~/.overleaf-without-limits/api.json")
with open(cfg_path, "r", encoding="utf-8") as f:
    cfg = json.load(f)

def owl_api(method: str, path: str, payload: dict | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"{cfg['baseUrl']}{path}",
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {cfg['token']}",
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode("utf-8"))

# Создать проект в стиле Ширяева и скомпилировать
proj = owl_api("POST", "/api/projects", {
    "name": "Теория вероятностей — Семинар 1",
    "author": "AI Assistant",
    "templateId": "shiryaev",
})
compile_res = owl_api("POST", "/api/compile", {"projectRoot": proj["rootPath"]})
print("Compiled:", compile_res["success"], "PDF:", compile_res.get("pdfPath"))
```

---

## 4. Полный справочник HTTP API

- `GET /api/health` — статус приложения, `workspaceDir`, `activeProject`, доступные TeX-инструменты.
- `GET /api/projects` — список всех проектов библиотеки.
- `POST /api/projects` — `{ name, author?, templateId? }` → создаёт проект в `~/Documents/Overleaf Without Limits/` и открывает в окне.
- `POST /api/projects/open` — `{ projectRoot }` → открывает указанную папку проекта в окне.
- `GET /api/templates` — список всех встроенных и пользовательских стилей.
- `POST /api/templates` — `{ id?, name, subtitle?, description?, category?, recommendedEngine?, accent?, sourceTex }` → сохраняет пользовательский стиль.
- `DELETE /api/templates/:id` — удаляет пользовательский стиль.
- `GET /api/files?projectRoot=...` — дерево файлов проекта.
- `GET /api/file?path=main.tex&projectRoot=...` — чтение файла.
- `PUT /api/file` — `{ path?, content, projectRoot? }` → запись файла с мгновенным обновлением редактора.
- `POST /api/insert-block` — `{ path?, line?, snippet, requiredPackages?, projectRoot? }` → умная вставка LaTeX/TikZ блока с автоматическим добавлением пакетов в преамбулу.
- `POST /api/import-file` — `{ sourcePath, fileName?, targetSubdir?, projectRoot? }` → копирование локальной картинки или файла в проект.
- `POST /api/compile` — `{ projectRoot?, mainFile?, engine?, autoInstallPackages? }` → сборка PDF, обновление окна и возврат `success`, `pdfPath`, `logs`, `missingPackages`, `durationMs`.
- `POST /api/synctex/forward` — `{ sourceFile?, line, column?, projectRoot? }` → координаты PDF для строки кода.
- `POST /api/synctex/inverse` — `{ page, x, y, projectRoot? }` → файл и строка кода для точки на странице PDF.
