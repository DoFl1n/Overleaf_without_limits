import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type {
  AgentApiInfo,
  AgentUiEvent,
  CompileResult,
  CreateTemplatedProjectRequest,
  CustomTemplateInput,
  TexEngine,
} from '../../src/types/api';
import { detectToolStatus } from './env';
import { arePathsEqual, writePrivateFile } from '../platform';
import {
  deleteCustomTemplate,
  listAllTemplates,
  saveCustomTemplate,
} from './customTemplates';
import {
  createTemplatedProject,
  listLibraryProjects,
  openProjectWithMeta,
  touchProjectUpdated,
} from './projectsLibrary';
import {
  importFilesToProject,
  listProjectFiles,
  safeResolve,
} from './projectService';
import { compileLatexProject } from './latexCompiler';
import { runSyncTexForward, runSyncTexInverse } from './synctexService';
import { smartInsertBlockInTex } from './texInserter';

const DEFAULT_PORT = 43821;
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

export interface AgentApiContext {
  getUserDataDir: () => string;
  getWorkspaceDir: () => string;
  getMcpServerPath: () => string;
  getActiveProject: () => {
    projectRoot: string;
    mainFile: string;
    engine: TexEngine;
  } | null;
  setActiveProject: (projectRoot: string, mainFile: string, engine: TexEngine) => void;
  emitUiEvent: (event: AgentUiEvent) => void;
}

function getConfigDir(): string {
  return path.join(os.homedir(), '.overleaf-without-limits');
}

