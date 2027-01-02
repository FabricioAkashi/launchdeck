import type {
  AgentConversation,
  AgentDispatchMode,
  AgentMessage,
  AgentSyncEvent,
  AppSettings,
  AppSettingsUpdate,
  AgyModelOption,
  AgyUsageSummary,
  BackupPayload,
  Collection,
  CreateProjectInput,
  CreatePromptInput,
  DetectedProjectConfig,
  DispatchPromptResult,
  EnvStatusInfo,
  ExternalToolConfig,
  GitStatusInfo,
  LockableProjectField,
  LiveAgentState,
  McpServerConfig,
  McpServerStatus,
  PreviewBounds,
  ProcessLogEntry,
  Project,
  ProjectSuggestion,
  ReleaseNoteItem,
  PromptEntry,
  RunningProjectState,
  SecondaryAction,
  UpdateProjectInput,
  UpdatePromptInput,
  UpdateStatus,
  UrlMetadataResult,
  WatchedFolder
} from './types';

export interface LaunchdeckAPI {
  // Projects
  listProjects: (includeHidden?: boolean) => Promise<Project[]>;
  createProject: (input: CreateProjectInput) => Promise<Project>;
  updateProject: (id: string, input: UpdateProjectInput) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;
  detectFolder: (folderPath: string) => Promise<DetectedProjectConfig>;
  fetchUrlMetadata: (url: string) => Promise<UrlMetadataResult>;
  markProjectViewed: (projectId: string) => Promise<Project | null>;
  checkEnvStatus: (projectId: string) => Promise<EnvStatusInfo>;
  createEnvFromExample: (projectId: string) => Promise<{ created: boolean; envPath: string | null }>;

  // Prompts & Notes Vault
  listPrompts: (projectId: string) => Promise<PromptEntry[]>;
  createPrompt: (input: CreatePromptInput) => Promise<PromptEntry>;
  updatePrompt: (id: string, input: UpdatePromptInput) => Promise<PromptEntry>;
  deletePrompt: (id: string) => Promise<void>;

  // Collections
  listCollections: () => Promise<Collection[]>;
  createCollection: (name: string, color: string) => Promise<Collection>;
  deleteCollection: (id: string) => Promise<void>;
  setProjectCollections: (projectId: string, collectionIds: string[]) => Promise<Collection[]>;

  // Watched Folders & Scanning
  listWatchedFolders: () => Promise<WatchedFolder[]>;
  addWatchedFolder: (folderPath: string) => Promise<{ folder: WatchedFolder; addedCount: number }>;
  removeWatchedFolder: (id: string) => Promise<void>;
  rescanWatchedFolders: () => Promise<{ addedCount: number }>;
  getProjectSuggestions: (includeDismissed?: boolean) => Promise<ProjectSuggestion[]>;
  addProjectSuggestion: (rootPath: string) => Promise<Project>;
  dismissProjectSuggestion: (rootPath: string, dismissed: boolean) => Promise<void>;

  // Process Launching & Runtime
  launchProject: (projectId: string, options?: { forceLocal?: boolean }) => Promise<RunningProjectState | null>;
  stopProject: (projectId: string) => Promise<void>;
  restartProject: (projectId: string) => Promise<RunningProjectState | null>;
  runSecondaryAction: (projectId: string, action: SecondaryAction) => Promise<void>;
  getRunningStates: () => Promise<RunningProjectState[]>;
  getProjectLogs: (projectId: string) => Promise<ProcessLogEntry[]>;
  clearProjectLogs: (projectId: string) => Promise<void>;
  killPortProcess: (port: number) => Promise<{ killed: boolean; message: string }>;
  extractErrorTail: (projectId: string, maxLines?: number) => Promise<string | null>;

  // Opt-In Live Preview (single-instance WebContentsView)
  openPreview: (
    projectId: string,
    url: string,
    bounds: PreviewBounds
  ) => Promise<{ ok: boolean; url: string; error?: string }>;
  closePreview: () => Promise<void>;
  setPreviewBounds: (bounds: PreviewBounds) => Promise<void>;
  setPreviewSuspended: (suspended: boolean) => Promise<void>;
  reloadPreview: () => Promise<void>;
  inspectPreview: () => Promise<void>;
  capturePreviewCover: (projectId: string) => Promise<Project>;

  // Git
  getGitStatus: (projectId: string) => Promise<GitStatusInfo>;

  // Cover Art & Screenshots
  pickAndSaveImage: (projectId: string, slot: 'cover' | 'hero') => Promise<Project | null>;
  saveImageDataUrl: (projectId: string, slot: 'cover' | 'hero', dataUrl: string) => Promise<Project>;
  saveImageFromUrl: (projectId: string, slot: 'cover' | 'hero', imageUrl: string) => Promise<Project>;
  clearProjectImage: (projectId: string, slot: 'cover' | 'hero') => Promise<Project>;
  captureLiveScreenshot: (projectId: string, targetUrl?: string) => Promise<Project>;

