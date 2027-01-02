import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, Menu, shell } from 'electron';
import { registerIpcHandlers } from './ipcHandlers';
import { AgentBridgeService } from './services/agentBridge';
import { LiveAgentSessionService } from './services/liveAgentSession';
import { AntigravityDiscoveryService } from './services/antigravityDiscovery';
import { AssetStore, registerAssetSchemePrivileges } from './services/assetStore';
import { LaunchdeckDatabase } from './services/database';
import { ManifestSyncService } from './services/manifestSync';
import { LaunchdeckMcpServer } from './services/mcpServer';
import { PreviewManager } from './services/previewManager';
import { ProcessManager } from './services/processManager';
import { ReleaseNotesService } from './services/releaseNotes';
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
let previewManager: PreviewManager | null = null;
let scanner: FolderScanner | null = null;
let mcpServer: LaunchdeckMcpServer | null = null;
let updaterService: UpdaterService | null = null;
let trayManager: TrayManager | null = null;
let liveAgentSession: LiveAgentSessionService | null = null;
let lowMemoryTrayTimer: NodeJS.Timeout | null = null;

function clearLowMemoryTrayTimer(): void {
  if (lowMemoryTrayTimer) {
    clearTimeout(lowMemoryTrayTimer);
    lowMemoryTrayTimer = null;
  }
}

function scheduleLowMemoryTrayDestroy(): void {
  clearLowMemoryTrayTimer();
  const enabled = db?.getSettings().lowMemoryTrayMode ?? false;
  if (!enabled) return;
  lowMemoryTrayTimer = setTimeout(() => {
    lowMemoryTrayTimer = null;
    if (isQuitting) return;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      previewManager?.destroy();
      mainWindow.destroy();
      mainWindow = null;
    }
  }, 60_000);
}

function applyLaunchAtLoginSetting(enabled: boolean) {
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
      args: ['--hidden']
    });
  }
  return db!.updateSettings({ launchAtLogin: enabled });
}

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

function revealWindow(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  // On Windows, the very first ShowWindow() call can honor a parent process's SW_HIDE
  // STARTUPINFO flag; calling show() twice ensures the window always opens visibly.
  win.show();
  if (!win.isVisible()) {
    win.show();
  }
  win.moveTop();
  win.focus();
  setTimeout(() => {
    if (!win.isDestroyed()) {
      if (!win.isVisible()) win.show();
      win.moveTop();
      win.focus();
    }
  }, 80);
}

function showMainWindow(projectId?: string | null): void {
  clearLowMemoryTrayTimer();
  const hadWindow = Boolean(mainWindow && !mainWindow.isDestroyed());
  if (!hadWindow) {
    createWindow();
  }
  if (!mainWindow) return;
  revealWindow(mainWindow);
  if (projectId !== undefined) {
    if (hadWindow) {
      sendToRenderer('tray:navigate', projectId);
    } else {
      mainWindow.webContents.once('did-finish-load', () => {
        sendToRenderer('tray:navigate', projectId);
      });
    }
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#111113',
    icon: resolveAppIcon(),
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#111113',
      symbolColor: '#9297A3',
      height: 44
    },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.once('ready-to-show', () => {
    revealWindow(mainWindow);
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      revealWindow(mainWindow);
    }
  });

  mainWindow.on('show', () => {
    clearLowMemoryTrayTimer();
  });

  mainWindow.on('close', (event) => {
    if (isQuitting) {
      previewManager?.destroy();
      return;
    }
    const minimizeToTray = db?.getSettings().minimizeToTray ?? true;
    if (minimizeToTray) {
      event.preventDefault();
      previewManager?.destroy();
      mainWindow?.hide();
      scheduleLowMemoryTrayDestroy();
    } else {
      previewManager?.destroy();
    }
  });

  mainWindow.on('closed', () => {
    previewManager?.destroy();
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  // Native right-click edit menu for text inputs and highlighted text in the renderer
  mainWindow.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable && !params.selectionText.trim()) return;
    const template: Electron.MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      template.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText.trim()) {
      template.push({ role: 'copy' });
    }
    if (template.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      Menu.buildFromTemplate(template).popup({ window: mainWindow });
    }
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
  liveAgentSession = new LiveAgentSessionService({
    db,
    onState: (state) => sendToRenderer('agent:liveState', state),
    onDelta: (projectId, delta, conversationId, messageId) =>
      sendToRenderer('agent:liveDelta', projectId, delta, conversationId, messageId),
    onConversationUpdated: (conversation) =>
      sendToRenderer('agent:conversationUpdated', conversation),
    onMessageUpdated: (message) => sendToRenderer('agent:messageUpdated', message)
  });
  const agentBridge = new AgentBridgeService({
    db,
    processManager,
    notifyProjectsChanged: refreshTrayAndNotifyProjects,
    liveAgentSession
  });

  previewManager = new PreviewManager({
    db,
    assets,
    getWindow: () => mainWindow,
    notifyProjectsChanged: refreshTrayAndNotifyProjects
  });

  mcpServer = new LaunchdeckMcpServer({
    db,
    assets,
    processManager,
    captureScreenshot: captureWebScreenshot,
    captureFromLivePreview: (url) => previewManager?.captureMatchingUrl(url) ?? Promise.resolve(null),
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
      clearLowMemoryTrayTimer();
      previewManager?.destroy();
      await Promise.all([
        processManager?.stopAll(),
        liveAgentSession?.stopAll(),
        scanner?.stopAll(),
        mcpServer?.stop()
      ]);
      db?.close();
      trayManager?.destroy();
    }
  });
  const releaseNotes = new ReleaseNotesService({ db, getVersion: () => updaterService?.getVersion() ?? app.getVersion() });

  registerIpcHandlers({
    db,
    assets,
    scanner,
    processManager,
    previewManager,
    antigravityDiscovery,
    agentBridge,
    liveAgentSession,
    releaseNotes,
    mcpServer,
    updater: updaterService,
    setLaunchAtLogin: applyLaunchAtLoginSetting,
    getWindow: () => mainWindow,
    notifyProjectsChanged: refreshTrayAndNotifyProjects
  });

  const openedAsHidden =
    process.argv.includes('--hidden') ||
    (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAsHidden);
  if (!openedAsHidden) {
    createWindow();
  }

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
  clearLowMemoryTrayTimer();
  previewManager?.destroy();
  updaterService?.dispose();
  if (!isQuitting) {
    isQuitting = true;
  }
  const needsAsyncCleanup =
    (processManager?.getRunningStates().length ?? 0) > 0 || Boolean(mcpServer?.getStatus().running) || Boolean(liveAgentSession?.hasActiveSessions());
  if (needsAsyncCleanup) {
    event.preventDefault();
    try {
      await Promise.allSettled([
        processManager?.stopAll(),
        liveAgentSession?.stopAll(),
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
