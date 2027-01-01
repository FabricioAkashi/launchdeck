import { execFile, spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  PlayCommand,
  PortConflictInfo,
  ProcessLogEntry,
  Project,
  RunningProcessInfo,
  RunningProjectState,
  SecondaryAction
} from '../../shared/types';
import type { LaunchdeckDatabase } from './database';

// Strips ANSI SGR / CSI escape codes for reliable regex matching
// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

const LOCAL_URL_REGEX =
  /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})(?:\/[^\s"'<>)\]]*)?/gi;

const PORT_CONFLICT_PATTERNS = [
  /EADDRINUSE[^0-9]*?(?::|\bport\s+)(\d{2,5})/i,
  /address already in use[^0-9]*?(?::|\bport\s+)(\d{2,5})/i,
  /Port\s+(\d{2,5})\s+is\s+(?:already\s+)?in\s+use/i,
  /listen\s+EADDRINUSE.*?:(\d{2,5})/i
];

const MAX_LOG_LINES = 2000;

export function stripAnsi(input: string): string {
  return input.replace(ANSI_REGEX, '');
}

export function formatErrorTailMarkdown(params: {
  projectName: string;
  command: string;
  exitCode: number | null;
  logs: ProcessLogEntry[];
  maxLines?: number;
}): string {
  const limit = Math.max(1, Math.min(200, params.maxLines ?? 40));
  const tail = params.logs
    .slice(-limit)
    .map((entry) => `[${entry.label}] ${stripAnsi(entry.text)}`)
    .join('\n');

  const exitLabel = params.exitCode === null ? 'running (error detected in logs)' : String(params.exitCode);

  return [
    'Please diagnose and fix the following error:',
    '',
    `- **Project:** ${params.projectName}`,
    `- **Command:** \`${params.command}\``,
    `- **Exit Code:** ${exitLabel}`,
    '',
    '```text',
    tail || '(no log lines captured)',
    '```'
  ].join('\n');
}

export function extractLocalhostUrls(rawText: string): string[] {
  const clean = stripAnsi(rawText);
  const found: string[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  LOCAL_URL_REGEX.lastIndex = 0;
  while ((match = LOCAL_URL_REGEX.exec(clean)) !== null) {
    let url = match[0].replace(/[.,;]+$/, '');
    url = url
      .replace('://0.0.0.0:', '://localhost:')
      .replace('://[::1]:', '://localhost:')
      .replace('://127.0.0.1:', '://localhost:');
    if (!seen.has(url)) {
      seen.add(url);
      found.push(url);
    }
  }
  return found;
}

export function extractPortConflict(rawText: string): number | null {
  const clean = stripAnsi(rawText);
  for (const pattern of PORT_CONFLICT_PATTERNS) {
    const match = clean.match(pattern);
    if (match && match[1]) {
      const port = Number(match[1]);
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        return port;
      }
    }
  }
  return null;
}

export function killProcessTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    if (!pid || pid <= 0) {
      resolve();
      return;
    }
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        resolve();
      });
    } else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // Process already exited
        }
      }
      resolve();
    }
  });
}

export function killWindowsPortProcess(port: number): Promise<{ killed: boolean; message: string }> {
  return new Promise((resolve) => {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      resolve({ killed: false, message: 'Port must be between 1024 and 65535.' });
      return;
    }
    if (process.platform !== 'win32') {
      resolve({ killed: false, message: 'Automatic port cleanup is currently supported on Windows.' });
      return;
    }
    execFile('netstat', ['-ano'], { windowsHide: true }, async (err, stdout) => {
      if (err) {
        resolve({ killed: false, message: `Failed to inspect ports: ${err.message}` });
        return;
      }
      const pids = new Set<number>();
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('TCP')) continue;
        const parts = trimmed.split(/\s+/);
        if (parts.length < 5) continue;
        const localAddr = parts[1];
        const state = parts[3];
        const pid = Number(parts[4]);
        if (state === 'LISTENING' && localAddr.endsWith(`:${port}`) && pid > 0 && pid !== process.pid) {
          pids.add(pid);
        }
      }
      if (pids.size === 0) {
        resolve({ killed: false, message: `No listening process found on port ${port}.` });
        return;
      }
      for (const pid of pids) {
        await killProcessTree(pid);
      }
      resolve({
        killed: true,
        message: `Stopped process${pids.size > 1 ? 'es' : ''} on port ${port} (PID ${Array.from(pids).join(', ')}).`
      });
    });
  });
}

