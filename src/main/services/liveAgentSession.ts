import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AgyModelOption,
  AgyUsageBucket,
  AgyUsageSummary,
  AgentEffortLevel,
  AppSettings,
  LiveAgentState,
  LiveTokenUsage,
  Project
} from '../../shared/types';
import type { LaunchdeckDatabase } from './database';

interface LiveAgentDependencies {
  db: LaunchdeckDatabase;
  onState: (state: LiveAgentState) => void;
  onDelta: (projectId: string, delta: string) => void;
  onUsage?: (usage: AgyUsageSummary) => void;
}

interface ActiveSession {
  project: Project;
  child: ChildProcessWithoutNullStreams;
  state: LiveAgentState;
  settings: AppSettings['liveAgent'];
  pending: { resolve: (state: LiveAgentState) => void; reject: (error: Error) => void } | null;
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

export function parseAgyUsage(raw: string): AgyUsageBucket[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsedRoot = parsed as Record<string, unknown>;
  const command = parsedRoot.command && typeof parsedRoot.command === 'object' ? parsedRoot.command as Record<string, unknown> : null;
  const root = command?.data && typeof command.data === 'object' ? command.data as Record<string, unknown> : parsedRoot;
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
      const bucketGroup = entry.group === bucketName
        ? String(entry.group)
        : [entry.group, bucketName].filter((part): part is string => typeof part === 'string' && Boolean(part.trim())).join(' · ');
      const fraction = bucket.remaining_fraction ?? bucket.remainingFraction;
      const percent = bucket.remaining_percent ?? bucket.remainingPercent ?? bucket.remaining_percentage;
      const remaining = typeof percent === 'number' ? percent : typeof fraction === 'number' ? fraction * 100 : null;
      if (!bucketGroup || typeof remaining !== 'number' || !Number.isFinite(remaining)) continue;
      const resetAt = bucket.reset_at ?? bucket.resetAt ?? bucket.resets_at ?? bucket.reset_time;
      buckets.push({ group: bucketGroup, remainingPercent: Math.max(0, Math.min(100, remaining)), resetAt: typeof resetAt === 'string' ? resetAt : null });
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
    models.push({ id, label: (columns.length > 1 ? columns.slice(1).join(' ') : text).replace(/\s+/g, ' ').trim() });
  }
  return models;
}

function resolvePath(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(process.platform === 'win32' ? 'where.exe' : 'which', [command], { windowsHide: true, timeout: 1500 }, (error, stdout) => {
      resolve(error ? null : stdout.split(/\r?\n/).map((entry) => entry.trim()).find(Boolean) ?? null);
    });
  });
}

export function resolveAgyBinary(settings: AppSettings): string | null {
  const explicit = settings.liveAgent.cliPath.trim();
  if (explicit && fs.existsSync(explicit)) return path.resolve(explicit);

  const existingOverride = settings.toolOverrides.antigravity?.trim();
  if (existingOverride && /(?:^|[\\/])agy(?:\.exe|\.cmd)?$/i.test(existingOverride) && fs.existsSync(existingOverride)) {
    return path.resolve(existingOverride);
  }

  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const localBinary = path.join(localAppData, 'agy', 'bin', 'agy.exe');
  if (fs.existsSync(localBinary)) return localBinary;
  return null;
}

