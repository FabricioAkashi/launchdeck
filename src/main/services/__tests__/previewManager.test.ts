import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn() },
  Menu: {
    buildFromTemplate: vi.fn(() => ({ popup: vi.fn() }))
  },
  shell: { openExternal: vi.fn() },
  WebContentsView: vi.fn(),
  net: { fetch: vi.fn() },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn()
  }
}));

import { AssetStore } from '../assetStore';
import { LaunchdeckDatabase } from '../database';
import {
  PreviewManager,
  type PreviewViewLike,
  type PreviewWindowLike
} from '../previewManager';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-preview-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createMockHarness() {
  const attachedViews: PreviewViewLike[] = [];
  const createdViews: Array<{
    view: PreviewViewLike;
    options: any;
    destroyed: boolean;
    boundsHistory: any[];
    loadedUrls: string[];
    windowOpenHandler?: (d: { url: string }) => { action: 'deny' };
  }> = [];

  const win: PreviewWindowLike = {
    isDestroyed: () => false,
    contentView: {
      addChildView: (v: unknown) => {
        if (!attachedViews.includes(v as PreviewViewLike)) {
          attachedViews.push(v as PreviewViewLike);
        }
      },
      removeChildView: (v: unknown) => {
        const idx = attachedViews.indexOf(v as PreviewViewLike);
        if (idx >= 0) attachedViews.splice(idx, 1);
      }
    }
  };

  const openExternal = vi.fn();

  const createView = (options: any): PreviewViewLike => {
    const record: (typeof createdViews)[number] = {
      view: null as any,
      options,
      destroyed: false,
      boundsHistory: [],
      loadedUrls: []
    };
    const view: PreviewViewLike = {
      webContents: {
        loadURL: vi.fn(async (url: string) => {
          record.loadedUrls.push(url);
        }),
        reload: vi.fn(),
        capturePage: vi.fn(async () => ({
          toPNG: () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        })),
        setWindowOpenHandler: (handler) => {
          record.windowOpenHandler = handler;
        },
        getURL: () => record.loadedUrls[record.loadedUrls.length - 1] ?? '',
        isDestroyed: () => record.destroyed,
        openDevTools: vi.fn(),
        destroy: vi.fn(() => {
          record.destroyed = true;
        })
      },
      setBounds: vi.fn((b) => {
        record.boundsHistory.push(b);
      }),
      setBorderRadius: vi.fn(),
      setBackgroundColor: vi.fn()
    };
    record.view = view;
    createdViews.push(record);
    return view;
  };

  return { win, attachedViews, createdViews, createView, openExternal };
}

