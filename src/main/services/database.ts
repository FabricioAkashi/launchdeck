import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { z } from 'zod';
import {
  type AgentSyncEvent,
  type AppSettings,
  type BackupPayload,
  type Collection,
  type CreateProjectInput,
  type CreatePromptInput,
  type LaunchTarget,
  type LockableProjectField,
  type McpServerConfig,
  type PlayCommand,
  type Project,
  type PromptDispatchStatus,
  type PromptEntry,
  type PromptSource,
  type SecondaryAction,
  type UpdateProjectInput,
  type UpdatePromptInput,
  type WatchedFolder,
  pickDeterministicAccent
} from '../../shared/types';

const require = createRequire(import.meta.url);

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

function resolveWasmFile(): string {
  const resolved = require.resolve('sql.js/dist/sql-wasm.wasm');
  if (resolved.includes('app.asar')) {
    const unpacked = resolved.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
  }
  return resolved;
}

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    const wasmPath = resolveWasmFile();
    sqlJsPromise = initSqlJs({
      locateFile: () => wasmPath
    });
  }
  return sqlJsPromise;
}

function generateMcpToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function createDefaultSettings(): AppSettings {
  return {
    minimizeToTray: true,
    launchAtLogin: false,
    lowMemoryTrayMode: false,
    autoDiscoverAntigravity: true,
    defaultDispatchMode: 'clipboard_focus',
    mcpConfig: {
      enabled: true,
      port: 48215,
      token: generateMcpToken()
    },
    toolOverrides: {},
    customTools: []
  };
}

const backupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  projects: z.array(z.any()),
  promptEntries: z.array(z.any()),
  collections: z.array(z.any()),
  watchedFolders: z.array(z.any()),
  settings: z.object({
    minimizeToTray: z.boolean().optional(),
    launchAtLogin: z.boolean().optional(),
    lowMemoryTrayMode: z.boolean().optional(),
    autoDiscoverAntigravity: z.boolean().optional(),
    defaultDispatchMode: z
      .enum(['cli_terminal', 'cli_headless', 'clipboard_focus', 'mcp_queue'])
      .optional(),
    mcpConfig: z
      .object({
        enabled: z.boolean(),
        port: z.number().int().min(1024).max(65535),
        token: z.string().min(16)
      })
      .optional(),
    toolOverrides: z.record(z.string()).optional(),
    customTools: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          commandOrPath: z.string()
        })
      )
      .optional()
  })
});

