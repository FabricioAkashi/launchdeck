import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AgentConversation,
  AgentEffortLevel,
  AgentMessage,
  AgentToolEvent,
  AgyModelOption,
  AgyUsageBucket,
  AgyUsageSummary,
  AgyApprovalMode,
  AppSettings,
  LiveAgentState,
  LiveTokenUsage,
  Project
} from '../../shared/types';
import type { LaunchdeckDatabase } from './database';

interface LiveAgentDependencies {
  db: LaunchdeckDatabase;
  onState: (state: LiveAgentState) => void;
  onDelta: (
    projectId: string,
    delta: string,
    conversationId?: string | null,
    messageId?: string | null
  ) => void;
  onConversationUpdated?: (conversation: AgentConversation) => void;
  onMessageUpdated?: (message: AgentMessage) => void;
  onUsage?: (usage: AgyUsageSummary) => void;
}

interface ActiveSession {
  project: Project;
  threadId: string;
  approvalMode: AgyApprovalMode;
  child: ChildProcessWithoutNullStreams;
  state: LiveAgentState;
  settings: AppSettings['liveAgent'];
  pending: { resolve: (state: LiveAgentState) => void; reject: (error: Error) => void } | null;
  activeAssistantMessageId: string | null;
  activeToolEvents: AgentToolEvent[];
  pendingText: string;
  turnStreamPrefix: string;
  deltaBuffer: string;
  deltaTimer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout | null;
  lastCumulativeUsage: LiveTokenUsage | null;
  stopped: boolean;
}

const MODEL_CACHE_MS = 10 * 60_000;
const MAX_OUTPUT_CHARS = 24_000;
const PROCESS_TIMEOUT_MS = 5_000;
const AVAILABILITY_CACHE_MS = 30_000;

