import { create } from 'zustand';
import type {
  AgentConversation,
  AgentMessage,
  AppSettings,
  AgyModelOption,
  AgyUsageSummary,
  Collection,
  ExternalToolConfig,
  GitStatusInfo,
  GuideModuleId,
  McpServerStatus,
  LiveAgentState,
  ProcessLogEntry,
  Project,
  ProjectKind,
  ProjectStatus,
  ReleaseNoteItem,
  RunningProjectState,
  SettingsSectionId,
  UpdateStatus,
  WatchedFolder
} from '@shared/types';

export type DetailTab = 'overview' | 'chat' | 'logs' | 'config';

export type SidebarFilter =
  | { type: 'all' }
  | { type: 'favorites' }
  | { type: 'running' }
  | { type: 'status'; status: ProjectStatus }
  | { type: 'collection'; collectionId: string };

export type SortMode = 'lastPlayed' | 'playtime' | 'name' | 'createdAt';

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface LauncherState {
  initialized: boolean;
  loading: boolean;
  rescanning: boolean;
  projects: Project[];
  collections: Collection[];
  watchedFolders: WatchedFolder[];
  suggestionCount: number;
  externalTools: ExternalToolConfig[];
  settings: AppSettings;
  mcpStatus: McpServerStatus | null;
  appVersion: string;
  agentAvailable: boolean;
  agentPath: string | null;
  agentModels: AgyModelOption[];
  agentUsage: AgyUsageSummary | null;
  liveAgentStates: Record<string, LiveAgentState>;
  conversationsByProject: Record<string, AgentConversation[]>;
  selectedConversationByProject: Record<string, string | null>;
  messagesByConversation: Record<string, AgentMessage[]>;
  autoSelectNewThreadForProject: string | null;
  releaseHistory: ReleaseNoteItem[];
  updateStatus: UpdateStatus;
  runningStates: Record<string, RunningProjectState>;
  logsByProject: Record<string, ProcessLogEntry[]>;
  gitByProject: Record<string, GitStatusInfo>;

  // Navigation & Filters
  selectedProjectId: string | null; // null => Home Shelf
  activeDetailTab: DetailTab;
  previewSourceByProject: Record<string, 'local' | 'url'>;
  sidebarCollapsed: boolean;
  sidebarFilter: SidebarFilter;
  searchQuery: string;
  kindFilter: 'all' | ProjectKind;
  aiToolFilter: string;
  sortMode: SortMode;

  // Modals, Context Menu, Preview Suspension & Toasts
  addModalOpen: boolean;
  settingsModalOpen: boolean;
  settingsSection: SettingsSectionId;
  guideModalOpen: boolean;
  guideActiveModule: GuideModuleId;
  hasSyncEvents: boolean;
  commandPaletteOpen: boolean;
  whatsNewOpen: boolean;
  projectContextMenu: { projectId: string; x: number; y: number } | null;
  previewOverlayCount: number;
  previewSuspended: boolean;
  pendingPromptDraft: { projectId: string; text: string } | null;
  toasts: ToastMessage[];

  // Actions
  bootstrap: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  refreshWatchedFolders: () => Promise<void>;
  refreshSuggestionCount: () => Promise<void>;
  refreshToolsAndSettings: () => Promise<void>;
  rescanFolders: () => Promise<void>;

  selectProject: (projectId: string | null, tab?: DetailTab) => void;
  setActiveDetailTab: (tab: DetailTab) => void;
  setPreviewSource: (projectId: string, source: 'local' | 'url') => void;
  toggleSidebar: () => void;
  setSidebarFilter: (filter: SidebarFilter) => void;
  setSearchQuery: (q: string) => void;
  setKindFilter: (kind: 'all' | ProjectKind) => void;
  setAiToolFilter: (tool: string) => void;
  setSortMode: (mode: SortMode) => void;

  setAddModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean, section?: SettingsSectionId) => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  openGuide: (module?: GuideModuleId) => void;
  closeGuide: () => void;
  setGuideActiveModule: (module: GuideModuleId) => void;
  refreshHasSyncEvents: () => Promise<void>;
  setCommandPaletteOpen: (open: boolean) => void;
  setWhatsNewOpen: (open: boolean) => void;
  closeWhatsNew: () => Promise<void>;
  setLiveAgentState: (state: LiveAgentState) => void;
  appendLiveAgentDelta: (projectId: string, delta: string, conversationId?: string | null, messageId?: string | null) => void;
  loadProjectConversations: (projectId: string) => Promise<AgentConversation[]>;
  selectConversation: (projectId: string, conversationId: string | null) => Promise<void>;
  loadConversationMessages: (conversationId: string) => Promise<AgentMessage[]>;
  upsertConversation: (conversation: AgentConversation) => void;
  removeConversation: (projectId: string, conversationId: string) => void;
  upsertMessage: (message: AgentMessage) => void;
  setAutoSelectNewThreadForProject: (projectId: string | null) => void;
  refreshLiveAgentStates: () => Promise<void>;
  refreshAgentAvailability: () => Promise<void>;
  refreshAgentModels: () => Promise<void>;
  refreshAgentUsage: () => Promise<void>;
  refreshReleaseHistory: (refresh?: boolean) => Promise<void>;
  openProjectContextMenu: (projectId: string, x: number, y: number) => void;
  closeProjectContextMenu: () => void;
  pushPreviewOverlay: () => void;
  popPreviewOverlay: () => void;
  setPendingPromptDraft: (draft: { projectId: string; text: string } | null) => void;
  pushToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;

  // Runtime
  launchProject: (projectId: string, options?: { forceLocal?: boolean }) => Promise<void>;
  stopProject: (projectId: string) => Promise<void>;
  restartProject: (projectId: string) => Promise<void>;
  loadProjectLogs: (projectId: string) => Promise<void>;
  clearProjectLogs: (projectId: string) => Promise<void>;
  refreshGitStatus: (projectId: string) => Promise<void>;
  toggleFavorite: (project: Project) => Promise<void>;
  applyRunningStates: (states: RunningProjectState[]) => void;
  appendLogs: (entries: ProcessLogEntry[]) => void;
  setUpdateStatus: (status: UpdateStatus) => void;
}