describe('PreviewManager', () => {
  it('enforces single-instance WebContentsView with strict sandboxed preferences and external link routing', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'launchdeck.db'));
    const assets = new AssetStore(dir);
    const h = createMockHarness();

    const pm = new PreviewManager({
      db,
      assets,
      getWindow: () => h.win,
      notifyProjectsChanged: () => {},
      createView: h.createView,
      openExternal: h.openExternal,
      probeUrl: async () => true
    });

    const first = await pm.open('proj-1', 'http://localhost:5173', {
      x: 10,
      y: 20,
      width: 800,
      height: 400
    });
    expect(first.ok).toBe(true);
    expect(h.attachedViews).toHaveLength(1);
    expect(h.createdViews[0].view.setBorderRadius).toHaveBeenCalledWith(10);
    expect(h.createdViews[0].options.webPreferences).toEqual({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'persist:launchdeck-preview'
    });

    // External window.open must route to openExternal and return deny
    const decision = h.createdViews[0].windowOpenHandler!({ url: 'https://example.com' });
    expect(decision).toEqual({ action: 'deny' });
    expect(h.openExternal).toHaveBeenCalledWith('https://example.com');

    // Opening a second project destroys the first view so only 1 exists
    const second = await pm.open('proj-2', 'https://demo.vercel.app', {
      x: 10,
      y: 20,
      width: 390,
      height: 400
    });
    expect(second.ok).toBe(true);
    expect(h.createdViews[0].destroyed).toBe(true);
    expect(h.attachedViews).toHaveLength(1);
    expect(pm.getActiveState().projectId).toBe('proj-2');

    pm.destroy();
    expect(h.createdViews[1].destroyed).toBe(true);
    expect(h.attachedViews).toHaveLength(0);
    db.close();
  });

  it('detaches on suspend and re-attaches with restored bounds on resume', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'launchdeck.db'));
    const assets = new AssetStore(dir);
    const h = createMockHarness();

    const pm = new PreviewManager({
      db,
      assets,
      getWindow: () => h.win,
      notifyProjectsChanged: () => {},
      createView: h.createView,
      probeUrl: async () => true
    });

    await pm.open('proj-1', 'https://demo.vercel.app', { x: 40, y: 80, width: 640, height: 360 });
    expect(h.attachedViews).toHaveLength(1);

    // Opening a modal suspends/detaches the native Chromium view
    pm.setSuspended(true);
    expect(h.attachedViews).toHaveLength(0);
    expect(pm.getActiveState().suspended).toBe(true);

    // Bounds updated while suspended are stored and applied upon resume
    pm.setBounds({ x: 50, y: 90, width: 390, height: 360 });
    pm.setSuspended(false);
    expect(h.attachedViews).toHaveLength(1);
    expect(h.createdViews[0].boundsHistory.at(-1)).toEqual({
      x: 50,
      y: 90,
      width: 390,
      height: 360
    });

    pm.destroy();
    db.close();
  });

  it('captures cover artwork and cleans up replaced cover PNG on disk', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'launchdeck.db'));
    const assets = new AssetStore(dir);
    const h = createMockHarness();
    const notify = vi.fn();

    const oldCover = assets.saveBuffer(Buffer.from([1, 2, 3]), '.png', 'cover');
    const project = db.createProject({
      name: 'Snap App',
      kind: 'code',
      coverImage: oldCover,
      heroImage: oldCover
    });

    const pm = new PreviewManager({
      db,
      assets,
      getWindow: () => h.win,
      notifyProjectsChanged: notify,
      createView: h.createView,
      probeUrl: async () => true
    });

    await pm.open(project.id, 'http://localhost:3000/', { x: 0, y: 0, width: 800, height: 420 });

    // Matching URL capture succeeds without spawning a hidden BrowserWindow
    const matchedPng = await pm.captureMatchingUrl('http://127.0.0.1:3000');
    expect(matchedPng).not.toBeNull();
    const nonMatched = await pm.captureMatchingUrl('http://localhost:9999');
    expect(nonMatched).toBeNull();

    const updated = await pm.captureCover(project.id);
    expect(updated.coverImage).toBeTruthy();
    expect(updated.coverImage).not.toBe(oldCover);
    expect(fs.existsSync(path.join(assets.getCoversDir(), oldCover))).toBe(false);
    expect(fs.existsSync(path.join(assets.getCoversDir(), updated.coverImage!))).toBe(true);
    expect(notify).toHaveBeenCalled();

    pm.destroy();
    db.close();
  });

  it('reuses the active WebContentsView when flipping between Local and URL on the same project and supports detached DevTools', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'launchdeck.db'));
    const assets = new AssetStore(dir);
    const h = createMockHarness();

    let probeAttempts = 0;
    const pm = new PreviewManager({
      db,
      assets,
      getWindow: () => h.win,
      notifyProjectsChanged: () => {},
      createView: h.createView,
      probeUrl: async () => {
        probeAttempts += 1;
        return probeAttempts >= 2;
      },
      readinessIntervalMs: 10,
      readinessTimeoutMs: 500
    });

    // Open Local URL (polls until ready on 2nd attempt)
    const localRes = await pm.open('proj-1', 'http://localhost:5173', {
      x: 0,
      y: 0,
      width: 800,
      height: 400
    });
    expect(localRes.ok).toBe(true);
    expect(probeAttempts).toBe(2);
    expect(h.createdViews).toHaveLength(1);

    // Flip to deployed URL on the SAME project -> reuses view without recreating
    const urlRes = await pm.open('proj-1', 'https://app.vercel.app', {
      x: 0,
      y: 0,
      width: 800,
      height: 400
    });
    expect(urlRes.ok).toBe(true);
    expect(h.createdViews).toHaveLength(1);
    expect(h.createdViews[0].destroyed).toBe(false);
    expect(h.createdViews[0].loadedUrls).toEqual([
      'http://localhost:5173',
      'https://app.vercel.app'
    ]);

    // Inspect opens detached DevTools
    pm.openDevTools();
    expect(h.createdViews[0].view.webContents.openDevTools).toHaveBeenCalledWith({
      mode: 'detach'
    });

    pm.destroy();
    db.close();
  });
});