export function deriveConversationTitle(prompt: string): string {
  const firstLine =
    prompt
      .split(/\r?\n/)
      .map((l) => l.replace(/^#+\s*/, '').trim())
      .find((l) => l.length > 0) ?? 'New Chat';
  return firstLine.length > 56 ? `${firstLine.slice(0, 53)}...` : firstLine;
}

function parseStepToolEvent(step: Record<string, unknown>): AgentToolEvent | null {
  const stepType = typeof step.step_type === 'string' ? step.step_type : '';
  if (!stepType || stepType === 'agent_response') return null;

  const rawState = String(step.state ?? step.status ?? '').toLowerCase();
  const status: AgentToolEvent['status'] =
    rawState.includes('skip') || rawState.includes('deny') || rawState.includes('denied')
      ? 'skipped'
      : rawState.includes('err') || rawState.includes('fail')
        ? 'error'
        : rawState.includes('done') || rawState.includes('complete') || rawState.includes('success')
          ? 'done'
          : 'running';

  const filePath =
    typeof step.file_path === 'string'
      ? step.file_path
      : typeof step.path === 'string'
        ? step.path
        : null;
  const command = typeof step.command === 'string' ? step.command : null;
  const toolName =
    typeof step.tool_name === 'string'
      ? step.tool_name
      : typeof step.tool === 'string'
        ? step.tool
        : null;

  let label =
    typeof step.title === 'string' && step.title.trim()
      ? step.title.trim()
      : typeof step.summary === 'string' && step.summary.trim()
        ? step.summary.trim()
        : typeof step.label === 'string' && step.label.trim()
          ? step.label.trim()
          : '';

  if (!label) {
    if (filePath) {
      const verb = stepType.includes('edit') || stepType.includes('write') ? 'Edited' : 'Read';
      label = `${verb} ${filePath}`;
    } else if (command) {
      label = status === 'skipped' ? 'Command skipped' : `Ran ${command.slice(0, 48)}`;
    } else if (toolName) {
      label = toolName;
    } else {
      label = stepType.replace(/_/g, ' ');
    }
  }

  const detail =
    typeof step.detail === 'string'
      ? step.detail
      : command && !label.includes(command)
        ? command
        : filePath && !label.includes(filePath)
          ? filePath
          : undefined;

  const id =
    typeof step.step_id === 'string'
      ? step.step_id
      : typeof step.id === 'string'
        ? step.id
        : `${stepType}:${label}`;

  return {
    id,
    type: stepType,
    label,
    detail,
    status,
    timestamp: new Date().toISOString()
  };
}

export function parseAgyUsage(raw: string): AgyUsageBucket[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsedRoot = parsed as Record<string, unknown>;
  const command =
    parsedRoot.command && typeof parsedRoot.command === 'object'
      ? (parsedRoot.command as Record<string, unknown>)
      : null;
  const root =
    command?.data && typeof command.data === 'object'
      ? (command.data as Record<string, unknown>)
      : parsedRoot;
  const candidate = Array.isArray(parsed)
    ? parsed
    : Array.isArray(root.buckets)
      ? root.buckets
      : Array.isArray(root.groups)
        ? root.groups
        : Array.isArray(root.quotas)
          ? root.quotas
          : null;
  if (!candidate) return null;
  const buckets: AgyUsageBucket[] = [];
  for (const item of candidate) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const group = row.group ?? row.name ?? row.model_group ?? row.modelGroup;
    const nestedBuckets = Array.isArray(row.buckets) ? row.buckets : [];
    const entries = nestedBuckets.length
      ? nestedBuckets.map((bucket) => ({ bucket, group }))
      : [{ bucket: row, group }];
    for (const entry of entries) {
      if (!entry.bucket || typeof entry.bucket !== 'object') continue;
      const bucket = entry.bucket as Record<string, unknown>;
      const bucketName = bucket.name ?? bucket.group ?? bucket.id;
      const bucketGroup =
        entry.group === bucketName
          ? String(entry.group)
          : [entry.group, bucketName]
              .filter((part): part is string => typeof part === 'string' && Boolean(part.trim()))
              .join(' · ');
      const fraction = bucket.remaining_fraction ?? bucket.remainingFraction;
      const percent = bucket.remaining_percent ?? bucket.remainingPercent ?? bucket.remaining_percentage;
      const remaining =
        typeof percent === 'number'
          ? percent
          : typeof fraction === 'number'
            ? fraction * 100
            : null;
      if (!bucketGroup || typeof remaining !== 'number' || !Number.isFinite(remaining)) continue;
      const resetAt = bucket.reset_at ?? bucket.resetAt ?? bucket.resets_at ?? bucket.reset_time;
      buckets.push({
        group: bucketGroup,
        remainingPercent: Math.max(0, Math.min(100, remaining)),
        resetAt: typeof resetAt === 'string' ? resetAt : null
      });
    }
  }
  return buckets.length ? buckets : null;
}

export function parseAgyModels(raw: string): AgyModelOption[] {
  const models: AgyModelOption[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim().replace(/^[-*•]\s*/, '');
    if (!text || /^(available models|models|model)\b/i.test(text) || /^[-|+]+$/.test(text)) continue;
    const columns = text.split(/\t|\s{2,}|\s+\|\s+/);
    const id = columns[0].trim().replace(/^[`"']|[`"']$/g, '');
    if (!/^[\w][\w.-]{0,100}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    models.push({
      id,
      label: (columns.length > 1 ? columns.slice(1).join(' ') : text).replace(/\s+/g, ' ').trim()
    });
  }
  return models;
}

function resolvePath(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      process.platform === 'win32' ? 'where.exe' : 'which',
      [command],
      { windowsHide: true, timeout: 1500 },
      (error, stdout) => {
        resolve(
          error
            ? null
            : stdout
                .split(/\r?\n/)
                .map((entry) => entry.trim())
                .find(Boolean) ?? null
        );
      }
    );
  });
}

export function resolveAgyBinary(settings: AppSettings): string | null {
  const explicit = settings.liveAgent.cliPath.trim();
  if (explicit && fs.existsSync(explicit)) return path.resolve(explicit);

  const existingOverride = settings.toolOverrides.antigravity?.trim();
  if (
    existingOverride &&
    /(?:^|[\\/])agy(?:\.exe|\.cmd)?$/i.test(existingOverride) &&
    fs.existsSync(existingOverride)
  ) {
    return path.resolve(existingOverride);
  }

  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const localBinary = path.join(localAppData, 'agy', 'bin', 'agy.exe');
  if (fs.existsSync(localBinary)) return localBinary;
  return null;
}

function quoteCmdArg(value: string): string {
  if (/[\r\n"%]/.test(value)) {
    throw new Error('The agy .cmd path or argument contains unsupported shell characters.');
  }
  return `"${value}"`;
}

function spawnAgy(binary: string, args: string[], cwd?: string): ChildProcessWithoutNullStreams {
  const options = {
    cwd,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe']
  };
  if (process.platform === 'win32' && path.extname(binary).toLowerCase() === '.cmd') {
    const commandLine = `"${[quoteCmdArg(binary), ...args.map(quoteCmdArg)].join(' ')}"`;
    return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', commandLine], options) as ChildProcessWithoutNullStreams;
  }
  return spawn(binary, args, options) as ChildProcessWithoutNullStreams;
}

export class LiveAgentSessionService {
  private readonly deps: LiveAgentDependencies;
  private readonly sessions = new Map<string, ActiveSession>();
  private modelCache: { expiresAt: number; models: AgyModelOption[] } | null = null;
  private availabilityCache: { expiresAt: number; key: string; resolvedPath: string | null } | null = null;

  constructor(deps: LiveAgentDependencies) {
    this.deps = deps;
  }

  hasActiveSessions(): boolean {
    return this.sessions.size > 0;
  }

  // ---- Persistent Thread CRUD ----

  listConversations(projectId: string): AgentConversation[] {
    return this.deps.db.listAgentConversations(projectId);
  }

  async createConversation(input: {
    projectId: string;
    title?: string;
    model?: string;
    mode?: string;
  }): Promise<AgentConversation> {
    // "+ New Chat" gracefully ends any warm worker for this project so the next turn starts fresh
    await this.end(input.projectId);
    const created = this.deps.db.createAgentConversation({
      projectId: input.projectId,
      title: input.title,
      model: input.model,
      mode: input.mode,
      agyConversationId: null
    });
    this.deps.onConversationUpdated?.(created);
    return created;
  }

  updateConversation(conversationId: string, patch: { title?: string }): AgentConversation {
    const updated = this.deps.db.updateAgentConversation(conversationId, patch);
    this.deps.onConversationUpdated?.(updated);
    return updated;
  }

  async deleteConversation(conversationId: string): Promise<void> {
    const existing = this.deps.db.getAgentConversation(conversationId);
    if (!existing) return;
    const active = this.sessions.get(existing.projectId);
    if (active && active.threadId === conversationId) {
      await this.stop(existing.projectId);
    }
    this.deps.db.deleteAgentConversation(conversationId);
  }

  listMessages(conversationId: string): AgentMessage[] {
    return this.deps.db.listAgentMessages(conversationId);
  }

  // ---- Availability, Models & Usage ----

  async getAvailability(): Promise<{ available: boolean; resolvedPath: string | null }> {
    const settings = this.deps.db.getSettings();
    const key = `${settings.liveAgent.cliPath}\0${settings.toolOverrides.antigravity ?? ''}`;
    if (this.availabilityCache?.key === key && this.availabilityCache.expiresAt > Date.now()) {
      return {
        available: Boolean(this.availabilityCache.resolvedPath),
        resolvedPath: this.availabilityCache.resolvedPath
      };
    }
    let resolvedPath = resolveAgyBinary(settings);
    if (!resolvedPath) resolvedPath = await resolvePath(process.platform === 'win32' ? 'agy.exe' : 'agy');
    if (!resolvedPath && process.platform === 'win32') {
      const shim = await resolvePath('agy.cmd');
      if (shim) resolvedPath = shim;
    }
    this.availabilityCache = { key, resolvedPath, expiresAt: Date.now() + AVAILABILITY_CACHE_MS };
    return { available: Boolean(resolvedPath), resolvedPath };
  }

  getState(projectId: string): LiveAgentState | null {
    return this.sessions.get(projectId)?.state ?? null;
  }

  getActiveStates(): LiveAgentState[] {
    return [...this.sessions.values()]
      .map((session) => ({ ...session.state }))
      .filter((state) => state.sessionActive);
  }

  async getModels(): Promise<AgyModelOption[]> {
    if (this.modelCache && this.modelCache.expiresAt > Date.now()) return this.modelCache.models;
    const binary = (await this.getAvailability()).resolvedPath;
    if (!binary) return this.modelCache?.models ?? [];
    try {
      const raw = await this.runShortCommand(binary, ['models']);
      const models = parseAgyModels(raw);
      if (models.length) this.modelCache = { expiresAt: Date.now() + MODEL_CACHE_MS, models };
    } catch {
      // Keep the last successful list for offline / transient CLI failures.
    }
    return this.modelCache?.models ?? [];
  }

  async getUsage(): Promise<AgyUsageSummary> {
    const binary = (await this.getAvailability()).resolvedPath;
    if (!binary) return { fetchedAt: new Date().toISOString(), supported: false, buckets: [] };
    try {
      const raw = await this.runShortCommand(binary, ['usage', '--json']);
      const buckets = parseAgyUsage(raw);
      const summary: AgyUsageSummary = {
        fetchedAt: new Date().toISOString(),
        supported: Boolean(buckets),
        buckets: buckets ?? []
      };
      this.deps.onUsage?.(summary);
      return summary;
    } catch (error) {
      return {
        fetchedAt: new Date().toISOString(),
        supported: false,
        buckets: [],
        rawError: error instanceof Error ? error.message : String(error)
      };
    }
  }

  // ---- Thread-Bound Streaming Send ----

  async send(
    projectId: string,
    prompt: string,
    options: {
      conversationId?: string;
      model?: string;
      effort?: AgentEffortLevel;
      preferSingleAgentHint?: boolean;
    } = {}
  ): Promise<LiveAgentState> {
    const project = this.deps.db.getProject(projectId);
    if (!project?.rootPath) throw new Error('Live agent sessions require a local project folder.');
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) throw new Error('Enter a prompt before sending.');

    const existingSession = this.sessions.get(projectId);
    if (existingSession?.pending) {
      throw new Error('A live agent turn is already running for this project.');
    }

    const settings = this.deps.db.getSettings();
    const model = options.model ?? settings.liveAgent.defaultModel;
    const effort = options.effort ?? settings.liveAgent.defaultEffort;
    const approvalMode = settings.liveAgent.approvalMode;

    // Resolve or create the SQLite conversation thread
    let thread: AgentConversation | null = null;
    if (options.conversationId) {
      const found = this.deps.db.getAgentConversation(options.conversationId);
      if (!found || found.projectId !== projectId) {
        throw new Error('Selected chat thread was not found for this project.');
      }
      thread = found;
    } else if (existingSession) {
      thread = this.deps.db.getAgentConversation(existingSession.threadId);
    } else {
      const existingThreads = this.deps.db.listAgentConversations(projectId);
      thread = existingThreads[0] ?? null;
    }

    if (!thread) {
      thread = this.deps.db.createAgentConversation({
        projectId,
        title: deriveConversationTitle(trimmedPrompt),
        model,
        mode: approvalMode
      });
    } else if (thread.title === 'New Chat') {
      thread = this.deps.db.updateAgentConversation(thread.id, {
        title: deriveConversationTitle(trimmedPrompt),
        model,
        mode: approvalMode
      });
    } else if (thread.model !== model || thread.mode !== approvalMode) {
      thread = this.deps.db.updateAgentConversation(thread.id, {
        model,
        mode: approvalMode
      });
    }
    this.deps.onConversationUpdated?.(thread);

    // Crash safety: persist the user message in SQLite BEFORE spawning agy
    const userMessage = this.deps.db.createAgentMessage({
      conversationId: thread.id,
      role: 'user',
      content: trimmedPrompt,
      status: 'done'
    });
    this.deps.onMessageUpdated?.(userMessage);

    // Persist the streaming assistant message row before spawning / writing stdin
    const assistantMessage = this.deps.db.createAgentMessage({
      conversationId: thread.id,
      role: 'assistant',
      content: '',
      toolEvents: [],
      usage: null,
      status: 'streaming'
    });
    this.deps.onMessageUpdated?.(assistantMessage);

    const updatedThreadAfterUser = this.deps.db.getAgentConversation(thread.id);
    if (updatedThreadAfterUser) {
      this.deps.onConversationUpdated?.(updatedThreadAfterUser);
    }

    // Reuse warm worker if bound to the exact same thread, model, effort, and approvalMode.
    // Otherwise gracefully close (on thread switch) or recycle (on model/effort/mode change)
    // and spawn with `--conversation <agy_conversation_id>` when available.
    let session = this.sessions.get(projectId);
    try {
      if (session && session.threadId !== thread.id) {
        await this.end(projectId);
        session = await this.startSession(
          project,
          thread,
          settings,
          model,
          effort,
          thread.agyConversationId,
          null
        );
      } else if (
        session &&
        (session.state.model !== model ||
          session.state.effort !== effort ||
          session.approvalMode !== approvalMode)
      ) {
        const resumeId = thread.agyConversationId ?? session.state.conversationId;
        const lastCumulativeUsage = session.lastCumulativeUsage;
        await this.stop(projectId);
        session = await this.startSession(
          project,
          thread,
          settings,
          model,
          effort,
          resumeId,
          lastCumulativeUsage
        );
      } else if (!session) {
        session = await this.startSession(
          project,
          thread,
          settings,
          model,
          effort,
          thread.agyConversationId,
          null
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const errored = this.deps.db.updateAgentMessage(assistantMessage.id, {
        content: msg,
        status: 'error'
      });
      this.deps.onMessageUpdated?.(errored);
      throw err;
    }

    const content =
      options.preferSingleAgentHint ?? settings.liveAgent.preferSingleAgentHint
        ? `[Preference: Handle this directly in a single agent pass in this workspace without spawning subagents if possible.]\n\n${trimmedPrompt}`
        : trimmedPrompt;
    const serialized = JSON.stringify({ event: 'user', message: { content } });

    session.activeAssistantMessageId = assistantMessage.id;
    session.activeToolEvents = [];
    session.pendingText = '';
    session.turnStreamPrefix = session.state.streamBuffer;
    session.state = {
      ...session.state,
      threadId: thread.id,
      assistantMessageId: assistantMessage.id,
      status: 'streaming',
      lastError: null
    };
    this.publish(session);

    return new Promise<LiveAgentState>((resolve, reject) => {
      session!.pending = { resolve, reject };
      session!.child.stdin.write(`${serialized}\n`, (error) => {
        if (error) this.failSession(session!, error);
      });
    });
  }

  async stop(projectId: string): Promise<void> {
    const session = this.sessions.get(projectId);
    if (!session) return;
    this.sessions.delete(projectId);
    session.stopped = true;
    this.clearTimers(session);

    // Mark active streaming assistant message as aborted while preserving any partial text/tool steps
    if (session.activeAssistantMessageId) {
      const msgId = session.activeAssistantMessageId;
      session.activeAssistantMessageId = null;
      try {
        const aborted = this.deps.db.updateAgentMessage(msgId, {
          content: session.pendingText,
          toolEvents: session.activeToolEvents,
          status: 'aborted'
        });
        this.deps.onMessageUpdated?.(aborted);
        const conv = this.deps.db.getAgentConversation(session.threadId);
        if (conv) this.deps.onConversationUpdated?.(conv);
      } catch {
        // Ignore if conversation was deleted concurrently
      }
    }

    session.pending?.reject(new Error('Live agent session stopped.'));
    session.pending = null;
    session.state = {
      ...session.state,
      assistantMessageId: null,
      status: 'idle',
      sessionActive: false
    };
    this.publish(session);
    await this.terminate(session.child);
  }

  async end(projectId: string): Promise<void> {
    const session = this.sessions.get(projectId);
    if (!session) return;
    if (session.pending) {
      await this.stop(projectId);
      return;
    }
    this.sessions.delete(projectId);
    session.stopped = true;
    this.clearTimers(session);
    session.state = {
      ...session.state,
      assistantMessageId: null,
      status: 'idle',
      sessionActive: false
    };
    this.publish(session);
    if (session.child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(fallback);
        resolve();
      };
      const fallback = setTimeout(() => {
        void this.terminate(session.child).finally(finish);
      }, 3000);
      session.child.once('close', finish);
      session.child.stdin.end();
    });
  }

  async reset(projectId: string): Promise<void> {
    await this.stop(projectId);
    const project = this.deps.db.getProject(projectId);
    if (!project) return;
    const settings = this.deps.db.getSettings();
    this.deps.onState(
      this.initialState(
        projectId,
        null,
        settings.liveAgent.defaultModel,
        settings.liveAgent.defaultEffort,
        settings.liveAgent.maxTurns,
        null,
        false
      )
    );
  }

  async endAll(): Promise<void> {
    await Promise.allSettled([...this.sessions.keys()].map((id) => this.end(id)));
  }

  async stopAll(): Promise<void> {
    await Promise.allSettled([...this.sessions.keys()].map((id) => this.stop(id)));
  }

  private async startSession(
    project: Project,
    thread: AgentConversation,
    appSettings: AppSettings,
    model: string,
    effort: AgentEffortLevel,
    agyConversationId: string | null,
    lastCumulativeUsage: LiveTokenUsage | null = null
  ): Promise<ActiveSession> {
    const binary = (await this.getAvailability()).resolvedPath;
    if (!binary) {
      throw new Error(
        'Antigravity CLI (agy) is not installed. Install it from https://antigravity.google/cli or set its path in Settings.'
      );
    }
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json'];
    if (model) args.push('--model', model);
    args.push('--effort', effort, '--mode', appSettings.liveAgent.approvalMode);
    if (agyConversationId) args.push('--conversation', agyConversationId);

    const child = spawnAgy(binary, args, project.rootPath ?? undefined);
    const session: ActiveSession = {
      project,
      threadId: thread.id,
      approvalMode: appSettings.liveAgent.approvalMode,
      child,
      settings: appSettings.liveAgent,
      state: this.initialState(
        project.id,
        thread.id,
        model,
        effort,
        appSettings.liveAgent.maxTurns,
        agyConversationId
      ),
      pending: null,
      activeAssistantMessageId: null,
      activeToolEvents: [],
      pendingText: '',
      turnStreamPrefix: '',
      deltaBuffer: '',
      deltaTimer: null,
      idleTimer: null,
      lastCumulativeUsage,
      stopped: false
    };
    this.sessions.set(project.id, session);
    session.state = { ...session.state, status: 'starting' };
    this.publish(session);

    let stderr = '';
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    let stdoutBuffer = '';
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) this.handleLine(session, line);
    });
    child.once('error', (error) => this.failSession(session, error));
    child.once('close', (code) => {
      if (session.stopped || !this.sessions.has(project.id)) return;
      if (session.pending) {
        const detail =
          code === 3
            ? 'Quota exceeded. Check agy usage and try again later.'
            : stderr.trim() || `agy exited with code ${code ?? 'unknown'}.`;
        this.failSession(session, new Error(detail));
      } else {
        this.clearTimers(session);
        this.sessions.delete(project.id);
        session.state = {
          ...session.state,
          assistantMessageId: null,
          status: 'idle',
          sessionActive: false
        };
        this.publish(session);
      }
    });
    return session;
  }

  private persistAgyConversationId(session: ActiveSession, agyConvId: string): void {
    if (!agyConvId) return;
    const changed = session.state.conversationId !== agyConvId;
    session.state.conversationId = agyConvId;
    if (changed) {
      try {
        const updated = this.deps.db.updateAgentConversation(session.threadId, {
          agyConversationId: agyConvId
        });
        this.deps.onConversationUpdated?.(updated);
      } catch {
        // Ignore if deleted concurrently
      }
    }
  }

  private handleLine(session: ActiveSession, line: string): void {
    if (!line.trim()) return;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }

    if (event.event === 'init') {
      const init = event.init as Record<string, unknown> | undefined;
      const conversationId = (event.conversation_id ?? init?.conversation_id) as string | undefined;
      if (conversationId) this.persistAgyConversationId(session, conversationId);
      session.state.status = 'streaming';
      this.publish(session);
      return;
    }

    if (event.event === 'step_update') {
      const step = event.step_update as Record<string, unknown> | undefined;
      if (!step) return;
      if (typeof step.conversation_id === 'string') {
        this.persistAgyConversationId(session, step.conversation_id);
      }
      if (step.step_type === 'agent_response' && typeof step.text_delta === 'string' && step.text_delta) {
        session.pendingText += step.text_delta;
        session.state.streamBuffer = `${session.state.streamBuffer}${step.text_delta}`.slice(-MAX_OUTPUT_CHARS);
        this.queueDelta(session, step.text_delta);
        return;
      }

      const toolEvent = parseStepToolEvent(step);
      if (toolEvent) {
        const existingIdx = session.activeToolEvents.findIndex((e) => e.id === toolEvent.id);
        if (existingIdx >= 0) {
          session.activeToolEvents[existingIdx] = toolEvent;
        } else {
          session.activeToolEvents.push({
            ...toolEvent,
            id: toolEvent.id || crypto.randomUUID()
          });
        }
        if (session.activeAssistantMessageId) {
          try {
            // Clear any queued delta chunk since onMessageUpdated delivers full session.pendingText
            if (session.deltaTimer) {
              clearTimeout(session.deltaTimer);
              session.deltaTimer = null;
            }
            session.deltaBuffer = '';
            const updatedMsg = this.deps.db.updateAgentMessage(session.activeAssistantMessageId, {
              content: session.pendingText,
              toolEvents: [...session.activeToolEvents],
              status: 'streaming'
            });
            this.deps.onMessageUpdated?.(updatedMsg);
          } catch {
            // Ignore transient update failure
          }
        }
      }
      return;
    }

    if (event.event !== 'result') return;
    const result = event.result as Record<string, unknown> | undefined;
    if (!result) return;
    if (typeof result.conversation_id === 'string') {
      this.persistAgyConversationId(session, result.conversation_id);
    }
    if (result.status !== 'SUCCESS') {
      const message =
        typeof result.error === 'string'
          ? result.error
          : `Agent turn ended with ${String(result.status ?? 'an error')}.`;
      this.failSession(session, new Error(message));
      return;
    }

    const finalText =
      typeof result.response === 'string'
        ? result.response
        : typeof result.text === 'string'
          ? result.text
          : '';
    if (finalText && finalText !== session.pendingText) {
      session.pendingText = finalText;
      session.state.streamBuffer = `${session.turnStreamPrefix}${finalText}`.slice(-MAX_OUTPUT_CHARS);
    }

    const usage = result.usage as Record<string, unknown> | undefined;
    const cumulative = this.readUsage(usage);
    let turnUsage: LiveTokenUsage | null = null;
    if (cumulative) {
      const previous = session.lastCumulativeUsage ?? { inputTokens: 0, outputTokens: 0 };
      turnUsage = {
        inputTokens: Math.max(0, cumulative.inputTokens - previous.inputTokens),
        outputTokens: Math.max(0, cumulative.outputTokens - previous.outputTokens)
      };
      session.state.lastTurnUsage = turnUsage;
      session.state.sessionUsage = cumulative;
      session.lastCumulativeUsage = cumulative;
    }

    session.state.turnCount += 1;
    session.state.status = 'idle';
    session.state.lastError = null;

    // Deliver any buffered stream chunk before publishing the completed state & final message.
    this.flushDelta(session);

    const finalContent = session.pendingText.trim()
      ? session.pendingText
      : 'Agent turn completed.';
    const finalTools = session.activeToolEvents.map((ev) =>
      ev.status === 'running' ? { ...ev, status: 'done' as const } : ev
    );

    if (session.activeAssistantMessageId) {
      const msgId = session.activeAssistantMessageId;
      session.activeAssistantMessageId = null;
      try {
        const finalized = this.deps.db.updateAgentMessage(msgId, {
          content: finalContent,
          toolEvents: finalTools,
          usage: turnUsage,
          status: 'done'
        });
        this.deps.onMessageUpdated?.(finalized);
        const conv = this.deps.db.getAgentConversation(session.threadId);
        if (conv) this.deps.onConversationUpdated?.(conv);
      } catch {
        // Ignore if deleted concurrently
      }
    }

    session.state.assistantMessageId = null;
    session.activeToolEvents = [];
    session.pendingText = '';

    const pending = session.pending;
    session.pending = null;
    this.clearIdleTimer(session);
    this.publish(session);
    pending?.resolve(session.state);

    if (session.state.turnCount >= session.state.maxTurns) {
      void this.end(session.project.id);
    } else {
      this.scheduleIdleKill(session);
    }
  }

  private queueDelta(session: ActiveSession, delta: string): void {
    session.deltaBuffer += delta;
    if (session.deltaTimer) return;
    session.deltaTimer = setTimeout(() => {
      this.flushDelta(session);
    }, 50);
  }

  private flushDelta(session: ActiveSession): void {
    if (session.deltaTimer) clearTimeout(session.deltaTimer);
    session.deltaTimer = null;
    const pending = session.deltaBuffer;
    session.deltaBuffer = '';
    if (pending && this.sessions.has(session.project.id)) {
      this.deps.onDelta(
        session.project.id,
        pending,
        session.threadId,
        session.activeAssistantMessageId
      );
    }
  }

  private scheduleIdleKill(session: ActiveSession): void {
    this.clearIdleTimer(session);
    if (session.settings.idleMinutes <= 0) return;
    session.idleTimer = setTimeout(() => {
      void this.end(session.project.id);
    }, session.settings.idleMinutes * 60_000);
  }

  private clearIdleTimer(session: ActiveSession): void {
    if (session.idleTimer) clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }

  private clearTimers(session: ActiveSession): void {
    this.clearIdleTimer(session);
    if (session.deltaTimer) clearTimeout(session.deltaTimer);
    session.deltaTimer = null;
    session.deltaBuffer = '';
  }

  private async terminate(child: ChildProcessWithoutNullStreams): Promise<void> {
    if (child.exitCode !== null || child.killed) return;
    if (process.platform === 'win32' && child.pid) {
      await new Promise<void>((resolve) => {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        });
        killer.once('error', () => {
          child.kill();
          resolve();
        });
        killer.once('close', () => resolve());
      });
    } else {
      child.kill('SIGTERM');
    }
  }

  private failSession(session: ActiveSession, error: Error): void {
    this.clearTimers(session);
    const code = (error as NodeJS.ErrnoException)?.code;
    const message =
      code === 'ENOENT'
        ? 'Antigravity CLI (agy) was not found. Install it from https://antigravity.google/cli or set its path in Settings.'
        : error.message;

    if (session.activeAssistantMessageId) {
      const msgId = session.activeAssistantMessageId;
      session.activeAssistantMessageId = null;
      try {
        const content = session.pendingText.trim()
          ? `${session.pendingText}\n\n**Error:** ${message}`
          : message;
        const failedMsg = this.deps.db.updateAgentMessage(msgId, {
          content,
          toolEvents: session.activeToolEvents,
          status: 'error'
        });
        this.deps.onMessageUpdated?.(failedMsg);
        const conv = this.deps.db.getAgentConversation(session.threadId);
        if (conv) this.deps.onConversationUpdated?.(conv);
      } catch {
        // Ignore if deleted concurrently
      }
    }

    session.state = {
      ...session.state,
      assistantMessageId: null,
      status: 'error',
      lastError: message
    };
    this.publish(session);
    const pending = session.pending;
    session.pending = null;
    pending?.reject(code === 'ENOENT' ? new Error(message) : error);
  }

  private publish(session: ActiveSession): void {
    this.deps.onState({ ...session.state });
  }

  private initialState(
    projectId: string,
    threadId: string | null,
    model: string,
    effort: AgentEffortLevel,
    maxTurns: number,
    conversationId: string | null = null,
    sessionActive = true
  ): LiveAgentState {
    return {
      projectId,
      threadId,
      assistantMessageId: null,
      sessionActive,
      status: 'idle',
      conversationId,
      model,
      effort,
      turnCount: 0,
      maxTurns,
      streamBuffer: '',
      lastError: null
    };
  }

  private readUsage(raw?: Record<string, unknown>): LiveTokenUsage | null {
    if (!raw) return null;
    const inputTokens = Number(raw.input_tokens ?? raw.inputTokens ?? 0);
    const outputTokens = Number(raw.output_tokens ?? raw.outputTokens ?? 0);
    if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens)) return null;
    return { inputTokens, outputTokens };
  }

  private async runShortCommand(binary: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawnAgy(binary, args);
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        void this.terminate(child);
        reject(new Error('agy command timed out.'));
      }, PROCESS_TIMEOUT_MS);
      child.stdout.on('data', (chunk: Buffer | string) => {
        stdout = (stdout + chunk.toString()).slice(-100_000);
      });
      child.stderr.on('data', (chunk: Buffer | string) => {
        stderr = (stderr + chunk.toString()).slice(-4000);
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(stdout);
        else reject(new Error(stderr.trim() || `agy exited with code ${code ?? 'unknown'}.`));
      });
    });
  }
}
