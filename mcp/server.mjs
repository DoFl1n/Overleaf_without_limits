#!/usr/bin/env node
/**
 * Overleaf Without Limits — Local MCP Server (Model Context Protocol over stdio).
 *
 * Bridges any MCP-compatible AI agent (Antigravity, Claude Desktop, Claude Code,
 * Cursor, Windsurf, local LLM agents) to the running Overleaf Without Limits desktop app
 * via its authenticated loopback HTTP API (~/.overleaf-without-limits/api.json).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const PROTOCOL_VERSION = '2024-11-05';
const CONFIG_PATH = path.join(os.homedir(), '.overleaf-without-limits', 'api.json');

const TOOLS = [
  {
    name: 'owl_health',
    description:
      'Check whether Overleaf Without Limits is running, get the active project, workspace directory, and available LaTeX engines.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'owl_list_projects',
    description:
      'List all LaTeX projects stored in the Overleaf Without Limits library (~/Documents/Overleaf Without Limits and tracked external folders).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'owl_list_templates',
    description:
      'List all built-in LaTeX styles (kostrikin, shiryaev, classic-textbook, modern-notes, scientific-article, gost-report, beamer-metropolis, minimal-clean) and user custom styles.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'owl_create_project',
    description:
      'Create a new LaTeX project from a style template inside the central projects library and open it live in the editor window.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Human-readable project title' },
        author: { type: 'string', description: 'Author name for title page' },
        templateId: {
          type: 'string',
          description:
            'Template ID (e.g. kostrikin, shiryaev, classic-textbook, modern-notes, scientific-article, gost-report, beamer-metropolis, minimal-clean, or a custom-* ID)',
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'owl_open_project',
    description: 'Open an existing LaTeX project folder live in the Overleaf Without Limits window.',
    inputSchema: {
      type: 'object',
      properties: {
        projectRoot: { type: 'string', description: 'Absolute path to the project directory' },
      },
      required: ['projectRoot'],
    },
  },
  {
    name: 'owl_save_custom_style',
    description:
      'Create or update a reusable custom LaTeX style/preamble in the user template gallery.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Optional existing custom-* ID to update' },
        name: { type: 'string', description: 'Display name of the style' },
        subtitle: { type: 'string', description: 'Short subtitle' },
        description: { type: 'string', description: 'Description of the style' },
        category: {
          type: 'string',
          enum: ['textbook', 'notes', 'article', 'report', 'presentation', 'basic'],
        },
        recommendedEngine: { type: 'string', enum: ['pdflatex', 'xelatex', 'lualatex'] },
        sourceTex: {
          type: 'string',
          description: 'LaTeX preamble (up to \\begin{document}) or complete .tex template',
        },
      },
      required: ['name', 'sourceTex'],
    },
  },
  {
    name: 'owl_list_files',
    description: 'List files inside the active project (or an explicit projectRoot).',
    inputSchema: {
      type: 'object',
      properties: {
        projectRoot: { type: 'string', description: 'Optional project root path (defaults to active project)' },
      },
    },
  },
  {
    name: 'owl_read_file',
    description: 'Read a text/LaTeX file from the active project (or specified projectRoot).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside project, e.g. main.tex' },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
      required: ['path'],
    },
  },
  {
    name: 'owl_write_file',
    description:
      'Write full text content to a file inside the active project and live-update the open CodeMirror editor.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside project, e.g. main.tex' },
        content: { type: 'string', description: 'Complete file content' },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'owl_insert_block',
    description:
      'Insert a LaTeX or TikZ block into a .tex file at a target line, automatically adding any missing requiredPackages (e.g. ["tikz", "float"]) to the preamble and highlighting the inserted code live in the editor.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative .tex path (defaults to active mainFile)' },
        line: { type: 'number', description: '1-based target line number (defaults to before \\end{document})' },
        snippet: { type: 'string', description: 'LaTeX/TikZ snippet to insert' },
        requiredPackages: {
          type: 'array',
          items: { type: 'string' },
          description: 'LaTeX packages to ensure in preamble, e.g. ["tikz", "float"]',
        },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
      required: ['snippet'],
    },
  },
  {
    name: 'owl_compile',
    description:
      'Compile the active (or specified) LaTeX project, live-refresh the PDF preview pane, and return structured errors, warnings, missing packages, and PDF path.',
    inputSchema: {
      type: 'object',
      properties: {
        engine: { type: 'string', enum: ['pdflatex', 'xelatex', 'lualatex'] },
        mainFile: { type: 'string', description: 'Optional main .tex file' },
        autoInstallPackages: { type: 'boolean', description: 'Auto-install missing packages via tlmgr' },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
    },
  },
  {
    name: 'owl_import_file',
    description:
      'Copy an existing local image or file from disk into the project (images auto-route to images/).',
    inputSchema: {
      type: 'object',
      properties: {
        sourcePath: { type: 'string', description: 'Absolute path to the file on disk' },
        fileName: { type: 'string', description: 'Optional destination filename' },
        targetSubdir: { type: 'string', description: 'Optional target subfolder inside project' },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
      required: ['sourcePath'],
    },
  },
  {
    name: 'owl_synctex_forward',
    description: 'Map a LaTeX source file + line number to PDF page & coordinates via SyncTeX.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceFile: { type: 'string', description: 'Relative path to .tex file, e.g. main.tex' },
        line: { type: 'number', description: '1-based line number' },
        column: { type: 'number', description: 'Optional column' },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
      required: ['line'],
    },
  },
  {
    name: 'owl_synctex_inverse',
    description: 'Map PDF page & coordinates (in 72 dpi big points from top-left) to LaTeX source file + line via SyncTeX.',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'number', description: '1-based PDF page number' },
        x: { type: 'number', description: 'Horizontal point coordinate from top-left' },
        y: { type: 'number', description: 'Vertical point coordinate from top-left' },
        projectRoot: { type: 'string', description: 'Optional project root path' },
      },
      required: ['page', 'x', 'y'],
    },
  },
];

async function loadApiConfig() {
  let raw;
  try {
    raw = await fs.readFile(CONFIG_PATH, 'utf8');
  } catch {
    throw new Error(
      `Overleaf Without Limits API config not found at ${CONFIG_PATH}. Please launch the desktop app first.`
    );
  }
  const cfg = JSON.parse(raw);
  if (!cfg.running || !cfg.baseUrl || !cfg.token) {
    throw new Error(
      'Overleaf Without Limits local API is currently stopped. Open the app and enable AI / API access in the toolbar.'
    );
  }
  return cfg;
}

async function callLocalApi(method, endpoint, body) {
  const cfg = await loadApiConfig();
  const res = await fetch(`${cfg.baseUrl}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}: ${text}`);
  }
  return data;
}

async function handleToolCall(name, args = {}) {
  switch (name) {
    case 'owl_health':
      return callLocalApi('GET', '/api/health');
    case 'owl_list_projects':
      return callLocalApi('GET', '/api/projects');
    case 'owl_list_templates':
      return callLocalApi('GET', '/api/templates');
    case 'owl_create_project':
      return callLocalApi('POST', '/api/projects', args);
    case 'owl_open_project':
      return callLocalApi('POST', '/api/projects/open', args);
    case 'owl_save_custom_style':
      return callLocalApi('POST', '/api/templates', args);
    case 'owl_list_files': {
      const qs = args.projectRoot
        ? `?projectRoot=${encodeURIComponent(args.projectRoot)}`
        : '';
      return callLocalApi('GET', `/api/files${qs}`);
    }
    case 'owl_read_file': {
      const params = new URLSearchParams();
      if (args.path) params.set('path', String(args.path));
      if (args.projectRoot) params.set('projectRoot', String(args.projectRoot));
      return callLocalApi('GET', `/api/file?${params.toString()}`);
    }
    case 'owl_write_file':
      return callLocalApi('PUT', '/api/file', args);
    case 'owl_insert_block':
      return callLocalApi('POST', '/api/insert-block', args);
    case 'owl_compile':
      return callLocalApi('POST', '/api/compile', args);
    case 'owl_import_file':
      return callLocalApi('POST', '/api/import-file', args);
    case 'owl_synctex_forward':
      return callLocalApi('POST', '/api/synctex/forward', args);
    case 'owl_synctex_inverse':
      return callLocalApi('POST', '/api/synctex/inverse', args);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function writeResponse(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

async function handleJsonRpc(msg) {
  const { id, method, params } = msg;

  // Notifications have no id and expect no response
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return;
  }

  try {
    if (method === 'initialize') {
      writeResponse({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: 'overleaf-without-limits',
            version: '0.1.0',
          },
        },
      });
      return;
    }

    if (method === 'ping') {
      writeResponse({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      writeResponse({
        jsonrpc: '2.0',
        id,
        result: { tools: TOOLS },
      });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await handleToolCall(toolName, toolArgs);
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2),
              },
            ],
          },
        });
      } catch (toolErr) {
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: toolErr instanceof Error ? toolErr.message : String(toolErr),
              },
            ],
          },
        });
      }
      return;
    }

    if (id !== undefined) {
      writeResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  } catch (err) {
    if (id !== undefined) {
      writeResponse({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    handleJsonRpc(parsed);
  } catch {
    // ignore malformed lines
  }
});
