import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { z } from 'zod';
import {
  type AgentConversation,
  type AgentMessage,
  type AgentMessageRole,
  type AgentMessageStatus,
  type AgentSyncEvent,
  type AgentToolEvent,
  type AppSettings,
  type AppSettingsUpdate,
  type BackupPayload,
  type Collection,
  type CreateProjectInput,
  type CreatePromptInput,
  type LaunchTarget,
  type LiveTokenUsage,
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
import { canonicalizeGitRemote, canonicalizePath, canonicalizeUrl } from '../utils/canonicalize';

export type ProjectMatchResult =
  | { status: 'matched'; project: Project }
  | { status: 'not_found'; candidates: Array<Pick<Project, 'id' | 'name' | 'rootPath'>> }
  | { status: 'ambiguous'; candidates: Array<Pick<Project, 'id' | 'name' | 'rootPath'>> };

export interface ProjectMatchInput {
  id?: string;
  projectId?: string;
  rootPath?: string | null;
  url?: string | null;
  gitRemote?: string | null;
}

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
    defaultDispatchMode: 'live',
    mcpConfig: {
      enabled: true,
      port: 48215,
      token: generateMcpToken()
    },
    toolOverrides: {},
    customTools: [],
    dismissedSuggestionPaths: [],
    liveAgent: {
      cliPath: '',
      defaultModel: '',
      defaultEffort: 'low',
      preferSingleAgentHint: true,
      approvalMode: 'accept-edits',
      idleMinutes: 8,
      maxTurns: 8,
      quotaWarnThreshold: 15
    },
    lastSeenReleaseVersion: null,
    cachedReleases: [],
    onboardingDismissed: false,
    onboardingSkippedSteps: [],
    onboardingCompletedPreview: false
  };
}

const backupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  projects: z.array(z.any()),
  promptEntries: z.array(z.any()),
  collections: z.array(z.any()),
  watchedFolders: z.array(z.any()),
  agentConversations: z.array(z.any()).optional(),
  agentMessages: z.array(z.any()).optional(),
  settings: z.object({
    minimizeToTray: z.boolean().optional(),
    launchAtLogin: z.boolean().optional(),
    lowMemoryTrayMode: z.boolean().optional(),
    autoDiscoverAntigravity: z.boolean().optional(),
    defaultDispatchMode: z.enum(['cli_terminal', 'cli_headless', 'live', 'clipboard_focus', 'live_stream', 'mcp_queue']).optional(),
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
      .optional(),
    dismissedSuggestionPaths: z.array(z.string()).optional(),
    liveAgent: z.object({
      cliPath: z.string().optional(),
      defaultModel: z.string().optional(),
      defaultEffort: z.enum(['low', 'medium', 'high']).optional(),
      preferSingleAgentHint: z.boolean().optional(),
      approvalMode: z.enum(['accept-edits', 'auto']).optional(),
      idleMinutes: z.number().int().min(1).max(120).optional(),
      maxTurns: z.number().int().min(1).max(100).optional(),
      quotaWarnThreshold: z.number().min(0).max(100).optional()
    }).optional(),
    lastSeenReleaseVersion: z.string().nullable().optional(),
    cachedReleases: z.array(z.object({
      version: z.string(), name: z.string(), body: z.string(), publishedAt: z.string(), htmlUrl: z.string()
    })).max(15).optional(),
    onboardingDismissed: z.boolean().optional(),
    onboardingSkippedSteps: z.array(z.string()).optional(),
    onboardingCompletedPreview: z.boolean().optional()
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
        local_preview_url TEXT,
        git_remote TEXT,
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

      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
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
      { name: 'last_viewed_at', ddl: 'last_viewed_at TEXT' },
      { name: 'local_preview_url', ddl: 'local_preview_url TEXT' },
      { name: 'git_remote', ddl: 'git_remote TEXT' },
      { name: 'normalized_root_path', ddl: 'normalized_root_path TEXT' },
      { name: 'normalized_url', ddl: 'normalized_url TEXT' },
      { name: 'normalized_git_remote', ddl: 'normalized_git_remote TEXT' }
    ]);

    ensureColumns('prompt_entries', [
      { name: 'dispatch_status', ddl: "dispatch_status TEXT NOT NULL DEFAULT 'draft'" },
      { name: 'target_agent', ddl: 'target_agent TEXT' },
      { name: 'source', ddl: "source TEXT NOT NULL DEFAULT 'user'" },
      { name: 'source_file_path', ddl: 'source_file_path TEXT' },
      { name: 'dispatched_at', ddl: 'dispatched_at TEXT' }
    ]);

    this.db.run('CREATE INDEX IF NOT EXISTS idx_projects_normalized_root_path ON projects(normalized_root_path)');
    this.db.run('CREATE INDEX IF NOT EXISTS idx_projects_normalized_url ON projects(normalized_url)');
    this.db.run('CREATE INDEX IF NOT EXISTS idx_projects_normalized_git_remote ON projects(normalized_git_remote)');
    this.populateNormalizedProjectKeys();
    this.runCanonicalDedupeMigration();
    this.runLiveAgentLogMigration();
    this.runAgentConversationsMigration();
    this.abortOrphanedStreamingMessages();
  }

  private runAgentConversationsMigration(): void {
    const migrationId = 'v0.4.0_agent_conversations';
    this.db.run(`
      CREATE TABLE IF NOT EXISTS agent_conversations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        agy_conversation_id TEXT,
        title TEXT NOT NULL,
        model TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT 'accept-edits',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_agent_conversations_project_updated
        ON agent_conversations(project_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS agent_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        tool_events_json TEXT NOT NULL DEFAULT '[]',
        usage_json TEXT,
        status TEXT NOT NULL DEFAULT 'done',
        created_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES agent_conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_agent_messages_conv_created
        ON agent_messages(conversation_id, created_at ASC);
    `);

    if (!this.queryOne('SELECT id FROM schema_migrations WHERE id = ?', [migrationId])) {
      this.db.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', [
        migrationId,
        new Date().toISOString()
      ]);
      this.scheduleSave();
    }
  }

  private abortOrphanedStreamingMessages(): void {
    const orphaned = this.queryOne<{ count: number }>(
      "SELECT COUNT(*) AS count FROM agent_messages WHERE status = 'streaming'"
    );
    if (orphaned && Number(orphaned.count) > 0) {
      this.db.run("UPDATE agent_messages SET status = 'aborted' WHERE status = 'streaming'");
      this.scheduleSave();
    }
  }

  private runLiveAgentLogMigration(): void {
    const migrationId = 'v0.3.1_live_agent_log_and_dispatch';
    if (this.queryOne('SELECT id FROM schema_migrations WHERE id = ?', [migrationId])) return;
    this.db.run('BEGIN');
    try {
      this.db.run("UPDATE prompt_entries SET dispatch_status = 'done' WHERE source = 'agent' AND dispatch_status = 'draft'");
      const row = this.queryOne<{ value: string }>("SELECT value FROM app_settings WHERE key = 'settings'");
      if (row?.value) {
        try {
          const parsed = JSON.parse(row.value) as Record<string, unknown>;
          if (parsed.defaultDispatchMode === 'clipboard_focus' || parsed.defaultDispatchMode === 'mcp_queue' || parsed.defaultDispatchMode === 'live_stream') {
            parsed.defaultDispatchMode = 'live';
            this.db.run("UPDATE app_settings SET value = ? WHERE key = 'settings'", [JSON.stringify(parsed)]);
          }
        } catch {
          // The normal settings loader replaces malformed settings with defaults.
        }
      }
      this.db.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', [migrationId, new Date().toISOString()]);
      this.db.run('COMMIT');
    } catch (error) {
      this.db.run('ROLLBACK');
      throw error;
    }
    this.scheduleSave();
  }

  private populateNormalizedProjectKeys(): void {
    for (const row of this.queryAll<{ id: string; root_path: string | null; url: string | null; git_remote: string | null }>(
      `SELECT id, root_path, url, git_remote FROM projects
       WHERE (root_path IS NOT NULL AND normalized_root_path IS NULL)
          OR (url IS NOT NULL AND normalized_url IS NULL)
          OR (git_remote IS NOT NULL AND normalized_git_remote IS NULL)`
    )) {
      const gitRemote = row.git_remote ?? this.readGitRemote(row.root_path);
      this.db.run(
        'UPDATE projects SET git_remote = ?, normalized_root_path = ?, normalized_url = ?, normalized_git_remote = ? WHERE id = ?',
        [gitRemote, canonicalizePath(row.root_path), canonicalizeUrl(row.url), canonicalizeGitRemote(gitRemote), row.id]
      );
    }
  }

  private readGitRemote(rootPath: string | null): string | null {
    if (!rootPath) return null;
    try {
      const marker = path.join(rootPath, '.git');
      let gitDir = marker;
      if (fs.statSync(marker).isFile()) {
        const line = fs.readFileSync(marker, 'utf8').match(/^gitdir:\s*(.+)$/im)?.[1]?.trim();
        if (!line) return null;
        gitDir = path.resolve(rootPath, line);
      }
      const config = fs.readFileSync(path.join(gitDir, 'config'), 'utf8');
      const remote = config.match(/\[remote "origin"\][\s\S]*?^\s*url\s*=\s*(.+)$/im)?.[1]?.trim();
      return remote || null;
    } catch {
      return null;
    }
  }

  private runCanonicalDedupeMigration(): void {
    const migrationId = 'v0.2.1_canonical_dedupe';
    if (this.queryOne('SELECT id FROM schema_migrations WHERE id = ?', [migrationId])) return;
    if (fs.existsSync(this.dbPath)) {
      const backupPath = `${this.dbPath}.bak-pre-v021-merge`;
      if (!fs.existsSync(backupPath)) fs.copyFileSync(this.dbPath, backupPath);
    }
    const orphanedArtwork: string[] = [];
    this.db.run('BEGIN');
    try {
      const groups = this.queryAll<{ normalized_root_path: string }>(
        `SELECT normalized_root_path FROM projects WHERE normalized_root_path IS NOT NULL
         GROUP BY normalized_root_path HAVING COUNT(*) > 1`
      );
      for (const group of groups) {
        const rows = this.queryAll<Record<string, unknown>>(
          `SELECT p.*, (SELECT COUNT(*) FROM play_sessions s WHERE s.project_id=p.id) AS session_count,
            (SELECT COUNT(*) FROM prompt_entries q WHERE q.project_id=p.id) AS prompt_count
           FROM projects p WHERE normalized_root_path = ?
           ORDER BY (CASE WHEN locked_fields = '[]' THEN 0 ELSE length(locked_fields) - length(replace(locked_fields, ',', '')) + 1 END) DESC,
             (session_count + prompt_count) DESC, created_at ASC, id ASC`,
          [group.normalized_root_path]
        );
        if (rows.length < 2) continue;
        const winnerId = String(rows[0].id);
        const winner = this.rowToProject(rows[0]);
        let mergedDescription = winner.description;
        let mergedUrl = winner.url;
        let mergedGitRemote = winner.gitRemote;
        let mergedExecutablePath = winner.executablePath;
        let mergedLaunchTarget = winner.launchTarget;
        let mergedStatus = winner.status;
        let mergedDiscoveredFrom = winner.discoveredFrom;
        let mergedManifestHash = winner.manifestHash;
        let mergedLastAgentSyncAt = winner.lastAgentSyncAt;
        let mergedLastViewedAt = winner.lastViewedAt;
        let mergedFavorite = winner.favorite;
        let mergedHidden = winner.hidden;
        let mergedCover = winner.coverImage;
        let mergedHero = winner.heroImage;
        let mergedCommands = [...winner.playCommands];
        let mergedActions = [...winner.secondaryActions];
        let mergedAiTools = [...winner.aiTools];
        let mergedTechStack = [...winner.techStack];
        let mergedLocks = [...winner.lockedFields];
        let mergedPlaySeconds = Number(rows[0].total_play_seconds ?? 0);
        let mergedLaunchCount = Number(rows[0].launch_count ?? 0);
        let lastPlayed = winner.lastPlayedAt;

        for (const loserRow of rows.slice(1)) {
          const loser = this.rowToProject(loserRow);
          if (!mergedDescription && loser.description) mergedDescription = loser.description;
          else if (mergedDescription && loser.description && mergedDescription !== loser.description) {
            this.db.run(
              `INSERT INTO prompt_entries (id, project_id, type, title, content, chat_url, dispatch_status,
                target_agent, source, source_file_path, dispatched_at, created_at, updated_at)
               VALUES (?, ?, 'spec', 'Merged Duplicate Backup', ?, NULL, 'draft', NULL, 'agent', NULL, NULL, ?, ?)`,
              [crypto.randomUUID(), winnerId, loser.description, new Date().toISOString(), new Date().toISOString()]
            );
          }
          if (!mergedUrl) mergedUrl = loser.url;
          if (!mergedGitRemote) mergedGitRemote = loser.gitRemote;
          if (!mergedExecutablePath) mergedExecutablePath = loser.executablePath;
          if (!mergedStatus && loser.status) mergedStatus = loser.status;
          if (!mergedDiscoveredFrom) mergedDiscoveredFrom = loser.discoveredFrom;
          if (!mergedManifestHash) mergedManifestHash = loser.manifestHash;
          if (!mergedLastAgentSyncAt || (loser.lastAgentSyncAt && loser.lastAgentSyncAt > mergedLastAgentSyncAt)) mergedLastAgentSyncAt = loser.lastAgentSyncAt;
          if (!mergedLastViewedAt || (loser.lastViewedAt && loser.lastViewedAt > mergedLastViewedAt)) mergedLastViewedAt = loser.lastViewedAt;
          mergedFavorite ||= loser.favorite;
          mergedHidden &&= loser.hidden;
          if (!mergedCover) mergedCover = loser.coverImage;
          if (!mergedHero) mergedHero = loser.heroImage;
          mergedCommands = this.unionBy(mergedCommands, loser.playCommands, (v) => `${v.command}\0${v.cwd ?? ''}`);
          mergedActions = this.unionBy(mergedActions, loser.secondaryActions, (v) => `${v.kind}\0${v.target}\0${v.cwd ?? ''}`);
          mergedAiTools = Array.from(new Set([...mergedAiTools, ...loser.aiTools]));
          mergedTechStack = Array.from(new Set([...mergedTechStack, ...loser.techStack]));
          mergedLocks = Array.from(new Set([...mergedLocks, ...loser.lockedFields]));
          mergedPlaySeconds += loser.totalPlaySeconds;
          mergedLaunchCount += loser.launchCount;
          if (loser.lastPlayedAt && (!lastPlayed || loser.lastPlayedAt > lastPlayed)) lastPlayed = loser.lastPlayedAt;

          this.db.run('UPDATE prompt_entries SET project_id = ? WHERE project_id = ?', [winnerId, loser.id]);
          this.db.run('UPDATE agent_sync_events SET project_id = ? WHERE project_id = ?', [winnerId, loser.id]);
          this.db.run('UPDATE play_sessions SET project_id = ? WHERE project_id = ?', [winnerId, loser.id]);
          this.db.run(
            `INSERT OR IGNORE INTO collection_projects (collection_id, project_id)
             SELECT collection_id, ? FROM collection_projects WHERE project_id = ?`,
            [winnerId, loser.id]
          );
          this.db.run('DELETE FROM collection_projects WHERE project_id = ?', [loser.id]);
          for (const asset of [loser.coverImage, loser.heroImage]) {
            if (asset && asset !== mergedCover && asset !== mergedHero) orphanedArtwork.push(asset);
          }
          this.db.run('DELETE FROM projects WHERE id = ?', [loser.id]);
        }
        this.db.run(
          `UPDATE projects SET description = ?, url = ?, normalized_url = ?, git_remote = ?, normalized_git_remote = ?,
           executable_path = ?, launch_target = ?, status = ?, discovered_from = ?, manifest_hash = ?,
           last_agent_sync_at = ?, last_viewed_at = ?, favorite = ?, hidden = ?,
           cover_image = ?, hero_image = ?, play_commands = ?, secondary_actions = ?, ai_tools = ?, tech_stack = ?,
           locked_fields = ?, total_play_seconds = ?, launch_count = ?, last_played_at = ? WHERE id = ?`,
          [mergedDescription, mergedUrl, canonicalizeUrl(mergedUrl), mergedGitRemote, canonicalizeGitRemote(mergedGitRemote),
            mergedExecutablePath, mergedLaunchTarget, mergedStatus, mergedDiscoveredFrom, mergedManifestHash,
            mergedLastAgentSyncAt, mergedLastViewedAt, mergedFavorite ? 1 : 0, mergedHidden ? 1 : 0,
            mergedCover, mergedHero, JSON.stringify(mergedCommands), JSON.stringify(mergedActions),
            JSON.stringify(mergedAiTools), JSON.stringify(mergedTechStack), JSON.stringify(mergedLocks),
            mergedPlaySeconds, mergedLaunchCount, lastPlayed, winnerId]
        );
      }
      this.db.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', [migrationId, new Date().toISOString()]);
      this.db.run('COMMIT');
    } catch (error) {
      this.db.run('ROLLBACK');
      throw error;
    }
    this.scheduleSave();
    if (orphanedArtwork.length) {
      this.flushSync();
      const referenced = new Set(this.queryAll<{ cover_image: string | null; hero_image: string | null }>(
        'SELECT cover_image, hero_image FROM projects'
      ).flatMap((r) => [r.cover_image, r.hero_image]).filter((v): v is string => Boolean(v)));
      const coversDir = path.resolve(path.dirname(this.dbPath), 'covers');
      for (const file of orphanedArtwork) {
        if (referenced.has(file)) continue;
        const assetPath = path.isAbsolute(file) ? path.resolve(file) : path.resolve(coversDir, path.basename(file));
        const relative = path.relative(coversDir, assetPath);
        if (relative.startsWith('..') || path.isAbsolute(relative)) continue;
        try { fs.unlinkSync(assetPath); } catch { /* missing or external asset */ }
      }
    }
  }

  private unionBy<T>(left: T[], right: T[], key: (value: T) => string): T[] {
    const map = new Map<string, T>();
    for (const value of [...left, ...right]) if (!map.has(key(value))) map.set(key(value), value);
    return [...map.values()];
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
    const legacyDispatchMode = (parsed as { defaultDispatchMode?: string }).defaultDispatchMode;
    return {
      minimizeToTray: parsed.minimizeToTray ?? defaults.minimizeToTray,
      launchAtLogin: parsed.launchAtLogin ?? defaults.launchAtLogin,
      lowMemoryTrayMode: parsed.lowMemoryTrayMode ?? defaults.lowMemoryTrayMode,
      autoDiscoverAntigravity: parsed.autoDiscoverAntigravity ?? defaults.autoDiscoverAntigravity,
      defaultDispatchMode: legacyDispatchMode === 'clipboard_focus' || legacyDispatchMode === 'mcp_queue' || legacyDispatchMode === 'live_stream'
        ? 'live'
        : (parsed.defaultDispatchMode ?? defaults.defaultDispatchMode),
      mcpConfig: {
        enabled: parsed.mcpConfig?.enabled ?? defaults.mcpConfig.enabled,
        port: parsed.mcpConfig?.port ?? defaults.mcpConfig.port,
        token: parsed.mcpConfig?.token || defaults.mcpConfig.token
      },
      toolOverrides: parsed.toolOverrides ?? {},
      customTools: parsed.customTools ?? [],
      dismissedSuggestionPaths: parsed.dismissedSuggestionPaths ?? [],
      liveAgent: { ...defaults.liveAgent, ...parsed.liveAgent },
      lastSeenReleaseVersion: parsed.lastSeenReleaseVersion ?? defaults.lastSeenReleaseVersion,
      cachedReleases: parsed.cachedReleases ?? defaults.cachedReleases,
      onboardingDismissed: parsed.onboardingDismissed ?? defaults.onboardingDismissed,
      onboardingSkippedSteps: Array.isArray(parsed.onboardingSkippedSteps)
        ? parsed.onboardingSkippedSteps
        : defaults.onboardingSkippedSteps,
      onboardingCompletedPreview:
        parsed.onboardingCompletedPreview ?? defaults.onboardingCompletedPreview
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
      localPreviewUrl: row.local_preview_url ? String(row.local_preview_url) : null,
      gitRemote: row.git_remote ? String(row.git_remote) : null,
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
      dispatchStatus: (row.dispatch_status === 'queued' ? 'draft' : (row.dispatch_status ? String(row.dispatch_status) : 'draft')) as PromptDispatchStatus,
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
    const normalized = canonicalizePath(rootPath);
    if (!normalized) return null;
    const row = this.queryOne('SELECT * FROM projects WHERE normalized_root_path = ? LIMIT 1', [normalized]);
    return row ? this.rowToProject(row) : null;
  }

  findMatchingProject(input: ProjectMatchInput): ProjectMatchResult {
    const byId = input.id ?? input.projectId;
    if (byId !== undefined && byId !== null) {
      const project = this.getProject(byId);
      if (project) return { status: 'matched', project };
      return { status: 'not_found', candidates: [] };
    }
    const root = canonicalizePath(input.rootPath);
    const rootPathWasProvided = input.rootPath !== undefined && input.rootPath !== null;
    if (root) {
      const rows = this.queryAll('SELECT * FROM projects WHERE normalized_root_path = ?', [root]);
      if (rows.length === 1) return { status: 'matched', project: this.rowToProject(rows[0]) };
      if (rows.length > 1) return { status: 'ambiguous', candidates: rows.map((r) => this.candidateFromRow(r)) };
    }
    for (const [column, value] of [
      ['normalized_git_remote', canonicalizeGitRemote(input.gitRemote)],
      ['normalized_url', canonicalizeUrl(input.url)]
    ] as const) {
      if (!value) continue;
      const rows = this.queryAll(
        `SELECT * FROM projects WHERE ${column} = ?${rootPathWasProvided ? ' AND normalized_root_path IS NULL' : ''}`,
        [value]
      );
      if (rows.length === 1) return { status: 'matched', project: this.rowToProject(rows[0]) };
      if (rows.length > 1) return { status: 'ambiguous', candidates: rows.map((r) => this.candidateFromRow(r)) };
    }
    const candidates = this.listProjects(true).slice(0, 8).map((p) => ({ id: p.id, name: p.name, rootPath: p.rootPath }));
    return { status: 'not_found', candidates };
  }

  private candidateFromRow(row: Record<string, unknown>): Pick<Project, 'id' | 'name' | 'rootPath'> {
    return { id: String(row.id), name: String(row.name), rootPath: row.root_path ? String(row.root_path) : null };
  }

  createProject(input: CreateProjectInput): Project {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const accent = input.accentColor ?? pickDeterministicAccent(input.name);
    const launchTarget: LaunchTarget =
      input.launchTarget ?? (input.kind === 'url' ? 'url' : 'local');
    const gitRemote = input.gitRemote ?? this.readGitRemote(input.rootPath ?? null);
    this.db.run(
      `INSERT INTO projects (
        id, name, kind, status, description, root_path, executable_path, url, local_preview_url, git_remote,
        normalized_root_path, normalized_url, normalized_git_remote, launch_target,
        play_commands, secondary_actions, ai_tools, tech_stack, favorite, hidden,
        cover_image, hero_image, accent_color, total_play_seconds, launch_count,
        last_played_at, discovered_from, locked_fields, manifest_hash, last_agent_sync_at,
        last_viewed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.name.trim(),
        input.kind,
        input.status ?? 'wip',
        input.description ?? '',
        input.rootPath ?? null,
        input.executablePath ?? null,
        input.url ?? null,
        input.localPreviewUrl ?? null,
        gitRemote,
        canonicalizePath(input.rootPath),
        canonicalizeUrl(input.url),
        canonicalizeGitRemote(gitRemote),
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
        0,
        0,
        null,
        input.discoveredFrom ?? null,
        JSON.stringify(input.lockedFields ?? []),
        null,
        null,
        null,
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
    const gitRemote = input.gitRemote !== undefined
      ? input.gitRemote
      : input.rootPath !== undefined
        ? this.readGitRemote(input.rootPath)
        : existing.gitRemote;
    this.db.run(
      `UPDATE projects SET
        name = ?,
        kind = ?,
        status = ?,
        description = ?,
        root_path = ?,
        executable_path = ?,
        url = ?,
        local_preview_url = ?,
        git_remote = ?,
        normalized_root_path = ?,
        normalized_url = ?,
        normalized_git_remote = ?,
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
        input.localPreviewUrl !== undefined ? input.localPreviewUrl : existing.localPreviewUrl,
        gitRemote,
        canonicalizePath(input.rootPath !== undefined ? input.rootPath : existing.rootPath),
        canonicalizeUrl(input.url !== undefined ? input.url : existing.url),
        canonicalizeGitRemote(gitRemote),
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
    patch: Partial<Pick<Project, LockableProjectField | 'gitRemote'>>,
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

    const keys = Object.keys(patch) as Array<LockableProjectField | 'gitRemote'>;
    for (const key of keys) {
      if (key === 'gitRemote') {
        filteredUpdate.gitRemote = patch.gitRemote;
        continue;
      }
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
    const source: PromptSource = input.source ?? 'user';
    const status: PromptDispatchStatus = source === 'agent' ? 'done' : (input.dispatchStatus ?? 'draft');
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

  updateSettings(partial: AppSettingsUpdate): AppSettings {
    const current = this.getSettings();
    const requestedDispatchMode = (partial as { defaultDispatchMode?: string }).defaultDispatchMode;
    const next: AppSettings = {
      ...current,
      ...partial,
      defaultDispatchMode: requestedDispatchMode === 'clipboard_focus' || requestedDispatchMode === 'mcp_queue' || requestedDispatchMode === 'live_stream'
        ? 'live'
        : (partial.defaultDispatchMode ?? current.defaultDispatchMode),
      mcpConfig: partial.mcpConfig
        ? { ...current.mcpConfig, ...partial.mcpConfig }
        : current.mcpConfig,
      toolOverrides: partial.toolOverrides ?? current.toolOverrides,
      customTools: partial.customTools ?? current.customTools,
      dismissedSuggestionPaths: partial.dismissedSuggestionPaths ?? current.dismissedSuggestionPaths,
      liveAgent: partial.liveAgent ? { ...current.liveAgent, ...partial.liveAgent } : current.liveAgent,
      onboardingDismissed: partial.onboardingDismissed ?? current.onboardingDismissed,
      onboardingSkippedSteps: partial.onboardingSkippedSteps ?? current.onboardingSkippedSteps,
      onboardingCompletedPreview: partial.onboardingCompletedPreview ?? current.onboardingCompletedPreview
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

  // ---- Agent Conversations & Messages (v0.4.0) ----

  private rowToAgentConversation(row: Record<string, unknown>): AgentConversation {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      agyConversationId: row.agy_conversation_id ? String(row.agy_conversation_id) : null,
      title: String(row.title || 'New Chat'),
      model: String(row.model ?? ''),
      mode: String(row.mode ?? 'accept-edits'),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      lastMessagePreview:
        row.last_message_preview !== undefined && row.last_message_preview !== null
          ? String(row.last_message_preview)
          : undefined,
      messageCount:
        row.message_count !== undefined && row.message_count !== null
          ? Number(row.message_count)
          : undefined
    };
  }

  private rowToAgentMessage(row: Record<string, unknown>): AgentMessage {
    let usage: LiveTokenUsage | null = null;
    if (typeof row.usage_json === 'string' && row.usage_json) {
      try {
        const parsed = JSON.parse(row.usage_json) as Partial<LiveTokenUsage>;
        if (typeof parsed.inputTokens === 'number' && typeof parsed.outputTokens === 'number') {
          usage = { inputTokens: parsed.inputTokens, outputTokens: parsed.outputTokens };
        }
      } catch {
        usage = null;
      }
    }
    return {
      id: String(row.id),
      conversationId: String(row.conversation_id),
      role: String(row.role) as AgentMessageRole,
      content: String(row.content ?? ''),
      toolEvents: parseJsonArray<AgentToolEvent>(row.tool_events_json),
      usage,
      status: String(row.status || 'done') as AgentMessageStatus,
      createdAt: String(row.created_at)
    };
  }

  listAgentConversations(projectId: string): AgentConversation[] {
    return this.queryAll(
      `SELECT
        c.*,
        (SELECT COUNT(*) FROM agent_messages m WHERE m.conversation_id = c.id) AS message_count,
        (SELECT m.content FROM agent_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_message_preview
      FROM agent_conversations c
      WHERE c.project_id = ?
      ORDER BY c.updated_at DESC, c.rowid DESC`,
      [projectId]
    ).map((r) => this.rowToAgentConversation(r));
  }

  getAgentConversation(id: string): AgentConversation | null {
    const row = this.queryOne(
      `SELECT
        c.*,
        (SELECT COUNT(*) FROM agent_messages m WHERE m.conversation_id = c.id) AS message_count,
        (SELECT m.content FROM agent_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_message_preview
      FROM agent_conversations c
      WHERE c.id = ?`,
      [id]
    );
    return row ? this.rowToAgentConversation(row) : null;
  }

  createAgentConversation(input: {
    projectId: string;
    title?: string;
    model?: string;
    mode?: string;
    agyConversationId?: string | null;
  }): AgentConversation {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = input.title?.trim() || 'New Chat';
    const settings = this.getSettings();
    const model = input.model ?? settings.liveAgent.defaultModel ?? '';
    const mode = input.mode ?? settings.liveAgent.approvalMode ?? 'accept-edits';

    this.db.run(
      `INSERT INTO agent_conversations (
        id, project_id, agy_conversation_id, title, model, mode, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.projectId, input.agyConversationId ?? null, title, model, mode, now, now]
    );
    this.scheduleSave();
    return this.getAgentConversation(id)!;
  }

  updateAgentConversation(
    id: string,
    patch: {
      title?: string;
      agyConversationId?: string | null;
      model?: string;
      mode?: string;
      updatedAt?: string;
    }
  ): AgentConversation {
    const existing = this.getAgentConversation(id);
    if (!existing) throw new Error(`Agent conversation not found: ${id}`);
    const nextTitle = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextAgyId =
      patch.agyConversationId !== undefined ? patch.agyConversationId : existing.agyConversationId;
    const nextModel = patch.model !== undefined ? patch.model : existing.model;
    const nextMode = patch.mode !== undefined ? patch.mode : existing.mode;
    const nextUpdatedAt = patch.updatedAt ?? new Date().toISOString();

    this.db.run(
      `UPDATE agent_conversations
       SET title = ?, agy_conversation_id = ?, model = ?, mode = ?, updated_at = ?
       WHERE id = ?`,
      [nextTitle, nextAgyId, nextModel, nextMode, nextUpdatedAt, id]
    );
    this.scheduleSave();
    return this.getAgentConversation(id)!;
  }

  deleteAgentConversation(id: string): void {
    this.db.run('DELETE FROM agent_conversations WHERE id = ?', [id]);
    this.scheduleSave();
  }

  listAgentMessages(conversationId: string): AgentMessage[] {
    return this.queryAll(
      'SELECT * FROM agent_messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC',
      [conversationId]
    ).map((r) => this.rowToAgentMessage(r));
  }

  getAgentMessage(id: string): AgentMessage | null {
    const row = this.queryOne('SELECT * FROM agent_messages WHERE id = ?', [id]);
    return row ? this.rowToAgentMessage(row) : null;
  }

  createAgentMessage(input: {
    conversationId: string;
    role: AgentMessageRole;
    content: string;
    toolEvents?: AgentToolEvent[];
    usage?: LiveTokenUsage | null;
    status?: AgentMessageStatus;
  }): AgentMessage {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO agent_messages (
        id, conversation_id, role, content, tool_events_json, usage_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.conversationId,
        input.role,
        input.content,
        JSON.stringify(input.toolEvents ?? []),
        input.usage ? JSON.stringify(input.usage) : null,
        input.status ?? 'done',
        now
      ]
    );
    this.db.run('UPDATE agent_conversations SET updated_at = ? WHERE id = ?', [
      now,
      input.conversationId
    ]);
    this.scheduleSave();
    return this.getAgentMessage(id)!;
  }

  updateAgentMessage(
    id: string,
    patch: {
      content?: string;
      toolEvents?: AgentToolEvent[];
      usage?: LiveTokenUsage | null;
      status?: AgentMessageStatus;
    }
  ): AgentMessage {
    const existing = this.getAgentMessage(id);
    if (!existing) throw new Error(`Agent message not found: ${id}`);
    const nextContent = patch.content !== undefined ? patch.content : existing.content;
    const nextTools = patch.toolEvents !== undefined ? patch.toolEvents : existing.toolEvents;
    const nextUsage = patch.usage !== undefined ? patch.usage : existing.usage;
    const nextStatus = patch.status !== undefined ? patch.status : existing.status;

    this.db.run(
      `UPDATE agent_messages
       SET content = ?, tool_events_json = ?, usage_json = ?, status = ?
       WHERE id = ?`,
      [
        nextContent,
        JSON.stringify(nextTools),
        nextUsage ? JSON.stringify(nextUsage) : null,
        nextStatus,
        id
      ]
    );
    this.db.run('UPDATE agent_conversations SET updated_at = ? WHERE id = ?', [
      new Date().toISOString(),
      existing.conversationId
    ]);
    this.scheduleSave();
    return this.getAgentMessage(id)!;
  }

  // ---- Backup & Restore ----

  exportBackup(): BackupPayload {
    const allPrompts = this.queryAll('SELECT * FROM prompt_entries ORDER BY created_at ASC').map((row) =>
      this.rowToPrompt(row)
    );
    const allConversations = this.queryAll(
      'SELECT * FROM agent_conversations ORDER BY created_at ASC'
    ).map((row) => this.rowToAgentConversation(row));
    const allMessages = this.queryAll(
      'SELECT * FROM agent_messages ORDER BY created_at ASC, rowid ASC'
    ).map((row) => this.rowToAgentMessage(row));

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      projects: this.listProjects(true),
      promptEntries: allPrompts,
      collections: this.listCollections(),
      watchedFolders: this.listWatchedFolders(),
      settings: this.getSettings(),
      agentConversations: allConversations,
      agentMessages: allMessages
    };
  }

  importBackup(rawPayload: unknown): { projects: number; prompts: number; collections: number } {
    const parsed = backupSchema.parse(rawPayload);

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run('DELETE FROM agent_messages');
      this.db.run('DELETE FROM agent_conversations');
      this.db.run('DELETE FROM collection_projects');
      this.db.run('DELETE FROM collections');
      this.db.run('DELETE FROM prompt_entries');
      this.db.run('DELETE FROM play_sessions');
      this.db.run('DELETE FROM watched_folders');
      this.db.run('DELETE FROM projects');

      for (const p of parsed.projects as Project[]) {
        this.db.run(
          `INSERT INTO projects (
            id, name, kind, status, description, root_path, executable_path, url, local_preview_url, git_remote,
            normalized_root_path, normalized_url, normalized_git_remote, launch_target,
            play_commands, secondary_actions, ai_tools, tech_stack, favorite, hidden,
            cover_image, hero_image, accent_color, total_play_seconds, launch_count,
            last_played_at, discovered_from, locked_fields, manifest_hash, last_agent_sync_at,
            last_viewed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id,
            p.name,
            p.kind,
            p.status ?? 'wip',
            p.description ?? '',
            p.rootPath ?? null,
            p.executablePath ?? null,
            p.url ?? null,
            p.localPreviewUrl ?? null,
            p.gitRemote ?? null,
            canonicalizePath(p.rootPath),
            canonicalizeUrl(p.url),
            canonicalizeGitRemote(p.gitRemote),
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
            entry.source === 'agent' ? 'done' : (entry.dispatchStatus ?? 'draft'),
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

      for (const conv of (parsed.agentConversations ?? []) as AgentConversation[]) {
        this.db.run(
          `INSERT OR IGNORE INTO agent_conversations (
            id, project_id, agy_conversation_id, title, model, mode, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            conv.id,
            conv.projectId,
            conv.agyConversationId ?? null,
            conv.title || 'New Chat',
            conv.model ?? '',
            conv.mode ?? 'accept-edits',
            conv.createdAt ?? new Date().toISOString(),
            conv.updatedAt ?? new Date().toISOString()
          ]
        );
      }

      for (const msg of (parsed.agentMessages ?? []) as AgentMessage[]) {
        this.db.run(
          `INSERT OR IGNORE INTO agent_messages (
            id, conversation_id, role, content, tool_events_json, usage_json, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            msg.id,
            msg.conversationId,
            msg.role,
            msg.content ?? '',
            JSON.stringify(msg.toolEvents ?? []),
            msg.usage ? JSON.stringify(msg.usage) : null,
            msg.status === 'streaming' ? 'aborted' : (msg.status ?? 'done'),
            msg.createdAt ?? new Date().toISOString()
          ]
        );
      }

      this.populateNormalizedProjectKeys();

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
