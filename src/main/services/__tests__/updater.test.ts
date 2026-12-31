import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import type { AppUpdater } from 'electron-updater';
import type { UpdateStatus } from '../../../shared/types';

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0'
  }
}));

vi.mock('electron-updater', () => ({
  autoUpdater: new EventEmitter()
}));

import { UpdaterService } from '../updater';

class FakeUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = false;
  checkForUpdates = vi.fn(async () => null);
  downloadUpdate = vi.fn(async () => []);
  quitAndInstall = vi.fn();
}

describe('UpdaterService', () => {
  it('returns dev-mode cleanly without invoking autoUpdater when not packaged', async () => {
    const fake = new FakeUpdater();
    const statuses: UpdateStatus[] = [];
    const prepareForInstall = vi.fn(async () => {});

    const svc = new UpdaterService({
      prepareForInstall,
      updaterInstance: fake as unknown as AppUpdater,
      isPackaged: () => false,
      getVersion: () => '0.1.0'
    });

    svc.init((s) => statuses.push(s));
    expect(fake.autoDownload).toBe(true);
    expect(fake.autoInstallOnAppQuit).toBe(true);
    expect(svc.getStatus()).toEqual({ state: 'dev-mode' });

    const checked = await svc.checkForUpdates();
    expect(checked).toEqual({ state: 'dev-mode' });
    expect(fake.checkForUpdates).not.toHaveBeenCalled();

    await svc.quitAndInstall();
    expect(prepareForInstall).not.toHaveBeenCalled();
    expect(fake.quitAndInstall).not.toHaveBeenCalled();
    svc.dispose();
  });

  it('tracks update lifecycle and runs cleanup before quitAndInstall when packaged', async () => {
    const fake = new FakeUpdater();
    const statuses: UpdateStatus[] = [];
    const prepareForInstall = vi.fn(async () => {});

    const svc = new UpdaterService({
      prepareForInstall,
      updaterInstance: fake as unknown as AppUpdater,
      isPackaged: () => true,
      getVersion: () => '0.1.0'
    });

    svc.init((s) => statuses.push(s));

    fake.emit('update-available', { version: '0.1.1', releaseNotes: 'Bug fixes' });
    expect(svc.getStatus()).toEqual({
      state: 'available',
      version: '0.1.1',
      releaseNotes: 'Bug fixes'
    });

    await svc.downloadUpdate();
    expect(fake.downloadUpdate).toHaveBeenCalledTimes(1);

    fake.emit('download-progress', { percent: 64.6 });
    expect(svc.getStatus()).toEqual({ state: 'downloading', percent: 65 });

    fake.emit('update-downloaded', { version: '0.1.1' });
    expect(svc.getStatus()).toEqual({ state: 'downloaded', version: '0.1.1' });

    await svc.quitAndInstall();
    expect(prepareForInstall).toHaveBeenCalledTimes(1);
    expect(fake.quitAndInstall).toHaveBeenCalledWith(true, true);
    svc.dispose();
  });
});