export function getAgentConfigFilePath(): string {
  return path.join(getConfigDir(), 'api.json');
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export class AgentApiServer {
  private server: http.Server | null = null;
  private port = DEFAULT_PORT;
  private token = '';
  private enabled = false;
  private ctx: AgentApiContext;

  constructor(ctx: AgentApiContext) {
    this.ctx = ctx;
  }

  private async loadOrCreateToken(): Promise<string> {
    if (this.token) return this.token;
    const cfgPath = getAgentConfigFilePath();
    try {
      const raw = await fs.readFile(cfgPath, 'utf8');
      const parsed = JSON.parse(raw) as { token?: string };
      if (parsed.token && parsed.token.length >= 32) {
        this.token = parsed.token;
        return this.token;
      }
    } catch {
      // create fresh token
    }
    this.token = crypto.randomBytes(24).toString('hex');
    return this.token;
  }

  private async persistConnectionFile(running: boolean): Promise<void> {
    const cfgPath = getAgentConfigFilePath();
    const payload = {
      running,
      host: '127.0.0.1',
      port: this.port,
      baseUrl: `http://127.0.0.1:${this.port}`,
      token: this.token,
      workspaceDir: this.ctx.getWorkspaceDir(),
      mcpServerPath: this.ctx.getMcpServerPath(),
      updatedAt: new Date().toISOString(),
    };
    await writePrivateFile(cfgPath, JSON.stringify(payload, null, 2));
  }

  public getInfo(): AgentApiInfo {
    return {
      enabled: this.enabled,
      port: this.port,
      baseUrl: `http://127.0.0.1:${this.port}`,
      token: this.token,
      configPath: getAgentConfigFilePath(),
      mcpServerPath: this.ctx.getMcpServerPath(),
    };
  }

  public async start(): Promise<AgentApiInfo> {
    if (this.server && this.enabled) return this.getInfo();
    await this.loadOrCreateToken();

    const server = http.createServer((req, res) => {
      this.handleRequest(req, res).catch((err: unknown) => {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    });

    await new Promise<void>((resolve, reject) => {
      const tryListen = (candidatePort: number) => {
        server.once('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && candidatePort < DEFAULT_PORT + 20) {
            tryListen(candidatePort + 1);
          } else {
            reject(err);
          }
        });
        server.listen(candidatePort, '127.0.0.1', () => {
          this.port = candidatePort;
          resolve();
        });
      };
      tryListen(DEFAULT_PORT);
    });

    this.server = server;
    this.enabled = true;
    await this.persistConnectionFile(true);
    return this.getInfo();
  }

  public async stop(): Promise<AgentApiInfo> {
    if (this.server) {
      await new Promise<void>((resolve) => {
        this.server!.close(() => resolve());
      });
      this.server = null;
    }
    this.enabled = false;
    await this.persistConnectionFile(false).catch(() => {});
    return this.getInfo();
  }

  private resolveProjectRoot(explicit?: unknown): {
    projectRoot: string;
    mainFile: string;
    engine: TexEngine;
  } {
    const active = this.ctx.getActiveProject();
    if (typeof explicit === 'string' && explicit.trim()) {
      const root = path.resolve(explicit.trim());
      return {
        projectRoot: root,
        mainFile: active && arePathsEqual(active.projectRoot, root) ? active.mainFile : 'main.tex',
        engine: active && arePathsEqual(active.projectRoot, root) ? active.engine : 'pdflatex',
      };
    }
    if (!active) {
      throw new Error('No active project open. Pass projectRoot or open/create a project first.');
    }
    return active;
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    const authHeader = req.headers.authorization || '';
    const expected = `Bearer ${this.token}`;
    const authBuf = Buffer.from(authHeader, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const authorized =
      authBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(authBuf, expectedBuf);
    if (!authorized) {
      sendJson(res, 401, {
        error: 'Unauthorized. Pass Authorization: Bearer <token> from ~/.overleaf-without-limits/api.json',
      });
      return;
    }

    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    // GET /api/health
    if (method === 'GET' && pathname === '/api/health') {
      const tools = await detectToolStatus();
      sendJson(res, 200, {
        status: 'ok',
        app: 'Overleaf Without Limits',
        workspaceDir: this.ctx.getWorkspaceDir(),
        activeProject: this.ctx.getActiveProject(),
        tools,
      });
      return;
    }

    // GET /api/projects
    if (method === 'GET' && pathname === '/api/projects') {
      const snap = await listLibraryProjects(
        this.ctx.getUserDataDir(),
        this.ctx.getWorkspaceDir()
      );
      sendJson(res, 200, snap);
      return;
    }

    // POST /api/projects (create from template & open in GUI)
    if (method === 'POST' && pathname === '/api/projects') {
      const body = await readJsonBody(req);
      const createReq: CreateTemplatedProjectRequest = {
        name: String(body.name || 'AI Project'),
        author: typeof body.author === 'string' ? body.author : 'Автор',
        templateId: String(body.templateId || 'minimal-clean'),
      };
      const info = await createTemplatedProject(this.ctx.getWorkspaceDir(), createReq);
      this.ctx.setActiveProject(info.rootPath, info.mainFile, info.engine ?? 'pdflatex');
      this.ctx.emitUiEvent({
        type: 'project-opened',
        project: info,
        message: `AI создал проект «${info.name}»`,
      });
      sendJson(res, 201, info);
      return;
    }

    // POST /api/projects/open
    if (method === 'POST' && pathname === '/api/projects/open') {
      const body = await readJsonBody(req);
      if (typeof body.projectRoot !== 'string' || !body.projectRoot.trim()) {
        sendJson(res, 400, { error: 'projectRoot is required' });
        return;
      }
      const info = await openProjectWithMeta(
        this.ctx.getUserDataDir(),
        this.ctx.getWorkspaceDir(),
        body.projectRoot
      );
      this.ctx.setActiveProject(info.rootPath, info.mainFile, info.engine ?? 'pdflatex');
      this.ctx.emitUiEvent({
        type: 'project-opened',
        project: info,
        message: `AI открыл проект «${info.name}»`,
      });
      sendJson(res, 200, info);
      return;
    }

    // GET /api/templates
    if (method === 'GET' && pathname === '/api/templates') {
      const list = await listAllTemplates(this.ctx.getWorkspaceDir());
      sendJson(res, 200, { templates: list });
      return;
    }

    // POST /api/templates (create/update custom style)
    if (method === 'POST' && pathname === '/api/templates') {
      const body = await readJsonBody(req);
      if (typeof body.sourceTex !== 'string' || !body.sourceTex.trim()) {
        sendJson(res, 400, { error: 'sourceTex is required' });
        return;
      }
      const input: CustomTemplateInput = {
        id: typeof body.id === 'string' ? body.id : undefined,
        name: String(body.name || 'AI Custom Style'),
        subtitle: typeof body.subtitle === 'string' ? body.subtitle : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        category: (body.category as CustomTemplateInput['category']) || 'notes',
        recommendedEngine: (body.recommendedEngine as TexEngine) || 'pdflatex',
        accent: typeof body.accent === 'string' ? body.accent : '#10b981',
        sourceTex: body.sourceTex,
      };
      const saved = await saveCustomTemplate(this.ctx.getWorkspaceDir(), input);
      this.ctx.emitUiEvent({
        type: 'templates-updated',
        message: `AI сохранил стиль «${saved.name}»`,
      });
      sendJson(res, 201, saved);
      return;
    }

    // DELETE /api/templates/:id
    if (method === 'DELETE' && pathname.startsWith('/api/templates/')) {
      const id = decodeURIComponent(pathname.slice('/api/templates/'.length));
      await deleteCustomTemplate(this.ctx.getWorkspaceDir(), id);
      this.ctx.emitUiEvent({ type: 'templates-updated' });
      sendJson(res, 200, { deleted: id });
      return;
    }

    // GET /api/files
    if (method === 'GET' && pathname === '/api/files') {
      const target = this.resolveProjectRoot(url.searchParams.get('projectRoot'));
      const files = await listProjectFiles(target.projectRoot);
      sendJson(res, 200, { projectRoot: target.projectRoot, files });
      return;
    }

    // GET /api/file?path=main.tex
    if (method === 'GET' && pathname === '/api/file') {
      const target = this.resolveProjectRoot(url.searchParams.get('projectRoot'));
      const relPath = url.searchParams.get('path') || target.mainFile;
      const abs = safeResolve(target.projectRoot, relPath);
      const content = await fs.readFile(abs, 'utf8');
      sendJson(res, 200, { projectRoot: target.projectRoot, relativePath: relPath, content });
      return;
    }

    // PUT /api/file
    if (method === 'PUT' && pathname === '/api/file') {
      const body = await readJsonBody(req);
      const target = this.resolveProjectRoot(body.projectRoot);
      const relPath = typeof body.path === 'string' && body.path.trim() ? body.path : target.mainFile;
      if (typeof body.content !== 'string') {
        sendJson(res, 400, { error: 'content (string) is required' });
        return;
      }
      const abs = safeResolve(target.projectRoot, relPath);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, body.content, 'utf8');
      await touchProjectUpdated(target.projectRoot);

      const active = this.ctx.getActiveProject();
      if (active && arePathsEqual(active.projectRoot, target.projectRoot)) {
        this.ctx.emitUiEvent({
          type: 'file-updated',
          projectRoot: target.projectRoot,
          relativePath: relPath,
          content: body.content,
          message: `AI обновил ${relPath}`,
        });
      }

      sendJson(res, 200, {
        success: true,
        projectRoot: target.projectRoot,
        relativePath: relPath,
      });
      return;
    }

    // POST /api/import-file
    if (method === 'POST' && pathname === '/api/import-file') {
      const body = await readJsonBody(req);
      const target = this.resolveProjectRoot(body.projectRoot);
      if (typeof body.sourcePath !== 'string' || !body.sourcePath.trim()) {
        sendJson(res, 400, { error: 'sourcePath is required' });
        return;
      }
      const saved = await importFilesToProject(
        target.projectRoot,
        [
          {
            fileName:
              typeof body.fileName === 'string' && body.fileName.trim()
                ? body.fileName
                : path.basename(body.sourcePath),
            sourcePath: body.sourcePath,
          },
        ],
        typeof body.targetSubdir === 'string' ? body.targetSubdir : undefined
      );
      const activeImport = this.ctx.getActiveProject();
      if (activeImport && arePathsEqual(activeImport.projectRoot, target.projectRoot)) {
        this.ctx.emitUiEvent({
          type: 'files-changed',
          projectRoot: target.projectRoot,
          message: `AI добавил файл ${saved[0]}`,
        });
      }
      sendJson(res, 200, { savedPaths: saved });
      return;
    }

    // POST /api/insert-block (e.g. TikZ graph or LaTeX section with auto-preamble)
    if (method === 'POST' && pathname === '/api/insert-block') {
      const body = await readJsonBody(req);
      const target = this.resolveProjectRoot(body.projectRoot);
      const relPath = typeof body.path === 'string' && body.path.trim() ? body.path : target.mainFile;
      if (typeof body.snippet !== 'string') {
        sendJson(res, 400, { error: 'snippet (string) is required' });
        return;
      }
      const abs = safeResolve(target.projectRoot, relPath);
      const existing = await fs.readFile(abs, 'utf8');
      const totalLines = existing.split(/\r?\n/).length;
      const targetLine =
        typeof body.line === 'number' ? body.line : Math.max(1, totalLines - 1);
      const requiredPackages = Array.isArray(body.requiredPackages)
        ? body.requiredPackages.map(String)
        : [];

      const inserted = smartInsertBlockInTex({
        content: existing,
        targetLine,
        snippet: body.snippet,
        requiredPackages,
      });
      await fs.writeFile(abs, inserted.updatedContent, 'utf8');
      await touchProjectUpdated(target.projectRoot);

      const active = this.ctx.getActiveProject();
      if (active && arePathsEqual(active.projectRoot, target.projectRoot)) {
        this.ctx.emitUiEvent({
          type: 'file-updated',
          projectRoot: target.projectRoot,
          relativePath: relPath,
          content: inserted.updatedContent,
          insertedLine: inserted.insertedLine,
          insertedEndLine: inserted.insertedEndLine,
          message: `AI вставил блок в ${relPath}:${inserted.insertedLine}`,
        });
      }

      sendJson(res, 200, {
        success: true,
        relativePath: relPath,
        insertedLine: inserted.insertedLine,
        insertedEndLine: inserted.insertedEndLine,
        addedPackages: inserted.addedPackages,
      });
      return;
    }

    // POST /api/compile
    if (method === 'POST' && pathname === '/api/compile') {
      const body = await readJsonBody(req);
      const target = this.resolveProjectRoot(body.projectRoot);
      const mainFile =
        typeof body.mainFile === 'string' && body.mainFile.trim()
          ? body.mainFile
          : target.mainFile;
      const engine = (body.engine as TexEngine) || target.engine || 'pdflatex';
      const autoInstallPackages = Boolean(body.autoInstallPackages);

      const result: CompileResult = await compileLatexProject({
        projectRoot: target.projectRoot,
        mainFile,
        engine,
        autoInstallPackages,
      });

      const active = this.ctx.getActiveProject();
      if (active && arePathsEqual(active.projectRoot, target.projectRoot)) {
        this.ctx.emitUiEvent({
          type: 'compiled',
          projectRoot: target.projectRoot,
          compileResult: result,
          message: result.success
            ? `AI скомпилировал документ (${(result.durationMs / 1000).toFixed(1)}с)`
            : 'AI: ошибки при компиляции',
        });
      }

      // Omit raw binary pdfData from JSON response (return pdfPath & metadata instead)
      const { pdfData: _pdfBytes, ...summary } = result;
      sendJson(res, 200, {
        ...summary,
        pdfByteLength: result.pdfData?.byteLength ?? 0,
      });
      return;
    }

    // POST /api/synctex/forward
    if (method === 'POST' && pathname === '/api/synctex/forward') {
      const body = await readJsonBody(req);
      const target = this.resolveProjectRoot(body.projectRoot);
      const resSync = await runSyncTexForward({
        projectRoot: target.projectRoot,
        mainFile: typeof body.mainFile === 'string' ? body.mainFile : target.mainFile,
        sourceFile: typeof body.sourceFile === 'string' ? body.sourceFile : target.mainFile,
        line: Number(body.line || 1),
        column: Number(body.column || 0),
      });
      sendJson(res, 200, resSync);
      return;
    }

    // POST /api/synctex/inverse
    if (method === 'POST' && pathname === '/api/synctex/inverse') {
      const body = await readJsonBody(req);
      const target = this.resolveProjectRoot(body.projectRoot);
      const resSync = await runSyncTexInverse({
        projectRoot: target.projectRoot,
        mainFile: typeof body.mainFile === 'string' ? body.mainFile : target.mainFile,
        page: Number(body.page || 1),
        x: Number(body.x || 0),
        y: Number(body.y || 0),
      });
      sendJson(res, 200, resSync);
      return;
    }

    sendJson(res, 404, { error: `Unknown endpoint: ${method} ${pathname}` });
  }
}
