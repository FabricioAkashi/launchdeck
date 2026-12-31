import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, clipboard, shell } from 'electron';
import { registerIpcHandlers } from './ipcHandlers';
import { AgentBridgeService } from './services/agentBridge';
import { AntigravityDiscoveryService } from './services/antigravityDiscovery';
import { AssetStore, registerAssetSchemePrivileges } from './services/assetStore';
import { LaunchdeckDatabase } from './services/database';
import { ManifestSyncService } from './services/manifestSync';
import { LaunchdeckMcpServer } from './services/mcpServer';
import { ProcessManager } from './services/processManager';
import { FolderScanner } from './services/scanner';
import { captureWebScreenshot } from './services/screenshotService';
import { TrayManager } from './services/tray';
import { UpdaterService } from './services/updater';

// Must be called BEFORE app.whenReady()
registerAssetSchemePrivileges();

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
let db: LaunchdeckDatabase | null = null;
let processManager: ProcessManager | null = null;
let scanner: FolderScanner | null = null;
let mcpServer: LaunchdeckMcpServer | null = null;
let updaterService: UpdaterService | null = null;
let trayManager: TrayManager | null = null;

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'icon.png'),
    path.join(process.resourcesPath, 'resources', 'icon.png'),
    path.join(app.getAppPath(), 'resources', 'icon.png'),
    path.resolve(__dirname, '../../resources/icon.png')
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function sendToRenderer(channel: string, ...args: unknown[]): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
}

function showMainWindow(projectId?: string | null): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (projectId !== undefined) {
    sendToRenderer('tray:navigate', projectId);
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#0B0E13',
    icon: resolveAppIcon(),
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#10141B',
      symbolColor: '#94A3B8',
      height: 44
    },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    const minimizeToTray = db?.getSettings().minimizeToTray ?? true;
    if (minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow(null);
  });
}

app.whenReady().then(async () => {
  const userDataDir = path.join(app.getPath('appData'), 'Launchdeck');
  fs.mkdirSync(userDataDir, { recursive: true });

  const assets = new AssetStore(userDataDir);
  assets.registerProtocolHandler();

  db = await LaunchdeckDatabase.open(path.join(userDataDir, 'launchdeck.db'));

  const refreshTrayAndNotifyProjects = () => {
    sendToRenderer('projects:changed');
    if (trayManager && processManager && db) {
      trayManager.updateMenu(processManager.getRunningStates(), db.listProjects(true));
    }
  };

  processManager = new ProcessManager(db, {
    onStateChange: (states) => {
      sendToRenderer('process:state', states);
      if (trayManager && db) {
        trayManager.updateMenu(states, db.listProjects(true));
      }
    },
    onLogs: (entries) => {
      sendToRenderer('process:logs', entries);
    },
    onOpenExternalUrl: (url) => {
      void shell.openExternal(url);
    },
    onProjectsChanged: refreshTrayAndNotifyProjects
  });

  const antigravityDiscovery = new AntigravityDiscoveryService(db, assets);
  const manifestSync = new ManifestSyncService(db, assets, refreshTrayAndNotifyProjects);
  const agentBridge = new AgentBridgeService({
    db,
    processManager,
    writeClipboard: (text) => clipboard.writeText(text),
    notifyProjectsChanged: refreshTrayAndNotifyProjects
  });

  mcpServer = new LaunchdeckMcpServer({
    db,
    assets,
    processManager,
    captureScreenshot: captureWebScreenshot,
    notifyProjectsChanged: refreshTrayAndNotifyProjects
  });
  await mcpServer.start();

  scanner = new FolderScanner(db, assets, refreshTrayAndNotifyProjects, {
    manifestSync,
    antigravityDiscovery
  });

  trayManager = new TrayManager({
    onShowWindow: (projectId) => showMainWindow(projectId),
    onOpenUrl: (url) => void shell.openExternal(url),
    onStopProject: (projectId) => void processManager?.stopProject(projectId),
    onStopAll: () => void processManager?.stopAll(),
    onInstallUpdate: () => void updaterService?.quitAndInstall(),
    onQuit: () => {
      isQuitting = true;
      app.quit();
    }
  });
  trayManager.init();

  updaterService = new UpdaterService({
    prepareForInstall: async () => {
      isQuitting = true;
      await Promise.all([
        processManager?.stopAll(),
        scanner?.stopAll(),
        mcpServer?.stop()
      ]);
      db?.close();
      trayManager?.destroy();
    }
  });

  registerIpcHandlers({
    db,
    assets,
    scanner,
    processManager,
    antigravityDiscovery,
    agentBridge,
    mcpServer,
    updater: updaterService,
    getWindow: () => mainWindow,
    notifyProjectsChanged: refreshTrayAndNotifyProjects
  });

  createWindow();

  updaterService.init((status) => {
    sendToRenderer('updater:status', status);
    if (status.state === 'downloaded') {
      trayManager?.setReadyUpdateVersion(status.version);
    }
  });

  // Start watching and run an initial lightweight scan in background
  scanner.startWatchingAll();
  scanner.rescanAll();
});

app.on('before-quit', async (event) => {
  updaterService?.dispose();
  if (!isQuitting) {
    isQuitting = true;
  }
  const needsAsyncCleanup =
    (processManager?.getRunningStates().length ?? 0) > 0 || Boolean(mcpServer?.getStatus().running);
  if (needsAsyncCleanup) {
    event.preventDefault();
    try {
      await Promise.all([
        processManager?.stopAll(),
        scanner?.stopAll(),
        mcpServer?.stop()
      ]);
      db?.close();
      trayManager?.destroy();
    } finally {
      app.exit(0);
    }
  } else {
    void scanner?.stopAll();
    db?.close();
    trayManager?.destroy();
  }
});

app.on('window-all-closed', () => {
  if (isQuitting) return;
  const minimizeToTray = db?.getSettings().minimizeToTray ?? true;
  if (!minimizeToTray && process.platform !== 'darwin') {
    app.quit();
  }
});
