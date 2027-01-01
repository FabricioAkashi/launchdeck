import { clipboard, Menu, shell, WebContentsView, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { PreviewBounds, Project } from '../../shared/types';
import type { AssetStore } from './assetStore';
import type { LaunchdeckDatabase } from './database';

export interface PreviewContextMenuParams {
  x: number;
  y: number;
  linkURL?: string;
  selectionText?: string;
  isEditable?: boolean;
}

export interface PreviewWebContentsLike {
  loadURL: (url: string) => Promise<void> | void;
  reload: () => void;
  reloadIgnoringCache?: () => void;
  capturePage: () => Promise<{ toPNG: () => Buffer }>;
  setWindowOpenHandler: (handler: (details: { url: string }) => { action: 'deny' }) => void;
  on?: (event: string, listener: (...args: any[]) => void) => void;
  navigationHistory?: {
    canGoBack: () => boolean;
    canGoForward: () => boolean;
    goBack: () => void;
    goForward: () => void;
  };
  cut?: () => void;
  copy?: () => void;
  paste?: () => void;
  selectAll?: () => void;
  inspectElement?: (x: number, y: number) => void;
  openDevTools?: (options?: { mode?: 'left' | 'right' | 'bottom' | 'undocked' | 'detach' }) => void;
  getURL?: () => string;
  isDestroyed?: () => boolean;
  destroy?: () => void;
  close?: () => void;
}

export interface PreviewViewLike {
  webContents: PreviewWebContentsLike;
  setBounds: (bounds: PreviewBounds) => void;
  setBorderRadius?: (radius: number) => void;
  setBackgroundColor?: (color: string) => void;
}

export interface PreviewWindowLike {
  isDestroyed: () => boolean;
  contentView: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    addChildView: (view: any) => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    removeChildView: (view: any) => void;
  };
}

export interface PreviewManagerDeps {
  db: LaunchdeckDatabase;
  assets: AssetStore;
  getWindow: () => PreviewWindowLike | null;
  notifyProjectsChanged: () => void;
  createView?: (options: {
    webPreferences: {
      sandbox: true;
      contextIsolation: true;
      nodeIntegration: false;
      partition: 'persist:launchdeck-preview';
    };
  }) => PreviewViewLike;
  openExternal?: (url: string) => Promise<void> | void;
  probeUrl?: (url: string) => Promise<boolean>;
  readinessTimeoutMs?: number;
  readinessIntervalMs?: number;
}

function normalizeUrlForCompare(raw: string): string {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname === '127.0.0.1' || parsed.hostname === '0.0.0.0' || parsed.hostname === '[::1]'
      ? 'localhost'
      : parsed.hostname.toLowerCase();
    const port = parsed.port ? `:${parsed.port}` : '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${host}${port}${pathname}${parsed.search}`;
  } catch {
    return raw.trim().replace(/\/+$/, '');
  }
}

function isLocalhostUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    const h = parsed.hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

function sanitizeBounds(bounds: PreviewBounds): PreviewBounds {
  return {
    x: Math.max(0, Math.round(bounds.x)),
    y: Math.max(0, Math.round(bounds.y)),
    width: Math.max(0, Math.round(bounds.width)),
    height: Math.max(0, Math.round(bounds.height))
  };
}

