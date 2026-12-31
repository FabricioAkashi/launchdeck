import { app } from 'electron';
import { autoUpdater, type AppUpdater, type UpdateInfo } from 'electron-updater';
import type { UpdateStatus } from '../../shared/types';

export interface UpdaterDeps {
  prepareForInstall: () => Promise<void>;
  updaterInstance?: AppUpdater;
  isPackaged?: () => boolean;
  getVersion?: () => string;
  pollIntervalMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 15 * 60 * 1000; // Check every 15 minutes in background

function normalizeReleaseNotes(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) return undefined;
  if (typeof notes === 'string') return notes;
  if (Array.isArray(notes)) {
    return notes
      .map((n) => (typeof n === 'string' ? n : n.note ?? ''))
      .filter(Boolean)
      .join('\n\n');
  }
  return undefined;
}

export class UpdaterService {
  private readonly deps: UpdaterDeps;
  private readonly updater: AppUpdater;
  private status: UpdateStatus = { state: 'idle' };
  private onStatusChange: ((status: UpdateStatus) => void) | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private initialized = false;

  constructor(deps: UpdaterDeps) {
    this.deps = deps;
    this.updater = deps.updaterInstance ?? autoUpdater;
  }

  private checkIsPackaged(): boolean {
    return this.deps.isPackaged ? this.deps.isPackaged() : app.isPackaged;
  }

  getVersion(): string {
    return this.deps.getVersion ? this.deps.getVersion() : app.getVersion();
  }

  getStatus(): UpdateStatus {
    return this.status;
  }

  private setStatus(next: UpdateStatus): void {
    this.status = next;
    this.onStatusChange?.(next);
  }

  init(onStatusChange: (status: UpdateStatus) => void): void {
    this.onStatusChange = onStatusChange;
    if (this.initialized) return;
    this.initialized = true;

    // Automatically download updates in the background and install silently on restart/quit
    this.updater.autoDownload = true;
    this.updater.autoInstallOnAppQuit = true;

    if (!this.checkIsPackaged()) {
      this.setStatus({ state: 'dev-mode' });
      return;
    }

    this.updater.on('checking-for-update', () => {
      this.setStatus({ state: 'checking' });
    });

    this.updater.on('update-available', (info: UpdateInfo) => {
      this.setStatus({
        state: 'available',
        version: info.version,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes)
      });
    });

    this.updater.on('update-not-available', (info: UpdateInfo) => {
      this.setStatus({
        state: 'not-available',
        version: info?.version || this.getVersion()
      });
    });

    this.updater.on('download-progress', (progress) => {
      this.setStatus({
        state: 'downloading',
        percent: Math.round(progress.percent ?? 0)
      });
    });

    this.updater.on('update-downloaded', (info: UpdateInfo) => {
      this.setStatus({
        state: 'downloaded',
        version: info.version
      });
    });

    this.updater.on('error', (err) => {
      this.setStatus({
        state: 'error',
        message: err instanceof Error ? err.message : String(err)
      });
    });

    // Quiet initial check 5 seconds after launch
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.checkForUpdates();
    }, 5000);

    // Periodic background listener so running/tray instances automatically detect new releases
    const interval = this.deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    if (interval > 0) {
      this.pollTimer = setInterval(() => {
        if (
          this.status.state === 'checking' ||
          this.status.state === 'downloading' ||
          this.status.state === 'downloaded'
        ) {
          return;
        }
        void this.checkForUpdates();
      }, interval);
    }
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    if (!this.checkIsPackaged()) {
      this.setStatus({ state: 'dev-mode' });
      return this.status;
    }

    if (this.status.state === 'downloading' || this.status.state === 'downloaded') {
      return this.status;
    }

    this.setStatus({ state: 'checking' });
    try {
      await this.updater.checkForUpdates();
    } catch (err) {
      this.setStatus({
        state: 'error',
        message: err instanceof Error ? err.message : String(err)
      });
    }
    return this.status;
  }

  async downloadUpdate(): Promise<void> {
    if (!this.checkIsPackaged()) {
      this.setStatus({ state: 'dev-mode' });
      return;
    }
    if (this.status.state === 'downloaded') return;
    this.setStatus({ state: 'downloading', percent: 0 });
    try {
      await this.updater.downloadUpdate();
    } catch (err) {
      this.setStatus({
        state: 'error',
        message: err instanceof Error ? err.message : String(err)
      });
      throw err;
    }
  }

  async quitAndInstall(): Promise<void> {
    if (!this.checkIsPackaged()) {
      this.setStatus({ state: 'dev-mode' });
      return;
    }
    this.dispose();
    await this.deps.prepareForInstall();
    // isSilent=true (no installer wizard), isForceRunAfter=true (relaunch automatically)
    this.updater.quitAndInstall(true, true);
  }

  dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