  // External Tools & Dialogs
  listExternalTools: () => Promise<ExternalToolConfig[]>;
  openInTool: (toolId: string, targetPath: string) => Promise<void>;
  openFolder: (targetPath: string) => Promise<void>;
  openUrl: (url: string) => Promise<void>;
  pickFolder: () => Promise<string | null>;
  pickExecutable: () => Promise<string | null>;

  // Settings & Backup
  getSettings: () => Promise<AppSettings>;
  updateSettings: (settings: AppSettingsUpdate) => Promise<AppSettings>;
  setLaunchAtLogin: (enabled: boolean) => Promise<AppSettings>;
  listAgentSyncEvents: (limit?: number) => Promise<AgentSyncEvent[]>;
  exportBackup: () => Promise<{ savedPath: string | null }>;
  importBackup: () => Promise<{ imported: boolean; summary?: { projects: number; prompts: number; collections: number } }>;
  getBackupJson: () => Promise<BackupPayload>;

  // Agent Integration, Locks & Local MCP
  discoverAntigravityWorkspaces: () => Promise<{ discoveredCount: number; paths: string[] }>;
  dispatchPrompt: (
    projectId: string,
    promptId: string,
    mode: AgentDispatchMode,
    targetAgent?: string,
    liveOptions?: { model?: string; effort?: 'low' | 'medium' | 'high'; preferSingleAgentHint?: boolean }
  ) => Promise<DispatchPromptResult>;
  getAgentAvailability: () => Promise<{ available: boolean; resolvedPath: string | null }>;
  listAgentConversations: (projectId: string) => Promise<AgentConversation[]>;
  createAgentConversation: (input: { projectId: string; title?: string; model?: string; mode?: string }) => Promise<AgentConversation>;
  updateAgentConversation: (conversationId: string, patch: { title?: string }) => Promise<AgentConversation>;
  deleteAgentConversation: (conversationId: string) => Promise<void>;
  listAgentMessages: (conversationId: string) => Promise<AgentMessage[]>;
  sendLiveAgentPrompt: (input: { projectId: string; conversationId?: string; prompt: string; model?: string; effort?: 'low' | 'medium' | 'high'; preferSingleAgentHint?: boolean }) => Promise<LiveAgentState>;
  stopLiveAgent: (projectId: string) => Promise<void>;
  endLiveAgentSession: (projectId: string) => Promise<void>;
  endAllLiveAgentSessions: () => Promise<void>;
  resetLiveAgent: (projectId: string) => Promise<void>;
  getLiveAgentState: (projectId: string) => Promise<LiveAgentState | null>;
  getLiveAgentStates: () => Promise<LiveAgentState[]>;
  getAgentModels: () => Promise<AgyModelOption[]>;
  getAgentUsage: () => Promise<AgyUsageSummary>;
  runPromptDraftsBatch: (input: { projectId: string; model?: string; effort?: 'low' | 'medium' | 'high'; preferSingleAgentHint?: boolean }) => Promise<{ sentCount: number; conversationId: string; state: LiveAgentState }>;
  getReleaseHistory: (refresh?: boolean) => Promise<ReleaseNoteItem[]>;
  markReleaseSeen: (version: string) => Promise<void>;
  toggleProjectFieldLock: (
    projectId: string,
    field: LockableProjectField,
    locked: boolean
  ) => Promise<Project>;
  getMcpStatus: () => Promise<McpServerStatus>;
  updateMcpConfig: (partial: Partial<McpServerConfig>, regenerateToken?: boolean) => Promise<McpServerStatus>;
  getMcpClientSnippet: () => Promise<{ mcpConfigJson: string; agentRulesMarkdown: string }>;

  // Auto-Updater
  getAppVersion: () => Promise<string>;
  getUpdateStatus: () => Promise<UpdateStatus>;
  checkForUpdates: () => Promise<UpdateStatus>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;

  // Subscriptions
  onProcessStateChange: (cb: (states: RunningProjectState[]) => void) => () => void;
  onProcessLogs: (cb: (entries: ProcessLogEntry[]) => void) => () => void;
  onProjectsChanged: (cb: () => void) => () => void;
  onTrayNavigate: (cb: (projectId: string | null) => void) => () => void;
  onUpdateStatus: (cb: (status: UpdateStatus) => void) => () => void;
  onLiveAgentDelta: (cb: (projectId: string, delta: string, conversationId?: string | null, messageId?: string | null) => void) => () => void;
  onLiveAgentState: (cb: (state: LiveAgentState) => void) => () => void;
  onAgentConversationUpdated: (cb: (conversation: AgentConversation) => void) => () => void;
  onAgentMessageUpdated: (cb: (message: AgentMessage) => void) => () => void;
}
