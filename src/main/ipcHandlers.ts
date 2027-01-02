import fs from 'fs';
import { dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import type {
  AgentDispatchMode,
  AppSettings,
  AppSettingsUpdate,
  CreateProjectInput,
  CreatePromptInput,
  LockableProjectField,
  McpServerConfig,
  PreviewBounds,
  SecondaryAction,
  UpdateProjectInput,
  UpdatePromptInput
} from '../shared/types';
import type { AgentBridgeService } from './services/agentBridge';
import type { AntigravityDiscoveryService } from './services/antigravityDiscovery';
import type { AssetStore } from './services/assetStore';
import type { LaunchdeckDatabase } from './services/database';
import {
  checkEnvStatusForFolder,
  createEnvFromExampleForFolder,
  detectProjectInFolder
} from './services/detector';
import { listExternalTools, openTargetInTool } from './services/externalTools';
import { getGitStatusForFolder } from './services/gitService';
import { buildMcpClientSnippet, type LaunchdeckMcpServer } from './services/mcpServer';
import type { PreviewManager } from './services/previewManager';
import { killWindowsPortProcess, type ProcessManager } from './services/processManager';
import type { FolderScanner } from './services/scanner';
import type { LiveAgentSessionService } from './services/liveAgentSession';
import type { ReleaseNotesService } from './services/releaseNotes';
import { captureWebScreenshot, fetchUrlMetadata } from './services/screenshotService';
import type { UpdaterService } from './services/updater';

export interface IpcDeps {
  db: LaunchdeckDatabase;
  assets: AssetStore;
  scanner: FolderScanner;
  processManager: ProcessManager;
  previewManager: PreviewManager;
  antigravityDiscovery: AntigravityDiscoveryService;
  agentBridge: AgentBridgeService;
  liveAgentSession: LiveAgentSessionService;
  releaseNotes: ReleaseNotesService;
  mcpServer: LaunchdeckMcpServer;
  updater: UpdaterService;
  setLaunchAtLogin: (enabled: boolean) => AppSettings;
  getWindow: () => BrowserWindow | null;
  notifyProjectsChanged: () => void;
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const {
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
    updater,
    setLaunchAtLogin,
    getWindow,
    notifyProjectsChanged
  } = deps;

  // ---- Projects ----
  ipcMain.handle('projects:list', (_e, includeHidden = false) => db.listProjects(includeHidden));

  ipcMain.handle('projects:create', (_e, input: CreateProjectInput) => {
    let coverImage = input.coverImage ?? null;
    let heroImage = input.heroImage ?? null;

    // If caller passed a local filesystem path for coverImage, copy it into AssetStore
    if (coverImage && fs.existsSync(coverImage)) {
      coverImage = assets.saveFromFile(coverImage, 'cover');
      if (!heroImage) heroImage = coverImage;
    }

    const created = db.createProject({ ...input, coverImage, heroImage });
    notifyProjectsChanged();
    return created;
  });

  ipcMain.handle('projects:update', (_e, id: string, input: UpdateProjectInput) => {
    const updated = db.updateProject(id, input);
    notifyProjectsChanged();
    return updated;
  });

  ipcMain.handle('projects:delete', async (_e, id: string) => {
    await processManager.stopProject(id);
    const existing = db.getProject(id);
    if (existing) {
      assets.deleteAsset(existing.coverImage);
      if (existing.heroImage && existing.heroImage !== existing.coverImage) {
        assets.deleteAsset(existing.heroImage);
      }
    }
    db.deleteProject(id);
    notifyProjectsChanged();
  });

  ipcMain.handle('projects:detectFolder', (_e, folderPath: string) => detectProjectInFolder(folderPath));

  ipcMain.handle('projects:fetchUrlMetadata', (_e, url: string) => fetchUrlMetadata(url));

  ipcMain.handle('project:markViewed', (_e, projectId: string) => {
    const updated = db.markProjectViewed(projectId);
    if (updated) notifyProjectsChanged();
    return updated;
  });

  ipcMain.handle('project:checkEnvStatus', (_e, projectId: string) => {
    const project = db.getProject(projectId);
    return checkEnvStatusForFolder(project?.rootPath ?? null);
  });

  ipcMain.handle('project:createEnvFromExample', async (_e, projectId: string) => {
    const project = db.getProject(projectId);
    const result = createEnvFromExampleForFolder(project?.rootPath ?? null);
    if (result.envPath) {
      const settings = db.getSettings();
      const tools = listExternalTools(settings);
      const preferredIde = tools.find(
        (t) => t.detected && t.commandOrPath && t.id !== 'terminal'
      );
      if (preferredIde) {
        try {
          openTargetInTool(preferredIde.id, result.envPath, settings);
        } catch {
          await shell.openPath(result.envPath);
        }
      } else {
        await shell.openPath(result.envPath);
      }
    }
    return result;
  });

  // ---- Prompts & Notes ----
  ipcMain.handle('prompts:list', (_e, projectId: string) => db.listPrompts(projectId));
  ipcMain.handle('prompts:create', (_e, input: CreatePromptInput) => db.createPrompt(input));
  ipcMain.handle('prompts:update', (_e, id: string, input: UpdatePromptInput) => db.updatePrompt(id, input));
  ipcMain.handle('prompts:delete', (_e, id: string) => db.deletePrompt(id));

  // ---- Collections ----
  ipcMain.handle('collections:list', () => db.listCollections());
  ipcMain.handle('collections:create', (_e, name: string, color: string) => db.createCollection(name, color));
  ipcMain.handle('collections:delete', (_e, id: string) => db.deleteCollection(id));
  ipcMain.handle('collections:setForProject', (_e, projectId: string, collectionIds: string[]) =>
    db.setProjectCollections(projectId, collectionIds)
  );

  // ---- Watched Folders ----
  ipcMain.handle('watched:list', () => db.listWatchedFolders());
  ipcMain.handle('watched:add', (_e, folderPath: string) => {
    const folder = db.addWatchedFolder(folderPath);
    scanner.watchFolder(folder);
    const addedCount = scanner.scanFolder(folder);
    return { folder, addedCount };
  });
  ipcMain.handle('watched:remove', async (_e, id: string) => {
    await scanner.unwatchFolder(id);
    db.removeWatchedFolder(id);
  });
  ipcMain.handle('watched:rescan', () => ({ addedCount: scanner.rescanAll() }));
  ipcMain.handle('scanner:getSuggestions', (_e, includeDismissed = false) => scanner.getSuggestions(includeDismissed));
  ipcMain.handle('scanner:addSuggestion', (_e, rootPath: string) => {
    const project = scanner.addSuggestion(rootPath);
    notifyProjectsChanged();
    return project;
  });
  ipcMain.handle('scanner:dismissSuggestion', (_e, rootPath: string, dismissed: boolean) => scanner.dismissSuggestion(rootPath, dismissed));

  // ---- Runtime / Processes ----
  ipcMain.handle('process:launch', async (_e, projectId: string, options?: { forceLocal?: boolean }) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');
    return processManager.launchProject(project, options);
  });

  ipcMain.handle('process:stop', (_e, projectId: string) => processManager.stopProject(projectId));

  ipcMain.handle('process:restart', async (_e, projectId: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');
    return processManager.restartProject(project);
  });

  ipcMain.handle('process:runSecondary', async (_e, projectId: string, action: SecondaryAction) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');
    await processManager.runSecondaryAction(project, action);
  });

  ipcMain.handle('process:getStates', () => processManager.getRunningStates());
  ipcMain.handle('process:getLogs', (_e, projectId: string) => processManager.getLogs(projectId));
  ipcMain.handle('process:clearLogs', (_e, projectId: string) => processManager.clearLogs(projectId));
  ipcMain.handle('process:killPort', (_e, port: number) => killWindowsPortProcess(port));
  ipcMain.handle('process:extractErrorTail', (_e, projectId: string, maxLines?: number) =>
    processManager.extractErrorTail(projectId, maxLines)
  );

  // ---- Opt-In Live Preview (WebContentsView) ----
  ipcMain.handle('preview:open', (_e, projectId: string, url: string, bounds: PreviewBounds) =>
    previewManager.open(projectId, url, bounds)
  );
  ipcMain.handle('preview:close', () => {
    previewManager.destroy();
  });
  ipcMain.handle('preview:setBounds', (_e, bounds: PreviewBounds) => {
    previewManager.setBounds(bounds);
  });
  ipcMain.handle('preview:setSuspended', (_e, suspended: boolean) => {
    previewManager.setSuspended(suspended);
  });
  ipcMain.handle('preview:reload', () => {
    previewManager.reload();
  });
  ipcMain.handle('preview:inspect', () => {
    previewManager.openDevTools();
  });
  ipcMain.handle('preview:captureCover', (_e, projectId: string) =>
    previewManager.captureCover(projectId)
  );

  // ---- Git ----
  ipcMain.handle('git:status', (_e, projectId: string) => {
    const project = db.getProject(projectId);
    return getGitStatusForFolder(project?.rootPath ?? null);
  });

  // ---- Cover Art & Screenshots ----
  ipcMain.handle('images:pickAndSave', async (_e, projectId: string, slot: 'cover' | 'hero') => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: `Select ${slot === 'cover' ? 'Cover' : 'Hero Banner'} Image`,
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return null;

    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');

    const savedName = assets.saveFromFile(res.filePaths[0], slot);
    if (!savedName) throw new Error('Could not save image');

    const update: UpdateProjectInput =
      slot === 'cover'
        ? { coverImage: savedName, heroImage: project.heroImage ?? savedName }
        : { heroImage: savedName, coverImage: project.coverImage ?? savedName };
    const updated = db.updateProject(projectId, update);
    notifyProjectsChanged();
    return updated;
  });

  ipcMain.handle('images:saveDataUrl', (_e, projectId: string, slot: 'cover' | 'hero', dataUrl: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');
    const savedName = assets.saveDataUrl(dataUrl, slot);
    const update: UpdateProjectInput =
      slot === 'cover'
        ? { coverImage: savedName, heroImage: project.heroImage ?? savedName }
        : { heroImage: savedName, coverImage: project.coverImage ?? savedName };
    const updated = db.updateProject(projectId, update);
    notifyProjectsChanged();
    return updated;
  });

  ipcMain.handle('images:saveFromUrl', async (_e, projectId: string, slot: 'cover' | 'hero', imageUrl: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');
    const savedName = await assets.saveFromRemoteUrl(imageUrl, slot);
    const update: UpdateProjectInput =
      slot === 'cover'
        ? { coverImage: savedName, heroImage: project.heroImage ?? savedName }
        : { heroImage: savedName, coverImage: project.coverImage ?? savedName };
    const updated = db.updateProject(projectId, update);
    notifyProjectsChanged();
    return updated;
  });

  ipcMain.handle('images:clear', (_e, projectId: string, slot: 'cover' | 'hero') => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');
    const current = slot === 'cover' ? project.coverImage : project.heroImage;
    const other = slot === 'cover' ? project.heroImage : project.coverImage;
    if (current && current !== other) {
      assets.deleteAsset(current);
    }
    const updated = db.updateProject(projectId, slot === 'cover' ? { coverImage: null } : { heroImage: null });
    notifyProjectsChanged();
    return updated;
  });

  ipcMain.handle('images:captureScreenshot', async (_e, projectId: string, targetUrl?: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found');

    const running = processManager.getRunningStates().find((r) => r.projectId === projectId);
    const urlToCapture = targetUrl || running?.detectedUrls[0] || project.url;
    if (!urlToCapture) {
      throw new Error('Start the project or set a URL before capturing a live screenshot.');
    }

    const oldHero = project.heroImage;
    const pngBuffer = await captureWebScreenshot(urlToCapture);
    const savedName = assets.saveBuffer(pngBuffer, '.png', 'shot');
    const updated = db.updateProject(projectId, {
      heroImage: savedName,
      coverImage: project.coverImage ?? savedName
    });
    if (oldHero && oldHero !== updated.heroImage && oldHero !== updated.coverImage) {
      assets.deleteAsset(oldHero);
    }
    notifyProjectsChanged();
    return updated;
  });

  // ---- External Tools & Native Dialogs ----
  ipcMain.handle('tools:list', () => listExternalTools(db.getSettings()));

  ipcMain.handle('tools:openIn', (_e, toolId: string, targetPath: string) => {
    openTargetInTool(toolId, targetPath, db.getSettings());
  });

  ipcMain.handle('tools:openFolder', async (_e, targetPath: string) => {
    await shell.openPath(targetPath);
  });

  ipcMain.handle('tools:openUrl', async (_e, url: string) => {
    await shell.openExternal(url);
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openDirectory']
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:pickExecutable', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openFile'],
      filters: [
        { name: 'Executables', extensions: ['exe', 'bat', 'cmd', 'lnk'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  // ---- Settings & Backup ----
  ipcMain.handle('settings:get', () => db.getSettings());
  ipcMain.handle('settings:update', (_e, partial: AppSettingsUpdate) => db.updateSettings(partial));
  ipcMain.handle('settings:setLaunchAtLogin', (_e, enabled: boolean) => setLaunchAtLogin(enabled));
  ipcMain.handle('sync:listEvents', (_e, limit = 50) => db.listAgentSyncEvents(limit));

  ipcMain.handle('backup:getJson', () => db.exportBackup());

  ipcMain.handle('backup:export', async () => {
    const win = getWindow();
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Export Launchdeck Backup',
      defaultPath: `launchdeck-backup-${stamp}.json`,
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return { savedPath: null };
    const payload = db.exportBackup();
    fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
    return { savedPath: res.filePath };
  });

  ipcMain.handle('backup:import', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Restore Launchdeck Backup',
      properties: ['openFile'],
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return { imported: false };
    const raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf-8'));
    const summary = db.importBackup(raw);
    await scanner.stopAll();
    scanner.startWatchingAll();
    await mcpServer.start(db.getSettings().mcpConfig);
    notifyProjectsChanged();
    return { imported: true, summary };
  });

  // ---- Agent Integration, Field Locks & Local MCP ----
  ipcMain.handle('agent:discoverWorkspaces', () => {
    const result = antigravityDiscovery.scan();
    if (result.discoveredCount > 0) {
      notifyProjectsChanged();
    }
    return result;
  });

  ipcMain.handle(
    'agent:dispatchPrompt',
    (_e, projectId: string, promptId: string, mode: AgentDispatchMode, targetAgent?: string, liveOptions?: { model?: string; effort?: 'low' | 'medium' | 'high'; preferSingleAgentHint?: boolean }) =>
      agentBridge.dispatchPrompt(projectId, promptId, mode, targetAgent, liveOptions)
  );

  ipcMain.handle('agent:getAvailability', () => liveAgentSession.getAvailability());
  ipcMain.handle('agent:listConversations', (_e, projectId: string) =>
    liveAgentSession.listConversations(projectId)
  );
  ipcMain.handle(
    'agent:createConversation',
    (_e, input: { projectId: string; title?: string; model?: string; mode?: string }) =>
      liveAgentSession.createConversation(input)
  );
  ipcMain.handle(
    'agent:updateConversation',
    (_e, conversationId: string, patch: { title?: string }) =>
      liveAgentSession.updateConversation(conversationId, patch)
  );
  ipcMain.handle('agent:deleteConversation', (_e, conversationId: string) =>
    liveAgentSession.deleteConversation(conversationId)
  );
  ipcMain.handle('agent:listMessages', (_e, conversationId: string) =>
    liveAgentSession.listMessages(conversationId)
  );
  ipcMain.handle(
    'agent:liveSend',
    (
      _e,
      input: {
        projectId: string;
        conversationId?: string;
        prompt: string;
        model?: string;
        effort?: 'low' | 'medium' | 'high';
        preferSingleAgentHint?: boolean;
      }
    ) => liveAgentSession.send(input.projectId, input.prompt, input)
  );
  ipcMain.handle('agent:liveStop', (_e, projectId: string) => liveAgentSession.stop(projectId));
  ipcMain.handle('agent:liveEnd', (_e, projectId: string) => liveAgentSession.end(projectId));
  ipcMain.handle('agent:liveEndAll', () => liveAgentSession.endAll());
  ipcMain.handle('agent:liveReset', (_e, projectId: string) => liveAgentSession.reset(projectId));
  ipcMain.handle('agent:getLiveState', (_e, projectId: string) => liveAgentSession.getState(projectId));
  ipcMain.handle('agent:getLiveStates', () => liveAgentSession.getActiveStates());
  ipcMain.handle('agent:getModels', () => liveAgentSession.getModels());
  ipcMain.handle('agent:getUsage', () => liveAgentSession.getUsage());
  ipcMain.handle('agent:runDraftsBatch', (_e, input: { projectId: string; model?: string; effort?: 'low' | 'medium' | 'high'; preferSingleAgentHint?: boolean }) =>
    agentBridge.runDraftsBatch(input.projectId, input));
  ipcMain.handle('releases:getHistory', (_e, input?: { refresh?: boolean }) => releaseNotes.getHistory(Boolean(input?.refresh)));
  ipcMain.handle('releases:markSeen', (_e, version: string) => releaseNotes.markSeen(version));

  ipcMain.handle(
    'project:toggleFieldLock',
    (_e, projectId: string, field: LockableProjectField, locked: boolean) => {
      const updated = db.toggleProjectFieldLock(projectId, field, locked);
      notifyProjectsChanged();
      return updated;
    }
  );

  ipcMain.handle('mcp:getStatus', () => mcpServer.getStatus());

  ipcMain.handle(
    'mcp:updateConfig',
    (_e, partial: Partial<McpServerConfig>, regenerateToken = false) =>
      mcpServer.reconfigure(partial, regenerateToken)
  );

  ipcMain.handle('mcp:getClientSnippet', () => buildMcpClientSnippet(mcpServer.getStatus()));

  // ---- Auto-Updater ----
  ipcMain.handle('updater:getVersion', () => updater.getVersion());
  ipcMain.handle('updater:getStatus', () => updater.getStatus());
  ipcMain.handle('updater:check', () => updater.checkForUpdates());
  ipcMain.handle('updater:download', () => updater.downloadUpdate());
  ipcMain.handle('updater:install', () => updater.quitAndInstall());
}