interface ActiveRun {
  projectId: string;
  sessionId: string;
  startedAt: string;
  lastFlushedAtMs: number;
  detectedUrls: string[];
  autoOpened: boolean;
  portConflict: PortConflictInfo | null;
  stopping: boolean;
  children: Map<
    string,
    {
      child: ChildProcess;
      info: RunningProcessInfo;
      autoOpenUrl: boolean;
    }
  >;
}

export interface ProcessManagerCallbacks {
  onStateChange: (states: RunningProjectState[]) => void;
  onLogs: (entries: ProcessLogEntry[]) => void;
  onOpenExternalUrl: (url: string) => void;
  onProjectsChanged: () => void;
}

export class ProcessManager {
  private readonly db: LaunchdeckDatabase;
  private readonly callbacks: ProcessManagerCallbacks;
  private readonly activeRuns = new Map<string, ActiveRun>();
  private readonly logBuffers = new Map<string, ProcessLogEntry[]>();
  private readonly lastRunMeta = new Map<string, { command: string; exitCode: number | null }>();
  private pendingLogs: ProcessLogEntry[] = [];
  private logFlushTimer: NodeJS.Timeout | null = null;
  private playtimeTimer: NodeJS.Timeout | null = null;

  constructor(db: LaunchdeckDatabase, callbacks: ProcessManagerCallbacks) {
    this.db = db;
    this.callbacks = callbacks;
  }

  getRunningStates(): RunningProjectState[] {
    const list: RunningProjectState[] = [];
    for (const run of this.activeRuns.values()) {
      list.push({
        projectId: run.projectId,
        startedAt: run.startedAt,
        detectedUrls: [...run.detectedUrls],
        portConflict: run.portConflict,
        processes: Array.from(run.children.values()).map((c) => ({ ...c.info }))
      });
    }
    return list;
  }

  getLogs(projectId: string): ProcessLogEntry[] {
    return [...(this.logBuffers.get(projectId) ?? [])];
  }

  clearLogs(projectId: string): void {
    this.logBuffers.set(projectId, []);
  }

  extractErrorTail(projectId: string, maxLines = 40): string | null {
    const project = this.db.getProject(projectId);
    const logs = this.logBuffers.get(projectId) ?? [];
    if (!project || logs.length === 0) return null;

    const meta = this.lastRunMeta.get(projectId);
    const command =
      meta?.command ??
      project.playCommands.map((c) => c.command).filter(Boolean).join(' && ') ??
      project.executablePath ??
      '(unknown command)';

    return formatErrorTailMarkdown({
      projectName: project.name,
      command: command || '(unknown command)',
      exitCode: meta?.exitCode ?? null,
      logs,
      maxLines
    });
  }

  private pushLog(
    projectId: string,
    commandId: string,
    label: string,
    stream: ProcessLogEntry['stream'],
    text: string
  ): void {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const buf = this.logBuffers.get(projectId) ?? [];
    const now = new Date().toISOString();

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (i === lines.length - 1 && line === '') continue;
      const entry: ProcessLogEntry = {
        id: crypto.randomUUID(),
        projectId,
        commandId,
        label,
        stream,
        text: line,
        timestamp: now
      };
      buf.push(entry);
      this.pendingLogs.push(entry);
    }

    if (buf.length > MAX_LOG_LINES) {
      buf.splice(0, buf.length - MAX_LOG_LINES);
    }
    this.logBuffers.set(projectId, buf);

