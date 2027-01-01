import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { launchdeckManifestSchema } from '../../shared/manifestSchema';
import type {
  LockableProjectField,
  McpServerConfig,
  McpServerStatus,
  PlayCommand,
  Project,
  SecondaryAction
} from '../../shared/types';
import type { AssetStore } from './assetStore';
import type { LaunchdeckDatabase } from './database';
import { detectProjectInFolder } from './detector';
import { resolveSafeProjectMediaPath } from './manifestSync';
import type { ProcessManager } from './processManager';

const MAX_BODY_BYTES = 15 * 1024 * 1024; // Allow base64 PNG uploads up to ~10MB binary
const ALLOWED_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.svg']);

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body too large');
    this.name = 'PayloadTooLargeError';
  }
}

function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']');
    if (close === -1) return false;
    const host = trimmed.slice(1, close);
    return host === '::1';
  }
  const colonIdx = trimmed.indexOf(':');
  const host = colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx);
  return host === '127.0.0.1' || host === 'localhost';
}

function isLoopbackOriginHeader(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function safeTokenCompare(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req: http.IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        if (!tooLarge) {
          tooLarge = true;
          chunks.length = 0;
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new PayloadTooLargeError());
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export interface McpServerDeps {
  db: LaunchdeckDatabase;
  assets: AssetStore;
  processManager: ProcessManager;
  captureScreenshot: (url: string) => Promise<Buffer>;
  captureFromLivePreview?: (url: string) => Promise<Buffer | null>;
  notifyProjectsChanged: () => void;
  maxBodyBytes?: number;
}

export function buildMcpClientSnippet(status: McpServerStatus): {
  mcpConfigJson: string;
  agentRulesMarkdown: string;
} {
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        launchdeck: {
          serverUrl: status.url,
          headers: {
            Authorization: `Bearer ${status.token}`
          }
        }
      }
    },
    null,
    2
  );

  const agentRulesMarkdown = [
    '## Launchdeck Sync Rules',
    '- Update existing projects with `launchdeck_upsert_project` using an exact `projectId` or `rootPath`; it does not create projects unless you explicitly pass `allowCreate: true`.',
    '- When a dev server or production URL is running and visually ready, call `launchdeck_set_media` with `captureFromUrl` (or a generated thumbnail) so Launchdeck shows real artwork.',
    '- After completing a milestone, call `launchdeck_log_session` with a concise summary of what changed.',
    '- Prompts are dispatched directly by the user; `launchdeck_get_pending_prompts` is deprecated and returns no prompts.'
  ].join('\n');

  return { mcpConfigJson, agentRulesMarkdown };
}

export class LaunchdeckMcpServer {
  private readonly deps: McpServerDeps;
  private httpServer: http.Server | null = null;
  private config: McpServerConfig;
  private boundPort: number;
  private lastError: string | null = null;

  constructor(deps: McpServerDeps) {
    this.deps = deps;
    this.config = deps.db.getSettings().mcpConfig;
    this.boundPort = this.config.port;
  }

  getStatus(): McpServerStatus {
    const port = this.httpServer ? this.boundPort : this.config.port;
    return {
      enabled: this.config.enabled,
      running: Boolean(this.httpServer?.listening),
      port,
      url: `http://127.0.0.1:${port}/mcp`,
      token: this.config.token,
      lastError: this.lastError
    };
  }