function parseJsonArray<T>(raw: unknown, fallback: T[] = []): T[] {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export class LaunchdeckDatabase {
  private db: Database;
  private dbPath: string;
  private dirty = false;
  private saveTimer: NodeJS.Timeout | null = null;
  private writing = false;
  private writePromise: Promise<void> | null = null;
  private closed = false;
  private cachedSettings: AppSettings | null = null;

  private constructor(db: Database, dbPath: string) {
    this.db = db;
    this.dbPath = dbPath;
  }

  static async open(dbPath: string): Promise<LaunchdeckDatabase> {
    const SQL = await getSqlJs();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });

    let db: Database;
    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }

    const instance = new LaunchdeckDatabase(db, dbPath);
    instance.initSchema();
    instance.runMigrations();
    instance.ensureDefaultSettings();
    instance.flushSync();
    return instance;
  }

  private initSchema(): void {
    this.db.run(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'wip',
        description TEXT NOT NULL DEFAULT '',
        root_path TEXT,
        executable_path TEXT,
        url TEXT,
        launch_target TEXT NOT NULL DEFAULT 'local',
        play_commands TEXT NOT NULL DEFAULT '[]',
        secondary_actions TEXT NOT NULL DEFAULT '[]',
        ai_tools TEXT NOT NULL DEFAULT '[]',
        tech_stack TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        cover_image TEXT,
        hero_image TEXT,
        accent_color TEXT NOT NULL DEFAULT '#10B981',
        total_play_seconds INTEGER NOT NULL DEFAULT 0,
        launch_count INTEGER NOT NULL DEFAULT 0,
        last_played_at TEXT,
        discovered_from TEXT,
        locked_fields TEXT NOT NULL DEFAULT '[]',
        manifest_hash TEXT,
        last_agent_sync_at TEXT,
        last_viewed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_projects_root_path ON projects(root_path);

      CREATE TABLE IF NOT EXISTS prompt_entries (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'prompt',
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        chat_url TEXT,
        dispatch_status TEXT NOT NULL DEFAULT 'draft',
        target_agent TEXT,
        source TEXT NOT NULL DEFAULT 'user',
        source_file_path TEXT,
        dispatched_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_prompts_project_id ON prompt_entries(project_id);

      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#10B981'
      );

      CREATE TABLE IF NOT EXISTS collection_projects (
        collection_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        PRIMARY KEY (collection_id, project_id),
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS watched_folders (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS play_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_sync_events (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        project_name TEXT NOT NULL,
        source TEXT NOT NULL,
        action TEXT NOT NULL,
        changed_fields TEXT NOT NULL DEFAULT '[]',
        skipped_locked_fields TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_agent_sync_events_created_at
        ON agent_sync_events(created_at DESC);
    `);
  }

  /**
   * Idempotent column migrations checked via PRAGMA table_info before ALTER TABLE.
   */
  private runMigrations(): void {
    const ensureColumns = (table: string, columns: Array<{ name: string; ddl: string }>) => {
      const existingRows = this.queryAll<{ name: string }>(`PRAGMA table_info(${table})`);
      const existing = new Set(existingRows.map((r) => String(r.name)));
      for (const col of columns) {
        if (!existing.has(col.name)) {
          this.db.run(`ALTER TABLE ${table} ADD COLUMN ${col.ddl}`);
        }
      }
    };

    ensureColumns('projects', [
      { name: 'launch_target', ddl: "launch_target TEXT NOT NULL DEFAULT 'local'" },
      { name: 'locked_fields', ddl: "locked_fields TEXT NOT NULL DEFAULT '[]'" },
      { name: 'manifest_hash', ddl: 'manifest_hash TEXT' },
      { name: 'last_agent_sync_at', ddl: 'last_agent_sync_at TEXT' },
      { name: 'last_viewed_at', ddl: 'last_viewed_at TEXT' }
    ]);

    ensureColumns('prompt_entries', [
      { name: 'dispatch_status', ddl: "dispatch_status TEXT NOT NULL DEFAULT 'draft'" },
      { name: 'target_agent', ddl: 'target_agent TEXT' },
      { name: 'source', ddl: "source TEXT NOT NULL DEFAULT 'user'" },
      { name: 'source_file_path', ddl: 'source_file_path TEXT' },
      { name: 'dispatched_at', ddl: 'dispatched_at TEXT' }
    ]);
  }

  private ensureDefaultSettings(): void {
    const row = this.queryOne('SELECT value FROM app_settings WHERE key = ?', ['settings']);
    if (!row || typeof row.value !== 'string') {
      const defaults = createDefaultSettings();
      this.db.run('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        'settings',
        JSON.stringify(defaults)
      ]);
      return;
    }

    try {
      const parsed = JSON.parse(row.value) as Partial<AppSettings>;
      if (!parsed.mcpConfig || !parsed.mcpConfig.token) {
        const merged = this.mergeSettingsWithDefaults(parsed);
        this.db.run('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
          'settings',
          JSON.stringify(merged)
        ]);
      }
    } catch {
      const defaults = createDefaultSettings();
      this.db.run('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        'settings',
        JSON.stringify(defaults)
      ]);
    }
  }

  private mergeSettingsWithDefaults(parsed: Partial<AppSettings>): AppSettings {
    const defaults = createDefaultSettings();
    return {
      minimizeToTray: parsed.minimizeToTray ?? defaults.minimizeToTray,
      launchAtLogin: parsed.launchAtLogin ?? defaults.launchAtLogin,
      lowMemoryTrayMode: parsed.lowMemoryTrayMode ?? defaults.lowMemoryTrayMode,
      autoDiscoverAntigravity: parsed.autoDiscoverAntigravity ?? defaults.autoDiscoverAntigravity,
      defaultDispatchMode: parsed.defaultDispatchMode ?? defaults.defaultDispatchMode,
      mcpConfig: {
        enabled: parsed.mcpConfig?.enabled ?? defaults.mcpConfig.enabled,
        port: parsed.mcpConfig?.port ?? defaults.mcpConfig.port,
        token: parsed.mcpConfig?.token || defaults.mcpConfig.token
      },
      toolOverrides: parsed.toolOverrides ?? {},
      customTools: parsed.customTools ?? []
    };
  }

  /**
   * Serialized debounced atomic write queue.
   * Ensures concurrent stops or rapid updates never race on launchdeck.db.tmp.
   */
  private scheduleSave(): void {
    if (this.closed) return;
    this.dirty = true;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.drainWriteQueue();
    }, 180);
  }

  private drainWriteQueue(): Promise<void> {
    if (this.writePromise) return this.writePromise;
    if (!this.dirty || this.closed) return Promise.resolve();
    this.writing = true;
    this.writePromise = (async () => {
      try {
        while (this.dirty && !this.closed) {
          this.dirty = false;
          const data = Buffer.from(this.db.export());
          const tmpPath = `${this.dbPath}.tmp`;
          fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
          await fs.promises.writeFile(tmpPath, data);
          if (!this.closed) {
            await fs.promises.rename(tmpPath, this.dbPath);
          }
        }
      } finally {
        this.writing = false;
        this.writePromise = null;
      }
    })();
    return this.writePromise;
  }

  public async flushAsync(): Promise<void> {
    if (this.closed) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.writePromise) {
      await this.writePromise;
    }
    if (this.dirty && !this.closed) {
      await this.drainWriteQueue();
    }
  }

  public flushSync(): void {
    if (this.closed) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.dirty = false;
    const data = Buffer.from(this.db.export());
    const tmpPath = `${this.dbPath}.tmp`;
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, this.dbPath);
  }

  public close(): void {
    if (this.closed) return;
    this.flushSync();
    this.closed = true;
    this.db.close();
  }

  public isClosed(): boolean {
    return this.closed;
  }

  private queryAll<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    if (this.closed) return [];
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as (string | number | null | Uint8Array)[]);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  private queryOne<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private rowToProject(row: Record<string, unknown>): Project {
    return {
      id: String(row.id),
      name: String(row.name),
      kind: row.kind as Project['kind'],
      status: row.status as Project['status'],
      description: String(row.description ?? ''),
      rootPath: row.root_path ? String(row.root_path) : null,
      executablePath: row.executable_path ? String(row.executable_path) : null,
      url: row.url ? String(row.url) : null,
      launchTarget: (row.launch_target === 'url' || row.kind === 'url' ? 'url' : 'local') as LaunchTarget,
      playCommands: parseJsonArray<PlayCommand>(row.play_commands),
      secondaryActions: parseJsonArray<SecondaryAction>(row.secondary_actions),
      aiTools: parseJsonArray<string>(row.ai_tools),
      techStack: parseJsonArray<string>(row.tech_stack),
      favorite: Number(row.favorite) === 1,
      hidden: Number(row.hidden) === 1,
      coverImage: row.cover_image ? String(row.cover_image) : null,
      heroImage: row.hero_image ? String(row.hero_image) : null,
      accentColor: String(row.accent_color || '#10B981'),
      totalPlaySeconds: Number(row.total_play_seconds ?? 0),
      launchCount: Number(row.launch_count ?? 0),
      lastPlayedAt: row.last_played_at ? String(row.last_played_at) : null,
      discoveredFrom: row.discovered_from ? String(row.discovered_from) : null,
      lockedFields: parseJsonArray<LockableProjectField>(row.locked_fields),
      manifestHash: row.manifest_hash ? String(row.manifest_hash) : null,
      lastAgentSyncAt: row.last_agent_sync_at ? String(row.last_agent_sync_at) : null,
      lastViewedAt: row.last_viewed_at ? String(row.last_viewed_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  private rowToPrompt(row: Record<string, unknown>): PromptEntry {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      type: row.type as PromptEntry['type'],
      title: String(row.title),
      content: String(row.content ?? ''),
      chatUrl: row.chat_url ? String(row.chat_url) : null,
      dispatchStatus: (row.dispatch_status ? String(row.dispatch_status) : 'draft') as PromptDispatchStatus,
      targetAgent: row.target_agent ? String(row.target_agent) : null,
      source: (row.source ? String(row.source) : 'user') as PromptSource,
      sourceFilePath: row.source_file_path ? String(row.source_file_path) : null,
      dispatchedAt: row.dispatched_at ? String(row.dispatched_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  // ---- Projects ----

  listProjects(includeHidden = false): Project[] {
    const sql = includeHidden
      ? 'SELECT * FROM projects ORDER BY favorite DESC, COALESCE(last_played_at, created_at) DESC'
      : 'SELECT * FROM projects WHERE hidden = 0 ORDER BY favorite DESC, COALESCE(last_played_at, created_at) DESC';
    return this.queryAll(sql).map((r) => this.rowToProject(r));
  }

  getProject(id: string): Project | null {
    const row = this.queryOne('SELECT * FROM projects WHERE id = ?', [id]);
    return row ? this.rowToProject(row) : null;
  }

  findProjectByRootPath(rootPath: string): Project | null {
    const normalized = path.resolve(rootPath).toLowerCase();
    const all = this.listProjects(true);
    return all.find((p) => p.rootPath && path.resolve(p.rootPath).toLowerCase() === normalized) ?? null;
  }

  createProject(input: CreateProjectInput): Project {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const accent = input.accentColor ?? pickDeterministicAccent(input.name);
    const launchTarget: LaunchTarget =
      input.launchTarget ?? (input.kind === 'url' ? 'url' : 'local');
    this.db.run(
      `INSERT INTO projects (
        id, name, kind, status, description, root_path, executable_path, url, launch_target,
        play_commands, secondary_actions, ai_tools, tech_stack, favorite, hidden,
        cover_image, hero_image, accent_color, total_play_seconds, launch_count,
        last_played_at, discovered_from, locked_fields, manifest_hash, last_agent_sync_at,
        last_viewed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, NULL, NULL, NULL, ?, ?)`,
      [
        id,
        input.name.trim(),
        input.kind,
        input.status ?? 'wip',
        input.description ?? '',
        input.rootPath ?? null,
        input.executablePath ?? null,
        input.url ?? null,
        launchTarget,
        JSON.stringify(input.playCommands ?? []),
        JSON.stringify(input.secondaryActions ?? []),
        JSON.stringify(input.aiTools ?? []),
        JSON.stringify(input.techStack ?? []),
        input.favorite ? 1 : 0,
        input.hidden ? 1 : 0,
        input.coverImage ?? null,
        input.heroImage ?? null,
        accent,
        input.discoveredFrom ?? null,
        JSON.stringify(input.lockedFields ?? []),
        now,
        now
      ]
    );
    this.scheduleSave();
    return this.getProject(id)!;
  }

  updateProject(id: string, input: UpdateProjectInput): Project {
    const existing = this.getProject(id);
    if (!existing) {
      throw new Error(`Project not found: ${id}`);
    }
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE projects SET
        name = ?,
        kind = ?,
        status = ?,
        description = ?,
        root_path = ?,
        executable_path = ?,
        url = ?,
        launch_target = ?,
        play_commands = ?,
        secondary_actions = ?,
        ai_tools = ?,
        tech_stack = ?,
        favorite = ?,
        hidden = ?,
        cover_image = ?,
        hero_image = ?,
        accent_color = ?,
        discovered_from = ?,
        locked_fields = ?,
        manifest_hash = ?,
        last_agent_sync_at = ?,
        last_viewed_at = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        input.name !== undefined ? input.name.trim() : existing.name,
        input.kind ?? existing.kind,
        input.status ?? existing.status,
        input.description ?? existing.description,
        input.rootPath !== undefined ? input.rootPath : existing.rootPath,
        input.executablePath !== undefined ? input.executablePath : existing.executablePath,
        input.url !== undefined ? input.url : existing.url,
        input.launchTarget ?? existing.launchTarget,
        JSON.stringify(input.playCommands ?? existing.playCommands),
        JSON.stringify(input.secondaryActions ?? existing.secondaryActions),
        JSON.stringify(input.aiTools ?? existing.aiTools),
        JSON.stringify(input.techStack ?? existing.techStack),
        (input.favorite !== undefined ? input.favorite : existing.favorite) ? 1 : 0,
        (input.hidden !== undefined ? input.hidden : existing.hidden) ? 1 : 0,
        input.coverImage !== undefined ? input.coverImage : existing.coverImage,
        input.heroImage !== undefined ? input.heroImage : existing.heroImage,
        input.accentColor ?? existing.accentColor,
        input.discoveredFrom !== undefined ? input.discoveredFrom : existing.discoveredFrom,
        JSON.stringify(input.lockedFields ?? existing.lockedFields),
        input.manifestHash !== undefined ? input.manifestHash : existing.manifestHash,
        input.lastAgentSyncAt !== undefined ? input.lastAgentSyncAt : existing.lastAgentSyncAt,
        input.lastViewedAt !== undefined ? input.lastViewedAt : existing.lastViewedAt,
        now,
        id
      ]
    );
    this.scheduleSave();
    return this.getProject(id)!;
  }

  /**
   * Applies automated updates from .launchdeck.json or MCP tools while strictly
   * honoring user-locked fields in project.lockedFields.
   */
  mergeAgentProjectUpdate(
    projectId: string,
    patch: Partial<Pick<Project, LockableProjectField>>,
    options?: { manifestHash?: string | null }
  ): { project: Project; appliedFields: LockableProjectField[]; skippedLockedFields: LockableProjectField[] } {
    const existing = this.getProject(projectId);
    if (!existing) {
      throw new Error(`Project not found: ${projectId}`);
    }

    const lockedSet = new Set<LockableProjectField>(existing.lockedFields);
    const filteredUpdate: UpdateProjectInput = {};
    const appliedFields: LockableProjectField[] = [];
    const skippedLockedFields: LockableProjectField[] = [];

    const keys = Object.keys(patch) as LockableProjectField[];
    for (const key of keys) {
      const value = patch[key];
      if (value === undefined) continue;
      if (lockedSet.has(key)) {
        skippedLockedFields.push(key);
        continue;
      }
      (filteredUpdate as Record<string, unknown>)[key] = value;
      appliedFields.push(key);
    }

    const now = new Date().toISOString();
    filteredUpdate.lastAgentSyncAt = now;
    if (options?.manifestHash !== undefined) {
      filteredUpdate.manifestHash = options.manifestHash;
    }

    const updated = this.updateProject(projectId, filteredUpdate);
    return { project: updated, appliedFields, skippedLockedFields };
  }

  toggleProjectFieldLock(projectId: string, field: LockableProjectField, locked: boolean): Project {
    const existing = this.getProject(projectId);
    if (!existing) {
      throw new Error(`Project not found: ${projectId}`);
    }
    const set = new Set<LockableProjectField>(existing.lockedFields);
    if (locked) set.add(field);
    else set.delete(field);
    return this.updateProject(projectId, { lockedFields: Array.from(set) });
  }

  markProjectViewed(projectId: string): Project | null {
    if (this.closed) return null;
    const existing = this.getProject(projectId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.run('UPDATE projects SET last_viewed_at = ? WHERE id = ?', [now, projectId]);
    this.scheduleSave();
    return this.getProject(projectId);
  }

  // ---- Agent Sync Activity ----

  recordAgentSyncEvent(
    event: Omit<AgentSyncEvent, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ): AgentSyncEvent {
    const id = event.id ?? crypto.randomUUID();
    const createdAt = event.createdAt ?? new Date().toISOString();
    if (!this.closed) {
      this.db.run(
        `INSERT INTO agent_sync_events (
          id, project_id, project_name, source, action, changed_fields, skipped_locked_fields, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          event.projectId ?? null,
          event.projectName,
          event.source,
          event.action,
          JSON.stringify(event.changedFields ?? []),
          JSON.stringify(event.skippedLockedFields ?? []),
          createdAt
        ]
      );
      this.db.run(
        `DELETE FROM agent_sync_events WHERE id NOT IN (
          SELECT id FROM agent_sync_events ORDER BY created_at DESC, rowid DESC LIMIT 50
        )`
      );
      this.scheduleSave();
    }
    return {
      id,
      projectId: event.projectId ?? null,
      projectName: event.projectName,
      source: event.source,
      action: event.action,
      changedFields: [...(event.changedFields ?? [])],
      skippedLockedFields: [...(event.skippedLockedFields ?? [])],
      createdAt
    };
  }

  listAgentSyncEvents(limit = 50): AgentSyncEvent[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return this.queryAll(
      'SELECT * FROM agent_sync_events ORDER BY created_at DESC, rowid DESC LIMIT ?',
      [safeLimit]
    ).map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      projectName: String(r.project_name),
      source: String(r.source) as AgentSyncEvent['source'],
      action: String(r.action),
      changedFields: parseJsonArray<string>(r.changed_fields),
      skippedLockedFields: parseJsonArray<string>(r.skipped_locked_fields),
      createdAt: String(r.created_at)
    }));
  }

  deleteProject(id: string): void {
    this.db.run('DELETE FROM projects WHERE id = ?', [id]);
    this.scheduleSave();
  }

  recordLaunch(projectId: string): string {
    const sessionId = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.run(
      'UPDATE projects SET launch_count = launch_count + 1, last_played_at = ?, updated_at = ? WHERE id = ?',
      [now, now, projectId]
    );
    this.db.run(
      'INSERT INTO play_sessions (id, project_id, started_at, ended_at, duration_seconds) VALUES (?, ?, ?, NULL, 0)',
      [sessionId, projectId, now]
    );
    this.scheduleSave();
    return sessionId;
  }

  addPlaytimeDelta(projectId: string, sessionId: string, deltaSeconds: number, ended = false): void {
    if (deltaSeconds <= 0 && !ended) return;
    const now = new Date().toISOString();
    if (deltaSeconds > 0) {
      this.db.run(
        'UPDATE projects SET total_play_seconds = total_play_seconds + ?, updated_at = ? WHERE id = ?',
        [Math.floor(deltaSeconds), now, projectId]
      );
      this.db.run(
        'UPDATE play_sessions SET duration_seconds = duration_seconds + ? WHERE id = ?',
        [Math.floor(deltaSeconds), sessionId]
      );
    }
    if (ended) {
      this.db.run('UPDATE play_sessions SET ended_at = ? WHERE id = ?', [now, sessionId]);
    }
    this.scheduleSave();
  }

  // ---- Prompts & Notes ----

  listPrompts(projectId: string): PromptEntry[] {
    return this.queryAll(
      'SELECT * FROM prompt_entries WHERE project_id = ? ORDER BY updated_at DESC',
      [projectId]
    ).map((row) => this.rowToPrompt(row));
  }

  getPrompt(id: string): PromptEntry | null {
    const row = this.queryOne('SELECT * FROM prompt_entries WHERE id = ?', [id]);
    return row ? this.rowToPrompt(row) : null;
  }

  listPendingPrompts(projectId?: string): PromptEntry[] {
    if (projectId) {
      return this.queryAll(
        "SELECT * FROM prompt_entries WHERE project_id = ? AND dispatch_status = 'queued' ORDER BY created_at ASC",
        [projectId]
      ).map((row) => this.rowToPrompt(row));
    }
    return this.queryAll(
      "SELECT * FROM prompt_entries WHERE dispatch_status = 'queued' ORDER BY created_at ASC"
    ).map((row) => this.rowToPrompt(row));
  }

  markPromptStatus(
    promptId: string,
    status: PromptDispatchStatus,
    targetAgent?: string | null
  ): PromptEntry {
    const existing = this.getPrompt(promptId);
    if (!existing) throw new Error(`Prompt entry not found: ${promptId}`);
    const now = new Date().toISOString();
    const dispatchedAt =
      status === 'sent' || status === 'done' ? now : existing.dispatchedAt;
    const nextAgent = targetAgent !== undefined ? targetAgent : existing.targetAgent;

    this.db.run(
      'UPDATE prompt_entries SET dispatch_status = ?, target_agent = ?, dispatched_at = ?, updated_at = ? WHERE id = ?',
      [status, nextAgent, dispatchedAt, now, promptId]
    );
    this.scheduleSave();
    return this.getPrompt(promptId)!;
  }

  createPrompt(input: CreatePromptInput): PromptEntry {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const status: PromptDispatchStatus = input.dispatchStatus ?? 'draft';
    const source: PromptSource = input.source ?? 'user';
    this.db.run(
      `INSERT INTO prompt_entries (
        id, project_id, type, title, content, chat_url,
        dispatch_status, target_agent, source, source_file_path, dispatched_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        id,
        input.projectId,
        input.type,
        input.title.trim(),
        input.content,
        input.chatUrl ?? null,
        status,
        input.targetAgent ?? null,
        source,
        input.sourceFilePath ?? null,
        now,
        now
      ]
    );
    this.scheduleSave();
    return this.getPrompt(id)!;
  }

  updatePrompt(id: string, input: UpdatePromptInput): PromptEntry {
    const existing = this.getPrompt(id);
    if (!existing) throw new Error(`Prompt entry not found: ${id}`);
    const now = new Date().toISOString();
    const nextType = input.type ?? existing.type;
    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    const nextContent = input.content !== undefined ? input.content : existing.content;
    const nextChatUrl = input.chatUrl !== undefined ? input.chatUrl : existing.chatUrl;
    const nextStatus = input.dispatchStatus ?? existing.dispatchStatus;
    const nextTarget = input.targetAgent !== undefined ? input.targetAgent : existing.targetAgent;
    const nextDispatchedAt =
      input.dispatchedAt !== undefined ? input.dispatchedAt : existing.dispatchedAt;

    this.db.run(
      `UPDATE prompt_entries
       SET type = ?, title = ?, content = ?, chat_url = ?,
           dispatch_status = ?, target_agent = ?, dispatched_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextType,
        nextTitle,
        nextContent,
        nextChatUrl,
        nextStatus,
        nextTarget,
        nextDispatchedAt,
        now,
        id
      ]
    );
    this.scheduleSave();
    return this.getPrompt(id)!;
  }

  deletePrompt(id: string): void {
    this.db.run('DELETE FROM prompt_entries WHERE id = ?', [id]);
    this.scheduleSave();
  }

  // ---- Collections ----

  listCollections(): Collection[] {
    const cols = this.queryAll('SELECT * FROM collections ORDER BY name ASC');
    const links = this.queryAll('SELECT collection_id, project_id FROM collection_projects');
    const map = new Map<string, string[]>();
    for (const l of links) {
      const cid = String(l.collection_id);
      const pid = String(l.project_id);
      const list = map.get(cid) ?? [];
      list.push(pid);
      map.set(cid, list);
    }
    return cols.map((c) => ({
      id: String(c.id),
      name: String(c.name),
      color: String(c.color || '#10B981'),
      projectIds: map.get(String(c.id)) ?? []
    }));
  }

  createCollection(name: string, color: string): Collection {
    const id = crypto.randomUUID();
    this.db.run('INSERT INTO collections (id, name, color) VALUES (?, ?, ?)', [
      id,
      name.trim(),
      color || '#10B981'
    ]);
    this.scheduleSave();
    return { id, name: name.trim(), color: color || '#10B981', projectIds: [] };
  }

  deleteCollection(id: string): void {
    this.db.run('DELETE FROM collections WHERE id = ?', [id]);
    this.scheduleSave();
  }

  setProjectCollections(projectId: string, collectionIds: string[]): Collection[] {
    this.db.run('DELETE FROM collection_projects WHERE project_id = ?', [projectId]);
    for (const cid of collectionIds) {
      this.db.run(
        'INSERT OR IGNORE INTO collection_projects (collection_id, project_id) VALUES (?, ?)',
        [cid, projectId]
      );
    }
    this.scheduleSave();
    return this.listCollections();
  }

  // ---- Watched Folders ----

  listWatchedFolders(): WatchedFolder[] {
    return this.queryAll('SELECT * FROM watched_folders ORDER BY created_at ASC').map((r) => ({
      id: String(r.id),
      path: String(r.path),
      createdAt: String(r.created_at)
    }));
  }

  addWatchedFolder(folderPath: string): WatchedFolder {
    const normalized = path.resolve(folderPath);
    const existing = this.listWatchedFolders().find(
      (f) => path.resolve(f.path).toLowerCase() === normalized.toLowerCase()
    );
    if (existing) return existing;

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.run('INSERT INTO watched_folders (id, path, created_at) VALUES (?, ?, ?)', [
      id,
      normalized,
      now
    ]);
    this.scheduleSave();
    return { id, path: normalized, createdAt: now };
  }

  removeWatchedFolder(id: string): void {
    this.db.run('DELETE FROM watched_folders WHERE id = ?', [id]);
    this.scheduleSave();
  }

  // ---- Settings ----

  getSettings(): AppSettings {
    if (this.closed) {
      return this.cachedSettings ?? createDefaultSettings();
    }
    const row = this.queryOne('SELECT value FROM app_settings WHERE key = ?', ['settings']);
    if (!row || typeof row.value !== 'string') {
      const defaults = createDefaultSettings();
      this.cachedSettings = defaults;
      return defaults;
    }
    try {
      const parsed = JSON.parse(row.value) as Partial<AppSettings>;
      const merged = this.mergeSettingsWithDefaults(parsed);
      this.cachedSettings = merged;
      return merged;
    } catch {
      const defaults = createDefaultSettings();
      this.cachedSettings = defaults;
      return defaults;
    }
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = {
      ...current,
      ...partial,
      mcpConfig: partial.mcpConfig
        ? { ...current.mcpConfig, ...partial.mcpConfig }
        : current.mcpConfig,
      toolOverrides: partial.toolOverrides ?? current.toolOverrides,
      customTools: partial.customTools ?? current.customTools
    };
    this.cachedSettings = next;
    if (!this.closed) {
      this.db.run(
        'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ['settings', JSON.stringify(next)]
      );
      this.scheduleSave();
    }
    return next;
  }

  updateMcpConfig(partial: Partial<McpServerConfig>, regenerateToken = false): McpServerConfig {
    const current = this.getSettings().mcpConfig;
    const next: McpServerConfig = {
      enabled: partial.enabled ?? current.enabled,
      port: partial.port ?? current.port,
      token: regenerateToken ? generateMcpToken() : partial.token || current.token
    };
    this.updateSettings({ mcpConfig: next });
    return next;
  }

  // ---- Backup & Restore ----

  exportBackup(): BackupPayload {
    const allPrompts = this.queryAll('SELECT * FROM prompt_entries ORDER BY created_at ASC').map((row) =>
      this.rowToPrompt(row)
    );

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      projects: this.listProjects(true),
      promptEntries: allPrompts,
      collections: this.listCollections(),
      watchedFolders: this.listWatchedFolders(),
      settings: this.getSettings()
    };
  }

  importBackup(rawPayload: unknown): { projects: number; prompts: number; collections: number } {
    const parsed = backupSchema.parse(rawPayload);

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run('DELETE FROM collection_projects');
      this.db.run('DELETE FROM collections');
      this.db.run('DELETE FROM prompt_entries');
      this.db.run('DELETE FROM play_sessions');
      this.db.run('DELETE FROM watched_folders');
      this.db.run('DELETE FROM projects');

      for (const p of parsed.projects as Project[]) {
        this.db.run(
          `INSERT INTO projects (
            id, name, kind, status, description, root_path, executable_path, url, launch_target,
            play_commands, secondary_actions, ai_tools, tech_stack, favorite, hidden,
            cover_image, hero_image, accent_color, total_play_seconds, launch_count,
            last_played_at, discovered_from, locked_fields, manifest_hash, last_agent_sync_at,
            last_viewed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id,
            p.name,
            p.kind,
            p.status ?? 'wip',
            p.description ?? '',
            p.rootPath ?? null,
            p.executablePath ?? null,
            p.url ?? null,
            p.launchTarget ?? (p.kind === 'url' ? 'url' : 'local'),
            JSON.stringify(p.playCommands ?? []),
            JSON.stringify(p.secondaryActions ?? []),
            JSON.stringify(p.aiTools ?? []),
            JSON.stringify(p.techStack ?? []),
            p.favorite ? 1 : 0,
            p.hidden ? 1 : 0,
            p.coverImage ?? null,
            p.heroImage ?? null,
            p.accentColor ?? pickDeterministicAccent(p.name),
            p.totalPlaySeconds ?? 0,
            p.launchCount ?? 0,
            p.lastPlayedAt ?? null,
            p.discoveredFrom ?? null,
            JSON.stringify(p.lockedFields ?? []),
            p.manifestHash ?? null,
            p.lastAgentSyncAt ?? null,
            p.lastViewedAt ?? null,
            p.createdAt ?? new Date().toISOString(),
            p.updatedAt ?? new Date().toISOString()
          ]
        );
      }

      for (const entry of parsed.promptEntries as PromptEntry[]) {
        this.db.run(
          `INSERT INTO prompt_entries (
            id, project_id, type, title, content, chat_url,
            dispatch_status, target_agent, source, source_file_path, dispatched_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entry.id,
            entry.projectId,
            entry.type,
            entry.title,
            entry.content ?? '',
            entry.chatUrl ?? null,
            entry.dispatchStatus ?? 'draft',
            entry.targetAgent ?? null,
            entry.source ?? 'user',
            entry.sourceFilePath ?? null,
            entry.dispatchedAt ?? null,
            entry.createdAt ?? new Date().toISOString(),
            entry.updatedAt ?? new Date().toISOString()
          ]
        );
      }

      for (const col of parsed.collections as Collection[]) {
        this.db.run('INSERT INTO collections (id, name, color) VALUES (?, ?, ?)', [
          col.id,
          col.name,
          col.color ?? '#10B981'
        ]);
        for (const pid of col.projectIds ?? []) {
          this.db.run(
            'INSERT OR IGNORE INTO collection_projects (collection_id, project_id) VALUES (?, ?)',
            [col.id, pid]
          );
        }
      }

      for (const wf of parsed.watchedFolders as WatchedFolder[]) {
        this.db.run('INSERT OR IGNORE INTO watched_folders (id, path, created_at) VALUES (?, ?, ?)', [
          wf.id,
          wf.path,
          wf.createdAt ?? new Date().toISOString()
        ]);
      }

      const mergedSettings = this.mergeSettingsWithDefaults(parsed.settings as Partial<AppSettings>);
      this.db.run(
        'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ['settings', JSON.stringify(mergedSettings)]
      );

      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    this.flushSync();
    return {
      projects: parsed.projects.length,
      prompts: parsed.promptEntries.length,
      collections: parsed.collections.length
    };
  }
}