function quoteCmdArg(value: string): string {
  if (/[\r\n"%]/.test(value)) throw new Error('The agy .cmd path or argument contains unsupported shell characters.');
  return `"${value}"`;
}

function spawnAgy(binary: string, args: string[], cwd?: string): ChildProcessWithoutNullStreams {
  const options = { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'] };
  if (process.platform === 'win32' && path.extname(binary).toLowerCase() === '.cmd') {
    const commandLine = `"${[quoteCmdArg(binary), ...args.map(quoteCmdArg)].join(' ')}"`;
    return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', commandLine], options) as ChildProcessWithoutNullStreams;
  }
  return spawn(binary, args, options) as ChildProcessWithoutNullStreams;
}

export class LiveAgentSessionService {
  private readonly deps: LiveAgentDependencies;
  private readonly sessions = new Map<string, ActiveSession>();
  private readonly lastConversationIds = new Map<string, string>();
  private modelCache: { expiresAt: number; models: AgyModelOption[] } | null = null;
  private availabilityCache: { expiresAt: number; key: string; resolvedPath: string | null } | null = null;

  constructor(deps: LiveAgentDependencies) {
    this.deps = deps;
  }

  hasActiveSessions(): boolean {
    return this.sessions.size > 0;
  }

  async getAvailability(): Promise<{ available: boolean; resolvedPath: string | null }> {
    const settings = this.deps.db.getSettings();
    const key = `${settings.liveAgent.cliPath}\0${settings.toolOverrides.antigravity ?? ''}`;
    if (this.availabilityCache?.key === key && this.availabilityCache.expiresAt > Date.now()) {
      return { available: Boolean(this.availabilityCache.resolvedPath), resolvedPath: this.availabilityCache.resolvedPath };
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
    return [...this.sessions.values()].map((session) => ({ ...session.state })).filter((state) => state.sessionActive);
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
      const summary: AgyUsageSummary = { fetchedAt: new Date().toISOString(), supported: Boolean(buckets), buckets: buckets ?? [] };
      this.deps.onUsage?.(summary);
      return summary;
    } catch (error) {
      return { fetchedAt: new Date().toISOString(), supported: false, buckets: [], rawError: error instanceof Error ? error.message : String(error) };
    }
  }

  async send(projectId: string, prompt: string, options: { model?: string; effort?: AgentEffortLevel; preferSingleAgentHint?: boolean } = {}): Promise<LiveAgentState> {
    const project = this.deps.db.getProject(projectId);
    if (!project?.rootPath) throw new Error('Live agent sessions require a local project folder.');
    if (!prompt.trim()) throw new Error('Enter a prompt before sending.');
    let session = this.sessions.get(projectId);
    const settings = this.deps.db.getSettings();
    const model = options.model || settings.liveAgent.defaultModel;
    const effort = options.effort || settings.liveAgent.defaultEffort;
    if (session && (session.state.model !== model || session.state.effort !== effort)) {
      const conversationId = session.state.conversationId ?? this.lastConversationIds.get(projectId) ?? null;
      const lastCumulativeUsage = session.lastCumulativeUsage;
      await this.stop(projectId);
      session = await this.startSession(project, settings, model, effort, conversationId, lastCumulativeUsage);
    } else if (!session) {
      const resumedConversationId = this.lastConversationIds.get(projectId) ?? null;
      session = await this.startSession(project, settings, model, effort, resumedConversationId);
    }
    if (session.pending) throw new Error('A live agent turn is already running for this project.');

    const content = options.preferSingleAgentHint ?? settings.liveAgent.preferSingleAgentHint
      ? `[Preference: Handle this directly in a single agent pass in this workspace without spawning subagents if possible.]\n\n${prompt}`
      : prompt;
    const serialized = JSON.stringify({ event: 'user', message: { content } });
    session.state = { ...session.state, status: 'streaming', lastError: null };
    session.pendingText = '';
    session.turnStreamPrefix = session.state.streamBuffer;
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
    session.pending?.reject(new Error('Live agent session stopped.'));
    session.pending = null;
    session.state = { ...session.state, status: 'idle', sessionActive: false };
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
    session.state = { ...session.state, status: 'idle', sessionActive: false };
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
    this.lastConversationIds.delete(projectId);
    await this.stop(projectId);
    const project = this.deps.db.getProject(projectId);
    if (!project) return;
    const settings = this.deps.db.getSettings();
    this.deps.onState(this.initialState(projectId, settings.liveAgent.defaultModel, settings.liveAgent.defaultEffort, settings.liveAgent.maxTurns, null, false));
  }

  async endAll(): Promise<void> {
    await Promise.allSettled([...this.sessions.keys()].map((id) => this.end(id)));
  }

  async stopAll(): Promise<void> {
    await Promise.allSettled([...this.sessions.keys()].map((id) => this.stop(id)));
  }

  private async startSession(project: Project, appSettings: AppSettings, model: string, effort: AgentEffortLevel, conversationId: string | null, lastCumulativeUsage: LiveTokenUsage | null = null): Promise<ActiveSession> {
    const binary = (await this.getAvailability()).resolvedPath;
    if (!binary) throw new Error('Antigravity CLI (agy) is not installed. Install it from https://antigravity.google/cli or set its path in Settings.');
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json'];
    if (model) args.push('--model', model);
    args.push('--effort', effort, '--mode', appSettings.liveAgent.approvalMode);
    if (conversationId) args.push('--conversation', conversationId);
    const child = spawnAgy(binary, args, project.rootPath ?? undefined);
    const session: ActiveSession = {
      project,
      child,
      settings: appSettings.liveAgent,
      state: this.initialState(project.id, model, effort, appSettings.liveAgent.maxTurns, conversationId),
      pending: null,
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
    child.stderr.on('data', (chunk: Buffer | string) => { stderr = (stderr + chunk.toString()).slice(-4000); });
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
        const detail = code === 3 ? 'Quota exceeded. Check agy usage and try again later.' : (stderr.trim() || `agy exited with code ${code ?? 'unknown'}.`);
        this.failSession(session, new Error(detail));
      } else {
        this.clearTimers(session);
        this.sessions.delete(project.id);
        session.state = { ...session.state, status: 'idle', sessionActive: false };
        this.publish(session);
      }
    });
    return session;
  }

  private handleLine(session: ActiveSession, line: string): void {
    if (!line.trim()) return;
    let event: Record<string, unknown>;
    try { event = JSON.parse(line) as Record<string, unknown>; } catch { return; }
    if (event.event === 'init') {
      const init = event.init as Record<string, unknown> | undefined;
      const conversationId = (event.conversation_id ?? init?.conversation_id) as string | undefined;
      if (conversationId) {
        session.state.conversationId = conversationId;
        this.lastConversationIds.set(session.project.id, conversationId);
      }
      session.state.status = 'streaming';
      this.publish(session);
      return;
    }
    if (event.event === 'step_update') {
      const step = event.step_update as Record<string, unknown> | undefined;
      if (typeof step?.conversation_id === 'string') {
        session.state.conversationId = step.conversation_id;
        this.lastConversationIds.set(session.project.id, step.conversation_id);
      }
      if (step?.step_type === 'agent_response' && typeof step.text_delta === 'string' && step.text_delta) {
        session.pendingText += step.text_delta;
        session.state.streamBuffer = `${session.state.streamBuffer}${step.text_delta}`.slice(-MAX_OUTPUT_CHARS);
        this.queueDelta(session, step.text_delta);
      }
      return;
    }
    if (event.event !== 'result') return;
    const result = event.result as Record<string, unknown> | undefined;
    if (!result) return;
    if (typeof result.conversation_id === 'string') {
      session.state.conversationId = result.conversation_id;
      this.lastConversationIds.set(session.project.id, result.conversation_id);
    }
    if (result.status !== 'SUCCESS') {
      const message = typeof result.error === 'string' ? result.error : `Agent turn ended with ${String(result.status ?? 'an error')}.`;
      this.failSession(session, new Error(message));
      return;
    }
    const finalText = typeof result.response === 'string'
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
    if (cumulative) {
      const previous = session.lastCumulativeUsage ?? { inputTokens: 0, outputTokens: 0 };
      session.state.lastTurnUsage = {
        inputTokens: Math.max(0, cumulative.inputTokens - previous.inputTokens),
        outputTokens: Math.max(0, cumulative.outputTokens - previous.outputTokens)
      };
      session.state.sessionUsage = cumulative;
      session.lastCumulativeUsage = cumulative;
    }
    session.state.turnCount += 1;
    session.state.status = 'idle';
    session.state.lastError = null;
    // Deliver any buffered stream chunk before publishing the completed state.
    // The renderer appends deltas, so sending a delayed chunk after this full
    // state update would append text that is already present in the response.
    this.flushDelta(session);
    const pending = session.pending;
    session.pending = null;
    this.clearIdleTimer(session);
    this.deps.db.createPrompt({
      projectId: session.project.id,
      type: 'spec',
      title: 'Live Agent Log',
      content: session.pendingText.trim() ? session.pendingText : 'Live agent turn completed.',
      source: 'agent'
    });
    session.pendingText = '';
    this.publish(session);
    pending?.resolve(session.state);
    if (session.state.turnCount >= session.state.maxTurns) {
      this.lastConversationIds.delete(session.project.id);
      void this.stop(session.project.id);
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
    if (pending && this.sessions.has(session.project.id)) this.deps.onDelta(session.project.id, pending);
  }

  private scheduleIdleKill(session: ActiveSession): void {
    this.clearIdleTimer(session);
    if (session.settings.idleMinutes <= 0) return;
    session.idleTimer = setTimeout(() => { void this.end(session.project.id); }, session.settings.idleMinutes * 60_000);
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
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.once('error', () => { child.kill(); resolve(); });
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
    session.state = { ...session.state, status: 'error', lastError: message };
    this.publish(session);
    const pending = session.pending;
    session.pending = null;
    pending?.reject(code === 'ENOENT' ? new Error(message) : error);
  }

  private publish(session: ActiveSession): void {
    this.deps.onState({ ...session.state });
  }

  private initialState(projectId: string, model: string, effort: AgentEffortLevel, maxTurns: number, conversationId: string | null = null, sessionActive = true): LiveAgentState {
    return { projectId, sessionActive, status: 'idle', conversationId, model, effort, turnCount: 0, maxTurns, streamBuffer: '', lastError: null };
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
      const timer = setTimeout(() => { void this.terminate(child); reject(new Error('agy command timed out.')); }, PROCESS_TIMEOUT_MS);
      child.stdout.on('data', (chunk: Buffer | string) => { stdout = (stdout + chunk.toString()).slice(-100_000); });
      child.stderr.on('data', (chunk: Buffer | string) => { stderr = (stderr + chunk.toString()).slice(-4000); });
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(stdout);
        else reject(new Error(stderr.trim() || `agy exited with code ${code ?? 'unknown'}.`));
      });
    });
  }
}