  private createScopedServer(): McpServer {
    const server = new McpServer({
      name: 'launchdeck',
      version: '0.1.0'
    });

    // 1. launchdeck_list_projects
    server.tool(
      'launchdeck_list_projects',
      'List all visible Launchdeck projects with running status and legacy queued prompt counts.',
      {},
      async () => {
        const projects = this.deps.db.listProjects(false);
        const runningMap = new Map(
          this.deps.processManager.getRunningStates().map((s) => [s.projectId, s])
        );
        const queued = this.deps.db.listPendingPrompts();
        const queuedCountMap = new Map<string, number>();
        for (const p of queued) {
          queuedCountMap.set(p.projectId, (queuedCountMap.get(p.projectId) ?? 0) + 1);
        }

        const compact = projects.map((p) => {
          const run = runningMap.get(p.id);
          return {
            id: p.id,
            name: p.name,
            rootPath: p.rootPath,
            status: p.status,
            url: run?.detectedUrls[0] ?? p.url,
            hasCoverImage: Boolean(p.coverImage),
            hasHeroImage: Boolean(p.heroImage),
            isRunning: Boolean(run),
            pendingPromptCount: queuedCountMap.get(p.id) ?? 0
          };
        });

        return {
          content: [{ type: 'text', text: JSON.stringify({ projects: compact }, null, 2) }]
        };
      }
    );

    // 2. launchdeck_upsert_project
    server.tool(
      'launchdeck_upsert_project',
      'Create or update a Launchdeck project by projectId or rootPath while respecting user-locked fields.',
      {
        projectId: z.string().optional(),
        rootPath: z.string().optional(),
        gitRemote: z.string().optional(),
        allowCreate: z.boolean().optional().default(false),
        name: z.string().min(1).max(120).optional(),
        description: z.string().max(4000).optional(),
        status: z.enum(['idea', 'prototype', 'wip', 'shipped', 'archived']).optional(),
        url: z.string().url().optional(),
        accentColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        aiTools: z.array(z.string().min(1)).optional(),
        techStack: z.array(z.string().min(1)).optional(),
        playCommands: z
          .array(
            z.object({
              id: z.string().optional(),
              label: z.string().min(1),
              command: z.string().min(1),
              cwd: z.string().optional(),
              autoOpenUrl: z.boolean().optional(),
              env: z.record(z.string()).optional()
            })
          )
          .optional(),
        secondaryActions: z
          .array(
            z.object({
              id: z.string().optional(),
              label: z.string().min(1),
              kind: z.enum(['command', 'executable', 'url']),
              target: z.string().min(1),
              cwd: z.string().optional(),
              args: z.array(z.string()).optional()
            })
          )
          .optional()
      },
      async (args) => {
        // Validate manifest-compatible subset via shared Zod schema
        const { projectId, rootPath, gitRemote, allowCreate, ...manifestFields } = args;
        launchdeckManifestSchema.parse(manifestFields);
        const match = this.deps.db.findMatchingProject({ projectId, rootPath, gitRemote, url: manifestFields.url });
        const existing: Project | null = match.status === 'matched' ? match.project : null;
        if (!existing && (match.status === 'ambiguous' || !allowCreate)) {
          const candidates = match.status === 'matched' ? [] : match.candidates;
          const reason = match.status === 'matched' ? 'not_found' : match.status;
          return { content: [{ type: 'text', text: JSON.stringify({ ok: false, reason, candidates,
            message: match.status === 'ambiguous' ? 'Multiple projects match; pass an exact projectId.' : 'No existing project matched. Pass an exact projectId or set allowCreate: true.' }, null, 2) }] };
        }

        const normalizedCommands: PlayCommand[] | undefined = manifestFields.playCommands?.map(
          (c) => ({
            id: c.id ?? crypto.randomUUID(),
            label: c.label,
            command: c.command,
            cwd: c.cwd,
            autoOpenUrl: c.autoOpenUrl,
            env: c.env
          })
        );
        const normalizedSecondary: SecondaryAction[] | undefined =
          manifestFields.secondaryActions?.map((a) => ({
            id: a.id ?? crypto.randomUUID(),
            label: a.label,
            kind: a.kind,
            target: a.target,
            cwd: a.cwd,
            args: a.args
          }));

        if (!existing) {
          if (!rootPath && !manifestFields.name && !manifestFields.url) {
            throw new Error('Provide projectId, rootPath, or name/url to create a project.');
          }
          const detected = rootPath && fs.existsSync(rootPath) ? detectProjectInFolder(rootPath) : null;
          const kind = detected?.kind ?? (rootPath ? 'code' : 'url');
          const created = this.deps.db.createProject({
            name: manifestFields.name ?? detected?.name ?? (rootPath ? path.basename(rootPath) : 'Untitled Project'),
            kind,
            status: manifestFields.status ?? 'wip',
            description: manifestFields.description ?? detected?.description ?? '',
            rootPath: rootPath ? path.resolve(rootPath) : null,
            executablePath: detected?.executablePath ?? null,
            url: manifestFields.url ?? null,
            gitRemote: gitRemote ?? null,
            playCommands: normalizedCommands ?? detected?.playCommands ?? [],
            secondaryActions: normalizedSecondary ?? detected?.secondaryActions ?? [],
            aiTools: manifestFields.aiTools ?? (detected?.aiTools.length ? detected.aiTools : ['Antigravity']),
            techStack: manifestFields.techStack ?? detected?.techStack ?? [],
            accentColor: manifestFields.accentColor ?? detected?.accentColor,
            discoveredFrom: 'mcp'
          });
          const synced = this.deps.db.updateProject(created.id, {
            lastAgentSyncAt: new Date().toISOString()
          });
          this.deps.db.recordAgentSyncEvent({
            projectId: synced.id,
            projectName: synced.name,
            source: 'mcp',
            action: 'upsert_create',
            changedFields: ['*'],
            skippedLockedFields: []
          });
          this.deps.notifyProjectsChanged();
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  { created: true, project: synced, appliedFields: ['*'], skippedLockedFields: [] },
                  null,
                  2
                )
              }
            ]
          };
        }

        const patch: Partial<Pick<Project, LockableProjectField | 'gitRemote'>> = {};
        if (manifestFields.name !== undefined) patch.name = manifestFields.name;
        if (manifestFields.description !== undefined) patch.description = manifestFields.description;
        if (manifestFields.status !== undefined) patch.status = manifestFields.status;
        if (manifestFields.url !== undefined) patch.url = manifestFields.url;
        if (manifestFields.accentColor !== undefined) patch.accentColor = manifestFields.accentColor;
        if (gitRemote !== undefined) patch.gitRemote = gitRemote;
        if (manifestFields.aiTools !== undefined) patch.aiTools = manifestFields.aiTools;
        if (manifestFields.techStack !== undefined) patch.techStack = manifestFields.techStack;
        if (normalizedCommands !== undefined) patch.playCommands = normalizedCommands;
        if (normalizedSecondary !== undefined) patch.secondaryActions = normalizedSecondary;

        const result = this.deps.db.mergeAgentProjectUpdate(existing.id, patch);
        this.deps.db.recordAgentSyncEvent({
          projectId: result.project.id,
          projectName: result.project.name,
          source: 'mcp',
          action: 'upsert_update',
          changedFields: [...result.appliedFields, ...(gitRemote !== undefined ? ['gitRemote'] : [])],
          skippedLockedFields: result.skippedLockedFields
        });
        this.deps.notifyProjectsChanged();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  created: false,
                  projectId: result.project.id,
                  appliedFields: result.appliedFields,
                  skippedLockedFields: result.skippedLockedFields
                },
                null,
                2
              )
            }
          ]
        };
      }
    );

    // 3. launchdeck_set_media
    server.tool(
      'launchdeck_set_media',
      'Set a project cover or hero artwork from a project filePath, remote imageUrl, base64Png, or live captureFromUrl.',
      {
        projectId: z.string().min(1).optional(),
        rootPath: z.string().optional(),
        target: z.enum(['cover', 'hero']),
        filePath: z.string().optional(),
        imageUrl: z.string().url().optional(),
        base64Png: z.string().optional(),
        captureFromUrl: z.string().url().optional()
      },
      async (args) => {
        if (!args.projectId && !args.rootPath) throw new Error('Provide projectId or rootPath.');
        const match = this.deps.db.findMatchingProject({ projectId: args.projectId, rootPath: args.rootPath });
        if (match.status !== 'matched') {
          return { content: [{ type: 'text', text: JSON.stringify({ ok: false, reason: match.status, candidates: match.candidates }) }] };
        }
        const project = match.project;

        const lockField: LockableProjectField = args.target === 'cover' ? 'coverImage' : 'heroImage';
        if (project.lockedFields.includes(lockField)) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ updated: false, skippedLockedField: lockField })
              }
            ]
          };
        }

        let savedName: string | null = null;
        if (args.captureFromUrl) {
          const previewPng = this.deps.captureFromLivePreview
            ? await this.deps.captureFromLivePreview(args.captureFromUrl)
            : null;
          const png = previewPng ?? (await this.deps.captureScreenshot(args.captureFromUrl));
          savedName = this.deps.assets.saveBuffer(png, '.png', 'shot');
        } else if (args.base64Png) {
          const clean = args.base64Png.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
          const buf = Buffer.from(clean, 'base64');
          if (buf.byteLength === 0 || buf.byteLength > 10 * 1024 * 1024) {
            throw new Error('base64Png must be between 1 byte and 10MB');
          }
          savedName = this.deps.assets.saveBuffer(buf, '.png', args.target);
        } else if (args.imageUrl) {
          savedName = await this.deps.assets.saveFromRemoteUrl(args.imageUrl, args.target);
        } else if (args.filePath) {
          if (!project.rootPath) {
            throw new Error('filePath requires a project with rootPath');
          }
          const resolvedRoot = path.resolve(project.rootPath);
          const candidate = path.isAbsolute(args.filePath)
            ? path.resolve(args.filePath)
            : resolveSafeProjectMediaPath(resolvedRoot, args.filePath);
          const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
          const insideRoot =
            Boolean(candidate) &&
            candidate!.toLowerCase().startsWith(rootPrefix.toLowerCase());
          if (!candidate || !insideRoot || !fs.existsSync(candidate)) {
            throw new Error('filePath must resolve to an existing file inside project.rootPath');
          }
          const ext = path.extname(candidate).toLowerCase();
          if (!ALLOWED_MEDIA_EXTS.has(ext)) {
            throw new Error(`Unsupported image extension "${ext || '(none)'}".`);
          }
          savedName = this.deps.assets.saveFromFile(candidate, args.target);
        } else {
          throw new Error('Provide one of filePath, imageUrl, base64Png, or captureFromUrl.');
        }

        if (!savedName) throw new Error('Failed to store project media');

        const oldCover = project.coverImage;
        const oldHero = project.heroImage;
        const patch: Partial<Pick<Project, LockableProjectField>> =
          args.target === 'cover'
            ? { coverImage: savedName, heroImage: project.heroImage ?? savedName }
            : { heroImage: savedName, coverImage: project.coverImage ?? savedName };

        const result = this.deps.db.mergeAgentProjectUpdate(project.id, patch);

        // Clean up replaced image file on disk so repeated captures never accumulate orphan PNGs
        const nextCover = result.project.coverImage;
        const nextHero = result.project.heroImage;
        if (oldCover && oldCover !== nextCover && oldCover !== nextHero) {
          this.deps.assets.deleteAsset(oldCover);
        }
        if (oldHero && oldHero !== oldCover && oldHero !== nextCover && oldHero !== nextHero) {
          this.deps.assets.deleteAsset(oldHero);
        }

        this.deps.db.recordAgentSyncEvent({
          projectId: result.project.id,
          projectName: result.project.name,
          source: 'mcp',
          action: `set_media:${args.target}`,
          changedFields: result.appliedFields,
          skippedLockedFields: result.skippedLockedFields
        });

        this.deps.notifyProjectsChanged();

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                updated: true,
                filename: savedName,
                appliedFields: result.appliedFields
              })
            }
          ]
        };
      }
    );

    // 4. launchdeck_log_session
    server.tool(
      'launchdeck_log_session',
      'Append a Markdown session note, spec, or prompt entry to a project in Launchdeck.',
      {
        projectId: z.string().min(1).optional(),
        rootPath: z.string().optional(),
        title: z.string().min(1).max(160),
        content: z.string().max(50_000),
        chatUrl: z.string().url().optional(),
        type: z.enum(['prompt', 'spec', 'chat_link', 'idea']).optional()
      },
      async (args) => {
        if (!args.projectId && !args.rootPath) throw new Error('Provide projectId or rootPath.');
        const match = this.deps.db.findMatchingProject({ projectId: args.projectId, rootPath: args.rootPath });
        if (match.status !== 'matched') {
          return { content: [{ type: 'text', text: JSON.stringify({ ok: false, reason: match.status, candidates: match.candidates }) }] };
        }
        const project = match.project;

        const entry = this.deps.db.createPrompt({
          projectId: project.id,
          type: args.type ?? 'spec',
          title: args.title,
          content: args.content,
          chatUrl: args.chatUrl ?? null,
          source: 'agent'
        });

        this.deps.db.updateProject(project.id, { lastAgentSyncAt: new Date().toISOString() });
        this.deps.db.recordAgentSyncEvent({
          projectId: project.id,
          projectName: project.name,
          source: 'mcp',
          action: 'log_session',
          changedFields: ['sessionNote'],
          skippedLockedFields: []
        });
        this.deps.notifyProjectsChanged();

        return {
          content: [{ type: 'text', text: JSON.stringify({ entry }, null, 2) }]
        };
      }
    );

    // 5. launchdeck_get_pending_prompts
    server.tool(
      'launchdeck_get_pending_prompts',
      'Deprecated. Prompt queueing was removed in Launchdeck v0.2.1.',
      {
        projectId: z.string().optional(),
        markAsSent: z.boolean().optional(),
        agentName: z.string().optional()
      },
      async (args) => {
        return { content: [{ type: 'text', text: JSON.stringify({ deprecated: true, prompts: [],
          message: 'Prompt queueing was removed in v0.2.1; prompts are now dispatched directly from Launchdeck.' }) }] };
      }
    );

    // 6. launchdeck_control_project
    server.tool(
      'launchdeck_control_project',
      'Start, stop, or inspect the running status of a Launchdeck project (including detected localhost URLs and port conflicts).',
      {
        projectId: z.string().min(1),
        action: z.enum(['start', 'stop', 'status'])
      },
      async (args) => {
        const project = this.deps.db.getProject(args.projectId);
        if (!project) throw new Error(`Project not found: ${args.projectId}`);

        if (args.action === 'start') {
          const state = await this.deps.processManager.launchProject(project);
          return {
            content: [{ type: 'text', text: JSON.stringify({ action: 'start', state }, null, 2) }]
          };
        }
        if (args.action === 'stop') {
          await this.deps.processManager.stopProject(project.id);
          return {
            content: [{ type: 'text', text: JSON.stringify({ action: 'stop', stopped: true }) }]
          };
        }

        const state =
          this.deps.processManager.getRunningStates().find((s) => s.projectId === project.id) ?? null;
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  action: 'status',
                  isRunning: Boolean(state),
                  detectedUrls: state?.detectedUrls ?? [],
                  portConflict: state?.portConflict ?? null,
                  processes: state?.processes ?? []
                },
                null,
                2
              )
            }
          ]
        };
      }
    );

    return server;
  }

  private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // Enforce loopback Host & Origin headers (defends against DNS rebinding / cross-origin calls)
    if (!isLoopbackHostHeader(req.headers.host) || !isLoopbackOriginHeader(req.headers.origin)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Forbidden: loopback Host and Origin required.' }));
      return;
    }

    // Enforce strict Bearer token auth on every endpoint
    const authHeader = req.headers.authorization ?? '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || !safeTokenCompare(match[1].trim(), this.config.token)) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Unauthorized: valid Bearer token required.' }));
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (parsedUrl.pathname === '/health' && req.method === 'GET') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, server: 'launchdeck-mcp' }));
      return;
    }

    if (parsedUrl.pathname !== '/mcp') {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Not found. Use POST /mcp.' }));
      return;
    }

    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed. Use POST /mcp.' }));
      return;
    }

    const maxBytes = this.deps.maxBodyBytes ?? MAX_BODY_BYTES;
    const declaredLength = Number(req.headers['content-length'] ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      res.statusCode = 413;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Payload too large.' }));
      req.resume();
      return;
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, maxBytes);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Payload too large.' }));
        return;
      }
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Invalid JSON request body.' }));
      return;
    }

    const server = this.createScopedServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'MCP internal server error'
          })
        );
      }
    } finally {
      await transport.close().catch(() => {});
      await server.close().catch(() => {});
    }
  }

  async start(overrideConfig?: McpServerConfig): Promise<McpServerStatus> {
    if (overrideConfig) {
      this.config = overrideConfig;
    } else {
      this.config = this.deps.db.getSettings().mcpConfig;
    }

    await this.stop();
    this.lastError = null;

    if (!this.config.enabled) {
      return this.getStatus();
    }

    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        void this.handleHttpRequest(req, res);
      });

      server.once('error', (err) => {
        this.lastError = err.message;
        this.httpServer = null;
        resolve(this.getStatus());
      });

      // Strictly bind to loopback 127.0.0.1 only
      server.listen(this.config.port, '127.0.0.1', () => {
        this.httpServer = server;
        const addr = server.address() as AddressInfo | null;
        this.boundPort = addr?.port ?? this.config.port;
        this.lastError = null;
        resolve(this.getStatus());
      });
    });
  }

  async reconfigure(partial: Partial<McpServerConfig>, regenerateToken = false): Promise<McpServerStatus> {
    const next = this.deps.db.updateMcpConfig(partial, regenerateToken);
    return this.start(next);
  }

  async stop(): Promise<void> {
    if (!this.httpServer) return;
    const srv = this.httpServer;
    this.httpServer = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }
}