async function defaultProbeUrl(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 600);
  try {
    await fetch(url, { method: 'GET', signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export class PreviewManager {
  private readonly deps: PreviewManagerDeps;
  private view: PreviewViewLike | null = null;
  private attached = false;
  private suspended = false;
  private activeProjectId: string | null = null;
  private activeUrl: string | null = null;
  private lastBounds: PreviewBounds = { x: 0, y: 0, width: 0, height: 0 };
  private openSeq = 0;

  constructor(deps: PreviewManagerDeps) {
    this.deps = deps;
  }

  getActiveState(): {
    active: boolean;
    projectId: string | null;
    url: string | null;
    suspended: boolean;
    attached: boolean;
  } {
    return {
      active: Boolean(this.view),
      projectId: this.activeProjectId,
      url: this.activeUrl,
      suspended: this.suspended,
      attached: this.attached
    };
  }

  private async waitForLocalhostReady(url: string, seq: number): Promise<boolean> {
    if (!isLocalhostUrl(url)) return true;
    const probe = this.deps.probeUrl ?? defaultProbeUrl;
    const timeoutMs = this.deps.readinessTimeoutMs ?? 12_000;
    const intervalMs = this.deps.readinessIntervalMs ?? 400;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (seq !== this.openSeq) return false;
      const ready = await probe(url);
      if (ready) return true;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    return false;
  }

  async open(
    projectId: string,
    url: string,
    bounds: PreviewBounds
  ): Promise<{ ok: boolean; url: string; error?: string }> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { ok: false, url, error: 'Invalid preview URL.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, url, error: 'Only http(s) URLs are supported in Live Preview.' };
    }

    const seq = ++this.openSeq;
    const canReuseView =
      Boolean(this.view) &&
      this.activeProjectId === projectId &&
      !this.view!.webContents.isDestroyed?.();

    if (!canReuseView) {
      // Strict single-instance enforcement across projects: tear down prior view first
      this.destroyInternal();
    } else if (isLocalhostUrl(url) && this.attached) {
      // Briefly hide existing view while probing localhost so Chromium error page never flashes
      const hostWin = this.deps.getWindow();
      if (hostWin && !hostWin.isDestroyed()) {
        try {
          hostWin.contentView.removeChildView(this.view);
        } catch {
          // Ignore
        }
        this.attached = false;
      }
    }

    const ready = await this.waitForLocalhostReady(url, seq);
    if (seq !== this.openSeq) {
      return { ok: false, url, error: 'Preview request superseded.' };
    }
    if (!ready) {
      return { ok: false, url, error: `Local server did not respond at ${url}.` };
    }

    const win = this.deps.getWindow();
    if (!win || win.isDestroyed()) {
      return { ok: false, url, error: 'Main window is not available.' };
    }

    let view: PreviewViewLike;
    if (canReuseView && this.view && !this.view.webContents.isDestroyed?.()) {
      view = this.view;
    } else {
      const createView =
        this.deps.createView ??
        ((opts) => new WebContentsView(opts) as unknown as PreviewViewLike);

      view = createView({
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          partition: 'persist:launchdeck-preview'
        }
      });

      const openExternal = this.deps.openExternal ?? ((target: string) => shell.openExternal(target));
      view.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
        try {
          const targetParsed = new URL(targetUrl);
          if (targetParsed.protocol === 'http:' || targetParsed.protocol === 'https:') {
            void openExternal(targetUrl);
          }
        } catch {
          // Ignore invalid popup URLs
        }
        return { action: 'deny' };
      });
      view.webContents.on?.('will-navigate', (event: { preventDefault?: () => void }, targetUrl: string) => {
        try {
          const navParsed = new URL(targetUrl);
          if (navParsed.protocol !== 'http:' && navParsed.protocol !== 'https:') {
            event.preventDefault?.();
          }
        } catch {
          event.preventDefault?.();
        }
      });
      view.setBackgroundColor?.('#111113');
      view.setBorderRadius?.(10);

      // Native right-click context menu inside Live Preview
      view.webContents.on?.('context-menu', (_event: unknown, params: PreviewContextMenuParams) => {
        const wc = view.webContents;
        const currentUrl = wc.getURL?.() || this.activeUrl || url;
        const template: MenuItemConstructorOptions[] = [];

        if (wc.navigationHistory) {
          template.push(
            {
              label: 'Back',
              enabled: wc.navigationHistory.canGoBack(),
              click: () => wc.navigationHistory?.goBack()
            },
            {
              label: 'Forward',
              enabled: wc.navigationHistory.canGoForward(),
              click: () => wc.navigationHistory?.goForward()
            }
          );
        }

        template.push(
          {
            label: 'Reload',
            click: () => wc.reload()
          },
          {
            label: 'Hard Reload',
            click: () => (wc.reloadIgnoringCache ? wc.reloadIgnoringCache() : wc.reload())
          },
          { type: 'separator' }
        );

        if (params.isEditable) {
          template.push(
            { label: 'Cut', click: () => wc.cut?.() },
            { label: 'Copy', click: () => wc.copy?.() },
            { label: 'Paste', click: () => wc.paste?.() },
            { label: 'Select All', click: () => wc.selectAll?.() },
            { type: 'separator' }
          );
        } else if (params.selectionText && params.selectionText.trim().length > 0) {
          template.push(
            { label: 'Copy', click: () => wc.copy?.() },
            { type: 'separator' }
          );
        }

        if (params.linkURL) {
          template.push(
            {
              label: 'Open Link in Browser',
              click: () => void openExternal(params.linkURL!)
            },
            {
              label: 'Copy Link Address',
              click: () => clipboard.writeText(params.linkURL!)
            },
            { type: 'separator' }
          );
        }

        template.push(
          {
            label: 'Copy Page URL',
            click: () => clipboard.writeText(currentUrl)
          },
          {
            label: 'Open in External Browser',
            click: () => void openExternal(currentUrl)
          },
          {
            label: 'Snap Cover Artwork',
            click: () => {
              if (this.activeProjectId) {
                void this.captureCover(this.activeProjectId).catch(() => {});
              }
            }
          },
          { type: 'separator' },
          {
            label: 'Inspect Element',
            click: () => wc.inspectElement?.(params.x, params.y)
          }
        );

        const menu = Menu.buildFromTemplate(template);
        const hostWin = this.deps.getWindow() as BrowserWindow | null;
        menu.popup({ window: hostWin ?? undefined });
      });

      this.view = view;
    }

    this.activeProjectId = projectId;
    this.activeUrl = url;
    this.lastBounds = sanitizeBounds(bounds);

    if (!this.suspended) {
      if (!this.attached) {
        win.contentView.addChildView(view);
        this.attached = true;
      }
      view.setBounds(this.lastBounds);
    }

    try {
      await view.webContents.loadURL(url);
      return { ok: true, url };
    } catch (err) {
      // Ignore ERR_ABORTED if superseded during navigation
      if (seq !== this.openSeq) {
        return { ok: false, url, error: 'Preview navigation cancelled.' };
      }
      return {
        ok: false,
        url,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  setBounds(bounds: PreviewBounds): void {
    this.lastBounds = sanitizeBounds(bounds);
    if (this.view && this.attached && !this.suspended) {
      this.view.setBounds(this.lastBounds);
    }
  }

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (!this.view) return;
    const win = this.deps.getWindow();
    if (!win || win.isDestroyed()) {
      this.attached = false;
      return;
    }

    if (suspended) {
      if (this.attached) {
        try {
          win.contentView.removeChildView(this.view);
        } catch {
          // Ignore if already detached
        }
        this.attached = false;
      }
    } else {
      if (!this.attached) {
        win.contentView.addChildView(this.view);
        this.attached = true;
      }
      this.view.setBounds(this.lastBounds);
    }
  }

  reload(): void {
    if (!this.view) return;
    if (this.view.webContents.isDestroyed?.()) return;
    this.view.webContents.reload();
  }

  openDevTools(): void {
    if (!this.view) return;
    if (this.view.webContents.isDestroyed?.()) return;
    this.view.webContents.openDevTools?.({ mode: 'detach' });
  }

  /**
   * If the requested URL matches the currently loaded live preview,
   * capture directly from the active WebContentsView instead of spawning an extra window.
   */
  async captureMatchingUrl(url: string): Promise<Buffer | null> {
    if (!this.view || !this.activeUrl) return null;
    if (this.view.webContents.isDestroyed?.()) return null;

    const currentUrl = this.view.webContents.getURL?.() || this.activeUrl;
    const targetNorm = normalizeUrlForCompare(url);
    if (
      normalizeUrlForCompare(this.activeUrl) !== targetNorm &&
      normalizeUrlForCompare(currentUrl) !== targetNorm
    ) {
      return null;
    }

    const img = await this.view.webContents.capturePage();
    return img.toPNG();
  }

  async captureCover(projectId: string): Promise<Project> {
    if (!this.view || this.view.webContents.isDestroyed?.()) {
      throw new Error('No active live preview to capture.');
    }
    const project = this.deps.db.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    const img = await this.view.webContents.capturePage();
    const pngBuffer = img.toPNG();
    const savedName = this.deps.assets.saveBuffer(pngBuffer, '.png', 'shot');

    const oldCover = project.coverImage;
    const oldHero = project.heroImage;
    const updated = this.deps.db.updateProject(projectId, {
      coverImage: savedName,
      heroImage: savedName
    });

    if (oldCover && oldCover !== savedName) {
      this.deps.assets.deleteAsset(oldCover);
    }
    if (oldHero && oldHero !== oldCover && oldHero !== savedName) {
      this.deps.assets.deleteAsset(oldHero);
    }

    this.deps.notifyProjectsChanged();
    return updated;
  }

  destroy(): void {
    this.openSeq++;
    this.destroyInternal();
  }

  private destroyInternal(): void {
    const view = this.view;
    this.view = null;
    this.activeProjectId = null;
    this.activeUrl = null;

    if (!view) {
      this.attached = false;
      return;
    }

    const win = this.deps.getWindow();
    if (this.attached && win && !win.isDestroyed()) {
      try {
        win.contentView.removeChildView(view);
      } catch {
        // Ignore teardown errors when window is closing
      }
    }
    this.attached = false;

    try {
      if (!view.webContents.isDestroyed?.()) {
        if (typeof view.webContents.destroy === 'function') {
          view.webContents.destroy();
        } else {
          view.webContents.close?.();
        }
      }
    } catch {
      // Ignore already-destroyed webContents
    }
  }
}

export type MainBrowserWindow = BrowserWindow;