    if (!this.logFlushTimer) {
      this.logFlushTimer = setTimeout(() => {
        this.logFlushTimer = null;
        if (this.pendingLogs.length > 0) {
          const batch = this.pendingLogs;
          this.pendingLogs = [];
          this.callbacks.onLogs(batch);
        }
      }, 50);
    }
  }

  private emitStates(): void {
    this.callbacks.onStateChange(this.getRunningStates());
  }

  /**
   * Idle-gated 30s playtime flusher:
   * Only runs while activeRuns.size > 0 so idle apps never perform periodic sql.js full-DB exports.
   */
  private syncPlaytimeTimer(): void {
    if (this.activeRuns.size > 0 && !this.playtimeTimer) {
      this.playtimeTimer = setInterval(() => {
        this.flushAllActivePlaytime(false);
      }, 30_000);
    } else if (this.activeRuns.size === 0 && this.playtimeTimer) {
      clearInterval(this.playtimeTimer);
      this.playtimeTimer = null;
    }
  }

  private flushRunPlaytime(run: ActiveRun, ended: boolean): void {
    const nowMs = Date.now();
    const delta = Math.floor((nowMs - run.lastFlushedAtMs) / 1000);
    if (delta > 0 || ended) {
      run.lastFlushedAtMs = nowMs;
      this.db.addPlaytimeDelta(run.projectId, run.sessionId, Math.max(0, delta), ended);
    }
  }

  private flushAllActivePlaytime(ended: boolean): void {
    for (const run of this.activeRuns.values()) {
      this.flushRunPlaytime(run, ended);
    }
    if (this.activeRuns.size > 0) {
      this.callbacks.onProjectsChanged();
    }
  }

  async launchProject(
    project: Project,
    options?: { forceLocal?: boolean }
  ): Promise<RunningProjectState | null> {
    if (this.activeRuns.has(project.id)) {
      return this.getRunningStates().find((s) => s.projectId === project.id) ?? null;
    }

    // Hosted URL project or local project switched to run its live URL (unless forceLocal is set)
    if (project.kind === 'url' || (!options?.forceLocal && project.launchTarget === 'url')) {
      if (!project.url) throw new Error('Project has no URL configured.');
      const sessionId = this.db.recordLaunch(project.id);
      this.db.addPlaytimeDelta(project.id, sessionId, 0, true);
      this.callbacks.onOpenExternalUrl(project.url);
      this.callbacks.onProjectsChanged();
      return null;
    }

    // Executable project (.exe / game)
    if (project.kind === 'executable') {
      const exePath = project.executablePath;
      if (!exePath || !fs.existsSync(exePath)) {
        throw new Error(`Executable not found: ${exePath ?? '(none)'}`);
      }
      const sessionId = this.db.recordLaunch(project.id);
      const startedAt = new Date().toISOString();
      const run: ActiveRun = {
        projectId: project.id,
        sessionId,
        startedAt,
        lastFlushedAtMs: Date.now(),
        detectedUrls: [],
        autoOpened: false,
        portConflict: null,
        stopping: false,
        children: new Map()
      };
      this.activeRuns.set(project.id, run);
      this.syncPlaytimeTimer();

      const commandId = 'executable';
      const label = path.basename(exePath);
      const cwd = project.rootPath && fs.existsSync(project.rootPath) ? project.rootPath : path.dirname(exePath);
      this.lastRunMeta.set(project.id, { command: exePath, exitCode: null });

      this.pushLog(project.id, commandId, label, 'system', `Launching ${exePath}`);
      const child = spawn(exePath, [], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
      const info: RunningProcessInfo = {
        commandId,
        label,
        pid: child.pid ?? null,
        status: 'running',
        exitCode: null
      };
      run.children.set(commandId, { child, info, autoOpenUrl: false });

      child.stdout?.on('data', (chunk: Buffer) => {
        this.pushLog(project.id, commandId, label, 'stdout', chunk.toString('utf-8'));
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        this.pushLog(project.id, commandId, label, 'stderr', chunk.toString('utf-8'));
      });
      child.on('error', (err) => {
        info.status = 'error';
        this.pushLog(project.id, commandId, label, 'stderr', `Process error: ${err.message}`);
        this.checkRunCompleted(run);
      });
      child.on('exit', (code) => {
        info.exitCode = code;
        info.status = 'exited';
        const prevMeta = this.lastRunMeta.get(project.id);
        this.lastRunMeta.set(project.id, {
          command: prevMeta?.command ?? exePath,
          exitCode: code
        });
        this.pushLog(project.id, commandId, label, 'system', `Process exited with code ${code ?? 0}`);
        this.checkRunCompleted(run);
      });

      this.emitStates();
      this.callbacks.onProjectsChanged();
      return this.getRunningStates().find((s) => s.projectId === project.id) ?? null;
    }

    // Code / Dev Server project (1 or more concurrent PlayCommands)
    const commands: PlayCommand[] = project.playCommands.filter((c) => c.command.trim().length > 0);
    if (commands.length === 0) {
      throw new Error('No play command configured for this project. Add one in the Config tab.');
    }

    const sessionId = this.db.recordLaunch(project.id);
    const startedAt = new Date().toISOString();
    const run: ActiveRun = {
      projectId: project.id,
      sessionId,
      startedAt,
      lastFlushedAtMs: Date.now(),
      detectedUrls: [],
      autoOpened: false,
      portConflict: null,
      stopping: false,
      children: new Map()
    };
    this.activeRuns.set(project.id, run);
    this.syncPlaytimeTimer();
    this.lastRunMeta.set(project.id, {
      command: commands.map((c) => c.command).join(' && '),
      exitCode: null
    });

    for (const cmd of commands) {
      const resolvedCwd = this.resolveCommandCwd(project.rootPath, cmd.cwd);
      this.pushLog(
        project.id,
        cmd.id,
        cmd.label,
        'system',
        `$ ${cmd.command}  (in ${resolvedCwd})`
      );

      const child = spawn(cmd.command, {
        cwd: resolvedCwd,
        shell: true,
        windowsHide: true,
        env: { ...process.env, FORCE_COLOR: '1', ...(cmd.env ?? {}) },
        stdio: ['ignore', 'pipe', 'pipe']
      });

      const info: RunningProcessInfo = {
        commandId: cmd.id,
        label: cmd.label,
        pid: child.pid ?? null,
        status: 'running',
        exitCode: null
      };
      run.children.set(cmd.id, { child, info, autoOpenUrl: cmd.autoOpenUrl !== false });

      const handleOutput = (stream: 'stdout' | 'stderr', chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        this.pushLog(project.id, cmd.id, cmd.label, stream, text);

        // Localhost URL auto-detection
        const urls = extractLocalhostUrls(text);
        if (urls.length > 0) {
          let stateChanged = false;
          for (const u of urls) {
            if (!run.detectedUrls.includes(u)) {
              run.detectedUrls.push(u);
              stateChanged = true;
            }
          }
          if (!run.autoOpened && cmd.autoOpenUrl !== false && run.detectedUrls.length > 0) {
            run.autoOpened = true;
            this.callbacks.onOpenExternalUrl(run.detectedUrls[0]);
          }
          if (stateChanged) {
            this.emitStates();
          }
        }

        // Port conflict detection (EADDRINUSE)
        const conflictPort = extractPortConflict(text);
        if (conflictPort !== null) {
          run.portConflict = {
            port: conflictPort,
            commandId: cmd.id,
            label: cmd.label,
            timestamp: new Date().toISOString()
          };
          this.emitStates();
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => handleOutput('stdout', chunk));
      child.stderr?.on('data', (chunk: Buffer) => handleOutput('stderr', chunk));
      child.on('error', (err) => {
        info.status = 'error';
        this.pushLog(project.id, cmd.id, cmd.label, 'stderr', `Spawn error: ${err.message}`);
        this.checkRunCompleted(run);
      });
      child.on('exit', (code) => {
        info.exitCode = code;
        info.status = code === 0 || run.stopping ? 'exited' : 'error';
        if (code !== null && code !== 0) {
          this.lastRunMeta.set(project.id, { command: cmd.command, exitCode: code });
        } else {
          const prevMeta = this.lastRunMeta.get(project.id);
          if (prevMeta && prevMeta.exitCode === null) {
            this.lastRunMeta.set(project.id, { command: prevMeta.command, exitCode: code });
          }
        }
        this.pushLog(project.id, cmd.id, cmd.label, 'system', `Exited with code ${code ?? 0}`);
        this.checkRunCompleted(run);
      });
    }

    this.emitStates();
    this.callbacks.onProjectsChanged();
    return this.getRunningStates().find((s) => s.projectId === project.id) ?? null;
  }

  private resolveCommandCwd(rootPath: string | null, cmdCwd?: string): string {
    if (cmdCwd && path.isAbsolute(cmdCwd)) return cmdCwd;
    if (rootPath && cmdCwd) return path.resolve(rootPath, cmdCwd);
    if (rootPath) return path.resolve(rootPath);
    return process.cwd();
  }

  private checkRunCompleted(run: ActiveRun): void {
    const anyAlive = Array.from(run.children.values()).some(
      (c) => c.info.status === 'starting' || c.info.status === 'running'
    );
    if (!anyAlive && this.activeRuns.get(run.projectId) === run) {
      this.flushRunPlaytime(run, true);
      this.activeRuns.delete(run.projectId);
      this.syncPlaytimeTimer();
      this.emitStates();
      this.callbacks.onProjectsChanged();
    } else {
      this.emitStates();
    }
  }

  async stopProject(projectId: string): Promise<void> {
    const run = this.activeRuns.get(projectId);
    if (!run) return;
    run.stopping = true;

    const killPromises: Promise<void>[] = [];
    for (const entry of run.children.values()) {
      this.pushLog(projectId, entry.info.commandId, entry.info.label, 'system', 'Stopping process...');
      if (entry.child.pid) {
        killPromises.push(killProcessTree(entry.child.pid));
      }
    }
    await Promise.all(killPromises);

    if (this.activeRuns.get(projectId) === run) {
      this.flushRunPlaytime(run, true);
      this.activeRuns.delete(projectId);
      this.syncPlaytimeTimer();
      this.emitStates();
      this.callbacks.onProjectsChanged();
    }
  }

  async restartProject(project: Project): Promise<RunningProjectState | null> {
    await this.stopProject(project.id);
    return this.launchProject(project);
  }

  async runSecondaryAction(project: Project, action: SecondaryAction): Promise<void> {
    if (action.kind === 'url') {
      this.callbacks.onOpenExternalUrl(action.target);
      return;
    }
    if (action.kind === 'executable') {
      const cwd = action.cwd
        ? this.resolveCommandCwd(project.rootPath, action.cwd)
        : path.dirname(action.target);
      const child = spawn(action.target, action.args ?? [], { cwd, detached: true, stdio: 'ignore' });
      child.unref();
      return;
    }
    // Command secondary action: stream output into project logs
    const cwd = this.resolveCommandCwd(project.rootPath, action.cwd);
    this.pushLog(project.id, action.id, action.label, 'system', `$ ${action.target}  (in ${cwd})`);
    const child = spawn(action.target, {
      cwd,
      shell: true,
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout?.on('data', (c: Buffer) => {
      this.pushLog(project.id, action.id, action.label, 'stdout', c.toString('utf-8'));
    });
    child.stderr?.on('data', (c: Buffer) => {
      this.pushLog(project.id, action.id, action.label, 'stderr', c.toString('utf-8'));
    });
    child.on('exit', (code) => {
      this.pushLog(project.id, action.id, action.label, 'system', `${action.label} finished (code ${code ?? 0})`);
    });
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.activeRuns.keys());
    await Promise.all(ids.map((id) => this.stopProject(id)));
    if (this.playtimeTimer) {
      clearInterval(this.playtimeTimer);
      this.playtimeTimer = null;
    }
    if (this.logFlushTimer) {
      clearTimeout(this.logFlushTimer);
      this.logFlushTimer = null;
    }
  }
}
