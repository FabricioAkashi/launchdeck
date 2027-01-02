import { contextBridge, ipcRenderer } from 'electron';
import type { LaunchdeckAPI } from '../shared/ipc';
import type {
  AgentConversation,
  AgentMessage,
  LiveAgentState,
  ProcessLogEntry,
  RunningProjectState,
  UpdateStatus
} from '../shared/types';

const api: LaunchdeckAPI = {
  // Projects
  listProjects: (includeHidden) => ipcRenderer.invoke('projects:list', includeHidden),
  createProject: (input) => ipcRenderer.invoke('projects:create', input),
  updateProject: (id, input) => ipcRenderer.invoke('projects:update', id, input),
  deleteProject: (id) => ipcRenderer.invoke('projects:delete', id),
  detectFolder: (folderPath) => ipcRenderer.invoke('projects:detectFolder', folderPath),
  fetchUrlMetadata: (url) => ipcRenderer.invoke('projects:fetchUrlMetadata', url),
  markProjectViewed: (projectId) => ipcRenderer.invoke('project:markViewed', projectId),
  checkEnvStatus: (projectId) => ipcRenderer.invoke('project:checkEnvStatus', projectId),
  createEnvFromExample: (projectId) => ipcRenderer.invoke('project:createEnvFromExample', projectId),

  // Prompts
  listPrompts: (projectId) => ipcRenderer.invoke('prompts:list', projectId),
  createPrompt: (input) => ipcRenderer.invoke('prompts:create', input),
  updatePrompt: (id, input) => ipcRenderer.invoke('prompts:update', id, input),
  deletePrompt: (id) => ipcRenderer.invoke('prompts:delete', id),

  // Collections
  listCollections: () => ipcRenderer.invoke('collections:list'),
  createCollection: (name, color) => ipcRenderer.invoke('collections:create', name, color),
  deleteCollection: (id) => ipcRenderer.invoke('collections:delete', id),
  setProjectCollections: (projectId, collectionIds) =>
    ipcRenderer.invoke('collections:setForProject', projectId, collectionIds),

  // Watched Folders
  listWatchedFolders: () => ipcRenderer.invoke('watched:list'),
  addWatchedFolder: (folderPath) => ipcRenderer.invoke('watched:add', folderPath),
  removeWatchedFolder: (id) => ipcRenderer.invoke('watched:remove', id),
  rescanWatchedFolders: () => ipcRenderer.invoke('watched:rescan'),
  getProjectSuggestions: (includeDismissed) => ipcRenderer.invoke('scanner:getSuggestions', includeDismissed),
  addProjectSuggestion: (rootPath) => ipcRenderer.invoke('scanner:addSuggestion', rootPath),
  dismissProjectSuggestion: (rootPath, dismissed) => ipcRenderer.invoke('scanner:dismissSuggestion', rootPath, dismissed),

  // Processes
  launchProject: (projectId, options) => ipcRenderer.invoke('process:launch', projectId, options),
  stopProject: (projectId) => ipcRenderer.invoke('process:stop', projectId),
  restartProject: (projectId) => ipcRenderer.invoke('process:restart', projectId),
  runSecondaryAction: (projectId, action) => ipcRenderer.invoke('process:runSecondary', projectId, action),
  getRunningStates: () => ipcRenderer.invoke('process:getStates'),
  getProjectLogs: (projectId) => ipcRenderer.invoke('process:getLogs', projectId),
  clearProjectLogs: (projectId) => ipcRenderer.invoke('process:clearLogs', projectId),
  killPortProcess: (port) => ipcRenderer.invoke('process:killPort', port),
  extractErrorTail: (projectId, maxLines) => ipcRenderer.invoke('process:extractErrorTail', projectId, maxLines),

  // Live Preview
  openPreview: (projectId, url, bounds) => ipcRenderer.invoke('preview:open', projectId, url, bounds),
  closePreview: () => ipcRenderer.invoke('preview:close'),
  setPreviewBounds: (bounds) => ipcRenderer.invoke('preview:setBounds', bounds),
  setPreviewSuspended: (suspended) => ipcRenderer.invoke('preview:setSuspended', suspended),
  reloadPreview: () => ipcRenderer.invoke('preview:reload'),
  inspectPreview: () => ipcRenderer.invoke('preview:inspect'),
  capturePreviewCover: (projectId) => ipcRenderer.invoke('preview:captureCover', projectId),

  // Git
  getGitStatus: (projectId) => ipcRenderer.invoke('git:status', projectId),

  // Images & Screenshots
  pickAndSaveImage: (projectId, slot) => ipcRenderer.invoke('images:pickAndSave', projectId, slot),
  saveImageDataUrl: (projectId, slot, dataUrl) =>
    ipcRenderer.invoke('images:saveDataUrl', projectId, slot, dataUrl),
  saveImageFromUrl: (projectId, slot, imageUrl) =>
    ipcRenderer.invoke('images:saveFromUrl', projectId, slot, imageUrl),
  clearProjectImage: (projectId, slot) => ipcRenderer.invoke('images:clear', projectId, slot),
  captureLiveScreenshot: (projectId, targetUrl) =>
    ipcRenderer.invoke('images:captureScreenshot', projectId, targetUrl),

  // External tools & dialogs
  listExternalTools: () => ipcRenderer.invoke('tools:list'),
  openInTool: (toolId, targetPath) => ipcRenderer.invoke('tools:openIn', toolId, targetPath),
  openFolder: (targetPath) => ipcRenderer.invoke('tools:openFolder', targetPath),
  openUrl: (url) => ipcRenderer.invoke('tools:openUrl', url),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  pickExecutable: () => ipcRenderer.invoke('dialog:pickExecutable'),

  // Settings & backup
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (settings) => ipcRenderer.invoke('settings:update', settings),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke('settings:setLaunchAtLogin', enabled),
  listAgentSyncEvents: (limit) => ipcRenderer.invoke('sync:listEvents', limit),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  getBackupJson: () => ipcRenderer.invoke('backup:getJson'),

  // Agent integration, field locks & local MCP
  discoverAntigravityWorkspaces: () => ipcRenderer.invoke('agent:discoverWorkspaces'),
  dispatchPrompt: (projectId, promptId, mode, targetAgent, liveOptions) =>
    ipcRenderer.invoke('agent:dispatchPrompt', projectId, promptId, mode, targetAgent, liveOptions),
  getAgentAvailability: () => ipcRenderer.invoke('agent:getAvailability'),
  listAgentConversations: (projectId) => ipcRenderer.invoke('agent:listConversations', projectId),
  createAgentConversation: (input) => ipcRenderer.invoke('agent:createConversation', input),
  updateAgentConversation: (conversationId, patch) =>
    ipcRenderer.invoke('agent:updateConversation', conversationId, patch),
  deleteAgentConversation: (conversationId) =>
    ipcRenderer.invoke('agent:deleteConversation', conversationId),
  listAgentMessages: (conversationId) => ipcRenderer.invoke('agent:listMessages', conversationId),
  sendLiveAgentPrompt: (input) => ipcRenderer.invoke('agent:liveSend', input),
  stopLiveAgent: (projectId) => ipcRenderer.invoke('agent:liveStop', projectId),
  endLiveAgentSession: (projectId) => ipcRenderer.invoke('agent:liveEnd', projectId),
  endAllLiveAgentSessions: () => ipcRenderer.invoke('agent:liveEndAll'),
  resetLiveAgent: (projectId) => ipcRenderer.invoke('agent:liveReset', projectId),
  getLiveAgentState: (projectId) => ipcRenderer.invoke('agent:getLiveState', projectId),
  getLiveAgentStates: () => ipcRenderer.invoke('agent:getLiveStates'),
  getAgentModels: () => ipcRenderer.invoke('agent:getModels'),
  getAgentUsage: () => ipcRenderer.invoke('agent:getUsage'),
  runPromptDraftsBatch: (input) => ipcRenderer.invoke('agent:runDraftsBatch', input),
  getReleaseHistory: (refresh) => ipcRenderer.invoke('releases:getHistory', { refresh }),
  markReleaseSeen: (version) => ipcRenderer.invoke('releases:markSeen', version),
  toggleProjectFieldLock: (projectId, field, locked) =>
    ipcRenderer.invoke('project:toggleFieldLock', projectId, field, locked),
  getMcpStatus: () => ipcRenderer.invoke('mcp:getStatus'),
  updateMcpConfig: (partial, regenerateToken) =>
    ipcRenderer.invoke('mcp:updateConfig', partial, regenerateToken),
  getMcpClientSnippet: () => ipcRenderer.invoke('mcp:getClientSnippet'),

  // Auto-Updater
  getAppVersion: () => ipcRenderer.invoke('updater:getVersion'),
  getUpdateStatus: () => ipcRenderer.invoke('updater:getStatus'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),

  // Subscriptions
  onProcessStateChange: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, states: RunningProjectState[]) => cb(states);
    ipcRenderer.on('process:state', handler);
    return () => ipcRenderer.removeListener('process:state', handler);
  },
  onProcessLogs: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, entries: ProcessLogEntry[]) => cb(entries);
    ipcRenderer.on('process:logs', handler);
    return () => ipcRenderer.removeListener('process:logs', handler);
  },
  onProjectsChanged: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('projects:changed', handler);
    return () => ipcRenderer.removeListener('projects:changed', handler);
  },
  onTrayNavigate: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, projectId: string | null) => cb(projectId);
    ipcRenderer.on('tray:navigate', handler);
    return () => ipcRenderer.removeListener('tray:navigate', handler);
  },
  onUpdateStatus: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, status: UpdateStatus) => cb(status);
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  },
  onLiveAgentDelta: (cb) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      projectId: string,
      delta: string,
      conversationId?: string | null,
      messageId?: string | null
    ) => cb(projectId, delta, conversationId, messageId);
    ipcRenderer.on('agent:liveDelta', handler);
    return () => ipcRenderer.removeListener('agent:liveDelta', handler);
  },
  onLiveAgentState: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, state: LiveAgentState) => cb(state);
    ipcRenderer.on('agent:liveState', handler);
    return () => ipcRenderer.removeListener('agent:liveState', handler);
  },
  onAgentConversationUpdated: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, conversation: AgentConversation) =>
      cb(conversation);
    ipcRenderer.on('agent:conversationUpdated', handler);
    return () => ipcRenderer.removeListener('agent:conversationUpdated', handler);
  },
  onAgentMessageUpdated: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, message: AgentMessage) => cb(message);
    ipcRenderer.on('agent:messageUpdated', handler);
    return () => ipcRenderer.removeListener('agent:messageUpdated', handler);
  }
};

contextBridge.exposeInMainWorld('launchdeck', api);
