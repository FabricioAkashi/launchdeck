export type ProjectKind = 'code' | 'executable' | 'url';

export type LaunchTarget = 'local' | 'url';

export type ProjectStatus = 'idea' | 'prototype' | 'wip' | 'shipped' | 'archived';

export type PromptEntryType = 'prompt' | 'spec' | 'chat_link' | 'idea';

export type PromptDispatchStatus = 'draft' | 'sent' | 'done';

export type AgentDispatchMode = 'cli_terminal' | 'cli_headless' | 'live';

export type AgentEffortLevel = 'low' | 'medium' | 'high';
export type AgyApprovalMode = 'accept-edits' | 'auto';

export interface LiveAgentSettings {
  cliPath: string;
  defaultModel: string;
  defaultEffort: AgentEffortLevel;
  preferSingleAgentHint: boolean;
  approvalMode: AgyApprovalMode;
  idleMinutes: number;
  maxTurns: number;
  quotaWarnThreshold: number;
}

export interface AgyModelOption {
  id: string;
  label: string;
  tier?: 'fast' | 'standard' | 'pro';
}

export interface AgyUsageBucket {
  group: string;
  remainingPercent: number;
  resetAt?: string | null;
}

export interface AgyUsageSummary {
  fetchedAt: string;
  supported: boolean;
  buckets: AgyUsageBucket[];
  rawError?: string | null;
}

export interface LiveTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export type AgentMessageRole = 'user' | 'assistant' | 'system';
export type AgentMessageStatus = 'streaming' | 'done' | 'error' | 'aborted';

export interface AgentToolEvent {
  id: string;
  type: string;
  label: string;
  detail?: string;
  status?: 'running' | 'done' | 'skipped' | 'error';
  timestamp: string;
}

export interface AgentConversation {
  id: string;
  projectId: string;
  agyConversationId: string | null;
  title: string;
  model: string;
  mode: string;
  createdAt: string;
  updatedAt: string;
  lastMessagePreview?: string;
  messageCount?: number;
}

export interface AgentMessage {
  id: string;
  conversationId: string;
  role: AgentMessageRole;
  content: string;
  toolEvents: AgentToolEvent[];
  usage: LiveTokenUsage | null;
  status: AgentMessageStatus;
  createdAt: string;
}

export interface LiveAgentState {
  projectId: string;
  threadId: string | null;
  assistantMessageId: string | null;
  sessionActive: boolean;
  status: 'idle' | 'starting' | 'streaming' | 'error';
  conversationId: string | null;
  model: string;
  effort: AgentEffortLevel;
  turnCount: number;
  maxTurns: number;
  streamBuffer: string;
  lastError: string | null;
  lastTurnUsage?: LiveTokenUsage | null;
  sessionUsage?: LiveTokenUsage | null;
}

export interface ReleaseNoteItem {
  version: string;
  name: string;
  body: string;
  publishedAt: string;
  htmlUrl: string;
}

export type PromptSource = 'user' | 'agent' | 'repo_file';

export type LockableProjectField =
  | 'name'
  | 'description'
  | 'status'
  | 'url'
  | 'coverImage'
  | 'heroImage'
  | 'accentColor'
  | 'techStack'
  | 'aiTools'
  | 'playCommands'
  | 'secondaryActions';

export interface PlayCommand {
  id: string;
  label: string;
  command: string;
  cwd?: string;
  autoOpenUrl?: boolean;
  env?: Record<string, string>;
}

export interface SecondaryAction {
  id: string;
  label: string;
  kind: 'command' | 'executable' | 'url';
  target: string;
  cwd?: string;
  args?: string[];
}

