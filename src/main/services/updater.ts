import { app } from 'electron';
import { autoUpdater, type AppUpdater, type UpdateInfo } from 'electron-updater';
import type { UpdateStatus } from '../../shared/types';

export interface UpdaterDeps {
  prepareForInstall: () => Promise<void>;
  updaterInstance?: AppUpdater;
  isPackaged?: () => boolean;
  getVersion?: () => string;
}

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

    this.updater.autoDownload = false;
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

    // Quiet background check 5 seconds after launch
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.checkForUpdates();
    }, 5000);
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    if (!this.checkIsPackaged()) {
      this.setStatus({ state: 'dev-mode' });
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
    await this.deps.prepareForInstall();
    this.updater.quitAndInstall();
  }

  dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }
}