const MAX_RENDERER_LOGS = 2000;

export const useLauncherStore = create<LauncherState>((set, get) => ({
  initialized: false,
  loading: true,
  rescanning: false,
  projects: [],
  collections: [],
  watchedFolders: [],
  suggestionCount: 0,
  externalTools: [],
  settings: {
    minimizeToTray: true,
    launchAtLogin: false,
    lowMemoryTrayMode: false,
    autoDiscoverAntigravity: true,
    defaultDispatchMode: 'live',
    mcpConfig: { enabled: true, port: 48215, token: '' },
    toolOverrides: {},
    customTools: [],
    dismissedSuggestionPaths: [],
    liveAgent: { cliPath: '', defaultModel: '', defaultEffort: 'low', preferSingleAgentHint: true, approvalMode: 'accept-edits', idleMinutes: 8, maxTurns: 8, quotaWarnThreshold: 15 },
    lastSeenReleaseVersion: null,
    cachedReleases: [],
    onboardingDismissed: false,
    onboardingSkippedSteps: [],
    onboardingCompletedPreview: false
  },
  mcpStatus: null,
  appVersion: '0.1.0',
  agentAvailable: false,
  agentPath: null,
  agentModels: [],
  agentUsage: null,
  liveAgentStates: {},
  conversationsByProject: {},
  selectedConversationByProject: {},
  messagesByConversation: {},
  autoSelectNewThreadForProject: null,
  releaseHistory: [],
  updateStatus: { state: 'idle' },
  runningStates: {},
  logsByProject: {},
  gitByProject: {},

  selectedProjectId: null,
  activeDetailTab: 'overview',
  previewSourceByProject: {},
  sidebarCollapsed: false,
  sidebarFilter: { type: 'all' },
  searchQuery: '',
  kindFilter: 'all',
  aiToolFilter: 'all',
  sortMode: 'lastPlayed',

  addModalOpen: false,
  settingsModalOpen: false,
  settingsSection: 'general',
  guideModalOpen: false,
  guideActiveModule: 'discovery',
  hasSyncEvents: false,
  commandPaletteOpen: false,
  whatsNewOpen: false,
  projectContextMenu: null,
  previewOverlayCount: 0,
  previewSuspended: false,
  pendingPromptDraft: null,
  toasts: [],

  bootstrap: async () => {
    set({ loading: true });
    try {
      const [
        projects,
        collections,
        watchedFolders,
        externalTools,
        settings,
        states,
        mcpStatus,
        appVersion,
        updateStatus
      ] = await Promise.all([
        window.launchdeck.listProjects(false),
        window.launchdeck.listCollections(),
        window.launchdeck.listWatchedFolders(),
        window.launchdeck.listExternalTools(),
        window.launchdeck.getSettings(),
        window.launchdeck.getRunningStates(),
        window.launchdeck.getMcpStatus(),
        window.launchdeck.getAppVersion(),
        window.launchdeck.getUpdateStatus()
      ]);
      const suggestions = await window.launchdeck.getProjectSuggestions();

      const stateMap: Record<string, RunningProjectState> = {};
      for (const s of states) stateMap[s.projectId] = s;

      set({
        projects,
        collections,
        watchedFolders,
        suggestionCount: suggestions.length,
        externalTools,
        settings,
        mcpStatus,
        appVersion,
        releaseHistory: settings.cachedReleases,
        updateStatus,
        runningStates: stateMap,
        initialized: true,
        loading: false
      });
      void get().refreshAgentAvailability();
      void get().refreshLiveAgentStates();
      void get().refreshHasSyncEvents();
      void get().refreshReleaseHistory(true);
    } catch (err) {
      set({ initialized: true, loading: false });
      get().pushToast(
        `Failed to load Launchdeck data: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  refreshProjects: async () => {
    const projects = await window.launchdeck.listProjects(false);
    set((state) => {
      const stillExists =
        state.selectedProjectId && projects.some((p) => p.id === state.selectedProjectId);
      return {
        projects,
        selectedProjectId: stillExists ? state.selectedProjectId : null
      };
    });
  },

  refreshCollections: async () => {
    const collections = await window.launchdeck.listCollections();
    set({ collections });
  },

  refreshWatchedFolders: async () => {
    const watchedFolders = await window.launchdeck.listWatchedFolders();
    set({ watchedFolders });
  },

  refreshSuggestionCount: async () => {
    const suggestions = await window.launchdeck.getProjectSuggestions();
    set({ suggestionCount: suggestions.length });
  },

  refreshToolsAndSettings: async () => {
    const [externalTools, settings, mcpStatus] = await Promise.all([
      window.launchdeck.listExternalTools(),
      window.launchdeck.getSettings(),
      window.launchdeck.getMcpStatus()
    ]);
    set({ externalTools, settings, mcpStatus });
    void get().refreshAgentAvailability();
  },

  setWhatsNewOpen: (whatsNewOpen) => {
    set((s) => {
      const previewSuspended =
        whatsNewOpen ||
        s.addModalOpen ||
        s.settingsModalOpen ||
        s.guideModalOpen ||
        s.commandPaletteOpen ||
        Boolean(s.projectContextMenu) ||
        s.previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) void window.launchdeck.setPreviewSuspended(previewSuspended);
      return { whatsNewOpen, previewSuspended };
    });
  },

  closeWhatsNew: async () => {
    const version = get().appVersion;
    if (version) await window.launchdeck.markReleaseSeen(`v${version}`);
    get().setWhatsNewOpen(false);
    set((s) => ({ settings: { ...s.settings, lastSeenReleaseVersion: version ? `v${version}` : s.settings.lastSeenReleaseVersion } }));
  },

  setLiveAgentState: (state) => set((s) => {
    if (!state.sessionActive) {
      const next = { ...s.liveAgentStates };
      delete next[state.projectId];
      return { liveAgentStates: next };
    }
    return { liveAgentStates: { ...s.liveAgentStates, [state.projectId]: state } };
  }),
  appendLiveAgentDelta: (projectId, delta, conversationId, messageId) => set((s) => {
    const current = s.liveAgentStates[projectId];
    const nextLiveAgentStates = current
      ? {
          ...s.liveAgentStates,
          [projectId]: { ...current, streamBuffer: `${current.streamBuffer}${delta}`.slice(-24_000) }
        }
      : s.liveAgentStates;

    const targetConvId = conversationId ?? current?.threadId ?? null;
    const targetMsgId = messageId ?? current?.assistantMessageId ?? null;
    let nextMessagesByConversation = s.messagesByConversation;
    if (targetConvId && targetMsgId) {
      const existing = s.messagesByConversation[targetConvId];
      if (existing && existing.some((m) => m.id === targetMsgId)) {
        nextMessagesByConversation = {
          ...s.messagesByConversation,
          [targetConvId]: existing.map((m) =>
            m.id === targetMsgId ? { ...m, content: `${m.content}${delta}` } : m
          )
        };
      }
    }

    return {
      liveAgentStates: nextLiveAgentStates,
      messagesByConversation: nextMessagesByConversation
    };
  }),
  loadProjectConversations: async (projectId) => {
    const list = await window.launchdeck.listAgentConversations(projectId);
    let selectedId: string | null = null;
    set((s) => {
      const currentSelected = s.selectedConversationByProject[projectId];
      const stillExists = currentSelected && list.some((c) => c.id === currentSelected);
      selectedId = stillExists ? currentSelected : (list[0]?.id ?? null);
      return {
        conversationsByProject: { ...s.conversationsByProject, [projectId]: list },
        selectedConversationByProject: { ...s.selectedConversationByProject, [projectId]: selectedId }
      };
    });
    if (selectedId) {
      void get().loadConversationMessages(selectedId);
    }
    return list;
  },
  selectConversation: async (projectId, conversationId) => {
    set((s) => ({
      selectedConversationByProject: {
        ...s.selectedConversationByProject,
        [projectId]: conversationId
      }
    }));
    if (conversationId) {
      await get().loadConversationMessages(conversationId);
    }
  },
  loadConversationMessages: async (conversationId) => {
    const messages = await window.launchdeck.listAgentMessages(conversationId);
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: messages
      }
    }));
    return messages;
  },
  upsertConversation: (conversation) =>
    set((s) => {
      const existing = s.conversationsByProject[conversation.projectId] ?? [];
      const isNew = !existing.some((c) => c.id === conversation.id);
      const merged = isNew
        ? [conversation, ...existing]
        : existing.map((c) => (c.id === conversation.id ? { ...c, ...conversation } : c));
      merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

      const currentSelected = s.selectedConversationByProject[conversation.projectId];
      const shouldAutoSelect =
        !currentSelected || (isNew && s.autoSelectNewThreadForProject === conversation.projectId);

      return {
        conversationsByProject: {
          ...s.conversationsByProject,
          [conversation.projectId]: merged
        },
        selectedConversationByProject: shouldAutoSelect
          ? {
              ...s.selectedConversationByProject,
              [conversation.projectId]: conversation.id
            }
          : s.selectedConversationByProject,
        autoSelectNewThreadForProject:
          isNew && s.autoSelectNewThreadForProject === conversation.projectId
            ? null
            : s.autoSelectNewThreadForProject
      };
    }),
  removeConversation: (projectId, conversationId) =>
    set((s) => {
      const existing = s.conversationsByProject[projectId] ?? [];
      const remaining = existing.filter((c) => c.id !== conversationId);
      const nextMessages = { ...s.messagesByConversation };
      delete nextMessages[conversationId];
      const currentSelected = s.selectedConversationByProject[projectId];
      const nextSelected =
        currentSelected === conversationId ? (remaining[0]?.id ?? null) : (currentSelected ?? null);
      return {
        conversationsByProject: {
          ...s.conversationsByProject,
          [projectId]: remaining
        },
        selectedConversationByProject: {
          ...s.selectedConversationByProject,
          [projectId]: nextSelected
        },
        messagesByConversation: nextMessages
      };
    }),
  upsertMessage: (message) =>
    set((s) => {
      const existing = s.messagesByConversation[message.conversationId] ?? [];
      const idx = existing.findIndex((m) => m.id === message.id);
      const nextList =
        idx === -1
          ? [...existing, message].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          : existing.map((m) => (m.id === message.id ? message : m));
      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [message.conversationId]: nextList
        }
      };
    }),
  setAutoSelectNewThreadForProject: (projectId) =>
    set({ autoSelectNewThreadForProject: projectId }),
  refreshAgentAvailability: async () => {
    const availability = await window.launchdeck.getAgentAvailability();
    set({ agentAvailable: availability.available, agentPath: availability.resolvedPath });
  },
  refreshAgentModels: async () => set({ agentModels: await window.launchdeck.getAgentModels() }),
  refreshAgentUsage: async () => set({ agentUsage: await window.launchdeck.getAgentUsage() }),
  refreshLiveAgentStates: async () => {
    const states = await window.launchdeck.getLiveAgentStates();
    set({ liveAgentStates: Object.fromEntries(states.filter((state) => state.sessionActive).map((state) => [state.projectId, state])) });
  },
  refreshReleaseHistory: async (refresh = false) => set({ releaseHistory: await window.launchdeck.getReleaseHistory(refresh) }),

  rescanFolders: async () => {
    set({ rescanning: true });
    try {
      const { addedCount } = await window.launchdeck.rescanWatchedFolders();
      await get().refreshSuggestionCount();
      await get().refreshProjects();
      get().pushToast(
        addedCount > 0
          ? `Found ${addedCount} ${addedCount === 1 ? 'project suggestion' : 'project suggestions'}.`
          : 'Library is up to date.',
        addedCount > 0 ? 'success' : 'info'
      );
    } catch (err) {
      get().pushToast(
        `Rescan failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      set({ rescanning: false });
    }
  },

  selectProject: (projectId, tab) => {
    const nowIso = new Date().toISOString();
    set((s) => ({
      selectedProjectId: projectId,
      activeDetailTab: tab ?? (projectId === s.selectedProjectId ? s.activeDetailTab : 'overview'),
      projects: projectId
        ? s.projects.map((p) => (p.id === projectId ? { ...p, lastViewedAt: nowIso } : p))
        : s.projects
    }));
    if (projectId) {
      void window.launchdeck.markProjectViewed(projectId);
      void get().loadProjectLogs(projectId);
      void get().refreshGitStatus(projectId);
    }
  },

  setActiveDetailTab: (tab) => set({ activeDetailTab: tab }),
  setPreviewSource: (projectId, source) =>
    set((s) => ({
      previewSourceByProject: { ...s.previewSourceByProject, [projectId]: source }
    })),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarFilter: (sidebarFilter) => set({ sidebarFilter, selectedProjectId: null }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setKindFilter: (kindFilter) => set({ kindFilter }),
  setAiToolFilter: (aiToolFilter) => set({ aiToolFilter }),
  setSortMode: (sortMode) => set({ sortMode }),

  setAddModalOpen: (addModalOpen) =>
    set((s) => {
      const previewSuspended =
        addModalOpen ||
        s.settingsModalOpen ||
        s.guideModalOpen ||
        s.commandPaletteOpen ||
        s.whatsNewOpen ||
        Boolean(s.projectContextMenu) ||
        s.previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(previewSuspended);
      }
      return { addModalOpen, previewSuspended };
    }),

  setSettingsModalOpen: (settingsModalOpen, section) =>
    set((s) => {
      const previewSuspended =
        s.addModalOpen ||
        settingsModalOpen ||
        s.guideModalOpen ||
        s.commandPaletteOpen ||
        s.whatsNewOpen ||
        Boolean(s.projectContextMenu) ||
        s.previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(previewSuspended);
      }
      return {
        settingsModalOpen,
        settingsSection: section ?? s.settingsSection,
        previewSuspended
      };
    }),

  setSettingsSection: (settingsSection) => set({ settingsSection }),

  openGuide: (module) =>
    set((s) => {
      const previewSuspended = true;
      if (!s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(true);
      }
      return {
        guideModalOpen: true,
        guideActiveModule: module ?? s.guideActiveModule,
        previewSuspended
      };
    }),

  closeGuide: () =>
    set((s) => {
      const previewSuspended =
        s.addModalOpen ||
        s.settingsModalOpen ||
        s.commandPaletteOpen ||
        s.whatsNewOpen ||
        Boolean(s.projectContextMenu) ||
        s.previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(previewSuspended);
      }
      return { guideModalOpen: false, previewSuspended };
    }),

  setGuideActiveModule: (guideActiveModule) => set({ guideActiveModule }),

  refreshHasSyncEvents: async () => {
    try {
      const events = await window.launchdeck.listAgentSyncEvents(1);
      set({ hasSyncEvents: events.length > 0 });
    } catch {
      // Ignore transient lookup failures
    }
  },

  setCommandPaletteOpen: (commandPaletteOpen) =>
    set((s) => {
      const previewSuspended =
        s.addModalOpen ||
        s.settingsModalOpen ||
        s.guideModalOpen ||
        commandPaletteOpen ||
        s.whatsNewOpen ||
        Boolean(s.projectContextMenu) ||
        s.previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(previewSuspended);
      }
      return { commandPaletteOpen, previewSuspended };
    }),

  openProjectContextMenu: (projectId, x, y) =>
    set((s) => {
      const previewSuspended = true;
      if (!s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(true);
      }
      return { projectContextMenu: { projectId, x, y }, previewSuspended };
    }),

  closeProjectContextMenu: () =>
    set((s) => {
      const previewSuspended =
        s.addModalOpen ||
        s.settingsModalOpen ||
        s.guideModalOpen ||
        s.commandPaletteOpen ||
        s.whatsNewOpen ||
        s.previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(previewSuspended);
      }
      return { projectContextMenu: null, previewSuspended };
    }),

  pushPreviewOverlay: () =>
    set((s) => {
      const previewOverlayCount = s.previewOverlayCount + 1;
      const previewSuspended = true;
      if (!s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(true);
      }
      return { previewOverlayCount, previewSuspended };
    }),

  popPreviewOverlay: () =>
    set((s) => {
      const previewOverlayCount = Math.max(0, s.previewOverlayCount - 1);
      const previewSuspended =
        s.addModalOpen ||
        s.settingsModalOpen ||
        s.guideModalOpen ||
        s.commandPaletteOpen ||
        s.whatsNewOpen ||
        Boolean(s.projectContextMenu) ||
        previewOverlayCount > 0;
      if (previewSuspended !== s.previewSuspended) {
        void window.launchdeck.setPreviewSuspended(previewSuspended);
      }
      return { previewOverlayCount, previewSuspended };
    }),

  setPendingPromptDraft: (pendingPromptDraft) => set({ pendingPromptDraft }),

  pushToast: (text, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  launchProject: async (projectId, options) => {
    try {
      await window.launchdeck.launchProject(projectId, options);
      await get().loadProjectLogs(projectId);
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  },

  stopProject: async (projectId) => {
    try {
      await window.launchdeck.stopProject(projectId);
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  },

  restartProject: async (projectId) => {
    try {
      await window.launchdeck.restartProject(projectId);
      await get().loadProjectLogs(projectId);
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  },

  loadProjectLogs: async (projectId) => {
    const logs = await window.launchdeck.getProjectLogs(projectId);
    set((s) => ({
      logsByProject: { ...s.logsByProject, [projectId]: logs }
    }));
  },

  clearProjectLogs: async (projectId) => {
    await window.launchdeck.clearProjectLogs(projectId);
    set((s) => ({
      logsByProject: { ...s.logsByProject, [projectId]: [] }
    }));
  },

  refreshGitStatus: async (projectId) => {
    try {
      const info = await window.launchdeck.getGitStatus(projectId);
      set((s) => ({
        gitByProject: { ...s.gitByProject, [projectId]: info }
      }));
    } catch {
      // Ignore transient git lookup failures
    }
  },

  toggleFavorite: async (project) => {
    await window.launchdeck.updateProject(project.id, { favorite: !project.favorite });
    await get().refreshProjects();
  },

  applyRunningStates: (states) => {
    const map: Record<string, RunningProjectState> = {};
    for (const s of states) map[s.projectId] = s;
    set({ runningStates: map });
  },

  setUpdateStatus: (updateStatus) => set({ updateStatus }),

  appendLogs: (entries) => {
    if (entries.length === 0) return;
    set((s) => {
      const next = { ...s.logsByProject };
      for (const entry of entries) {
        const existing = next[entry.projectId] ? [...next[entry.projectId]] : [];
        existing.push(entry);
        if (existing.length > MAX_RENDERER_LOGS) {
          existing.splice(0, existing.length - MAX_RENDERER_LOGS);
        }
        next[entry.projectId] = existing;
      }
      return { logsByProject: next };
    });
  }
}));
