import fs from 'fs';
import path from 'path';
import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import type { Project, RunningProjectState } from '../../shared/types';

export interface TrayCallbacks {
  onShowWindow: (projectId?: string | null) => void;
  onOpenUrl: (url: string) => void;
  onStopProject: (projectId: string) => void;
  onStopAll: () => void;
  onInstallUpdate: () => void;
  onQuit: () => void;
}

function resolveResourcePath(filename: string): string {
  const candidates = [
    path.join(process.resourcesPath, 'app.asar.unpacked', 'resources', filename),
    path.join(process.resourcesPath, 'resources', filename),
    path.join(app.getAppPath(), 'resources', filename),
    path.resolve(__dirname, '../../resources', filename)
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[2];
}

export class TrayManager {
  private tray: Tray | null = null;
  private readonly callbacks: TrayCallbacks;
  private readyUpdateVersion: string | null = null;
  private lastStates: RunningProjectState[] = [];
  private lastProjects: Project[] = [];

  constructor(callbacks: TrayCallbacks) {
    this.callbacks = callbacks;
  }

  setReadyUpdateVersion(version: string | null): void {
    this.readyUpdateVersion = version;
    this.updateMenu(this.lastStates, this.lastProjects);
  }

  init(): void {
    const iconPath = resolveResourcePath('tray-icon.png');
    const icon = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath)
      : nativeImage.createEmpty();

    this.tray = new Tray(icon);
    this.tray.setToolTip('Launchdeck');
    this.tray.on('click', () => this.callbacks.onShowWindow(null));
    this.tray.on('double-click', () => this.callbacks.onShowWindow(null));
    this.updateMenu([], []);
  }

  updateMenu(states: RunningProjectState[], projects: Project[]): void {
    this.lastStates = states;
    this.lastProjects = projects;
    if (!this.tray) return;

    const projectMap = new Map(projects.map((p) => [p.id, p]));
    const items: MenuItemConstructorOptions[] = [];

    if (this.readyUpdateVersion) {
      items.push(
        {
          label: `Restart & Update to v${this.readyUpdateVersion}`,
          click: () => this.callbacks.onInstallUpdate()
        },
        { type: 'separator' }
      );
    }

    items.push(
      {
        label: 'Open Launchdeck',
        click: () => this.callbacks.onShowWindow(null)
      },
      { type: 'separator' }
    );

    if (states.length === 0) {
      items.push({ label: 'No projects running', enabled: false });
    } else {
      items.push({ label: `Running (${states.length})`, enabled: false });
      for (const state of states) {
        const proj = projectMap.get(state.projectId);
        const name = proj?.name ?? state.projectId;
        const submenu: MenuItemConstructorOptions[] = [
          {
            label: 'Open in Launchdeck',
            click: () => this.callbacks.onShowWindow(state.projectId)
          }
        ];
        if (state.detectedUrls.length > 0) {
          submenu.push({
            label: `Open Browser (${state.detectedUrls[0]})`,
            click: () => this.callbacks.onOpenUrl(state.detectedUrls[0])
          });
        }
        submenu.push({
          label: 'Stop Project',
          click: () => this.callbacks.onStopProject(state.projectId)
        });
        items.push({ label: name, submenu });
      }
      items.push({ type: 'separator' });
      items.push({
        label: 'Stop All Running',
        click: () => this.callbacks.onStopAll()
      });
    }

    items.push(
      { type: 'separator' },
      {
        label: 'Quit Launchdeck',
        click: () => this.callbacks.onQuit()
      }
    );

    const baseTip = states.length > 0 ? `Launchdeck — ${states.length} running` : 'Launchdeck';
    this.tray.setToolTip(
      this.readyUpdateVersion ? `${baseTip} (Update v${this.readyUpdateVersion} ready)` : baseTip
    );
    this.tray.setContextMenu(Menu.buildFromTemplate(items));
  }

  destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