export interface Project {
  id: string;
  name: string;
  kind: ProjectKind;
  status: ProjectStatus;
  description: string;
  rootPath: string | null;
  executablePath: string | null;
  url: string | null;
  localPreviewUrl: string | null;
  gitRemote: string | null;
  launchTarget: LaunchTarget;
  playCommands: PlayCommand[];
  secondaryActions: SecondaryAction[];
  aiTools: string[];
  techStack: string[];
  favorite: boolean;
  hidden: boolean;
  coverImage: string | null;
  heroImage: string | null;
  accentColor: string;
  totalPlaySeconds: number;
  launchCount: number;
  lastPlayedAt: string | null;
  discoveredFrom: string | null;
  lockedFields: LockableProjectField[];
  manifestHash: string | null;
  lastAgentSyncAt: string | null;
  lastViewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentSyncEvent {
  id: string;
  projectId: string | null;
  projectName: string;
  source: 'mcp' | 'manifest' | 'antigravity_discovery';
  action: string;
  changedFields: string[];
  skippedLockedFields: string[];
  createdAt: string;
}

export interface PreviewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EnvStatusInfo {
  hasExample: boolean;
  hasEnv: boolean;
  missingEnv: boolean;
  exampleFile: string | null;
  envFile: string | null;
}

export type CreateProjectInput = {
  name: string;
  kind: ProjectKind;
  status?: ProjectStatus;
  description?: string;
  rootPath?: string | null;
  executablePath?: string | null;
  url?: string | null;
  localPreviewUrl?: string | null;
  gitRemote?: string | null;
  launchTarget?: LaunchTarget;
  playCommands?: PlayCommand[];
  secondaryActions?: SecondaryAction[];
  aiTools?: string[];
  techStack?: string[];
  favorite?: boolean;
  hidden?: boolean;
  coverImage?: string | null;
  heroImage?: string | null;
  accentColor?: string;
  discoveredFrom?: string | null;
  lockedFields?: LockableProjectField[];
};

export type UpdateProjectInput = Partial<
  Omit<
    Project,
    'id' | 'createdAt' | 'updatedAt' | 'totalPlaySeconds' | 'launchCount' | 'lastPlayedAt'
  >
>;

export interface PromptEntry {
  id: string;
  projectId: string;
  type: PromptEntryType;
  title: string;
  content: string;
  chatUrl: string | null;
  dispatchStatus: PromptDispatchStatus;
  targetAgent: string | null;
  source: PromptSource;
  sourceFilePath: string | null;
  dispatchedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePromptInput {
  projectId: string;
  type: PromptEntryType;
  title: string;
  content: string;
  chatUrl?: string | null;
  dispatchStatus?: PromptDispatchStatus;
  targetAgent?: string | null;
  source?: PromptSource;
  sourceFilePath?: string | null;
}

export interface UpdatePromptInput {
  type?: PromptEntryType;
  title?: string;
  content?: string;
  chatUrl?: string | null;
  dispatchStatus?: PromptDispatchStatus;
  targetAgent?: string | null;
  dispatchedAt?: string | null;
}

export interface Collection {
  id: string;
  name: string;
  color: string;
  projectIds: string[];
}

export interface WatchedFolder {
  id: string;
  path: string;
  createdAt: string;
}

export interface ProjectSuggestion {
  name: string;
  rootPath: string;
  source: 'watched_folder' | 'antigravity';
  detectedStack: string[];
  gitRemote: string | null;
  dismissed: boolean;
}

export interface ExternalToolConfig {
  id: string;
  name: string;
  commandOrPath: string;
  detected: boolean;
  isCustom?: boolean;
}

export interface McpServerConfig {
  enabled: boolean;
  port: number;
  token: string;
}

export interface McpServerStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  url: string;
  token: string;
  lastError: string | null;
}

export type GuideModuleId = 'discovery' | 'manifests' | 'mcp' | 'chat' | 'preview';

export type SettingsSectionId = 'general' | 'folders' | 'agent' | 'mcp' | 'tools' | 'backup';

export interface AppSettings {
  minimizeToTray: boolean;
  launchAtLogin: boolean;
  lowMemoryTrayMode: boolean;
  autoDiscoverAntigravity: boolean;
  defaultDispatchMode: AgentDispatchMode;
  mcpConfig: McpServerConfig;
  toolOverrides: Record<string, string>;
  customTools: Array<{ id: string; name: string; commandOrPath: string }>;
  dismissedSuggestionPaths: string[];
  liveAgent: LiveAgentSettings;
  lastSeenReleaseVersion: string | null;
  cachedReleases: ReleaseNoteItem[];
  onboardingDismissed: boolean;
  onboardingSkippedSteps: string[];
  onboardingCompletedPreview: boolean;
}

export type AppSettingsUpdate = Partial<Omit<AppSettings, 'liveAgent'>> & {
  liveAgent?: Partial<LiveAgentSettings>;
};

export interface DispatchPromptResult {
  prompt: PromptEntry;
  mode: AgentDispatchMode;
  message: string;
  conversationId?: string;
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'dev-mode' }
  | { state: 'checking' }
  | { state: 'available'; version: string; releaseNotes?: string }
  | { state: 'not-available'; version: string }
  | { state: 'downloading'; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string };

export interface RunningProcessInfo {
  commandId: string;
  label: string;
  pid: number | null;
  status: 'starting' | 'running' | 'exited' | 'error';
  exitCode: number | null;
}

export interface PortConflictInfo {
  port: number;
  commandId: string;
  label: string;
  timestamp: string;
}

export interface RunningProjectState {
  projectId: string;
  startedAt: string;
  detectedUrls: string[];
  portConflict: PortConflictInfo | null;
  processes: RunningProcessInfo[];
}

export interface ProcessLogEntry {
  id: string;
  projectId: string;
  commandId: string;
  label: string;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
  timestamp: string;
}

export interface GitStatusInfo {
  isRepo: boolean;
  branch: string | null;
  dirtyCount: number;
  lastCommitHash: string | null;
  lastCommitMessage: string | null;
  lastCommitDate: string | null;
  remoteUrl: string | null;
}

export interface DetectedProjectConfig {
  name: string;
  kind: ProjectKind;
  description: string;
  rootPath: string;
  executablePath: string | null;
  playCommands: PlayCommand[];
  secondaryActions: SecondaryAction[];
  aiTools: string[];
  techStack: string[];
  detectedCoverPath: string | null;
  repoSpecFiles: Array<{ title: string; filePath: string; content: string }>;
  accentColor: string;
}

export interface UrlMetadataResult {
  title: string | null;
  description: string | null;
  ogImageUrl: string | null;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  projects: Project[];
  promptEntries: PromptEntry[];
  collections: Collection[];
  watchedFolders: WatchedFolder[];
  settings: AppSettings;
  agentConversations?: AgentConversation[];
  agentMessages?: AgentMessage[];
}

export const ACCENT_PALETTE = [
  '#10B981', // Emerald
  '#38BDF8', // Sky
  '#F59E0B', // Amber
  '#F43F5E', // Rose
  '#8B5CF6', // Violet
  '#14B8A6', // Teal
  '#EC4899', // Pink
  '#6366F1'  // Indigo
] as const;

export function pickDeterministicAccent(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ACCENT_PALETTE[hash % ACCENT_PALETTE.length];
}
