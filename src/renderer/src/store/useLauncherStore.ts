import { create } from 'zustand';
import type {
  AppSettings,
  Collection,
  ExternalToolConfig,
  GitStatusInfo,
  McpServerStatus,
  ProcessLogEntry,
  Project,
  ProjectKind,
  ProjectStatus,
  RunningProjectState,
  UpdateStatus,
  WatchedFolder
} from '@shared/types';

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
  externalTools: ExternalToolConfig[];
  settings: AppSettings;
  mcpStatus: McpServerStatus | null;
  appVersion: string;
  updateStatus: UpdateStatus;
  runningStates: Record<string, RunningProjectState>;
  logsByProject: Record<string, ProcessLogEntry[]>;
  gitByProject: Record<string, GitStatusInfo>;

  // Navigation & Filters
  selectedProjectId: string | null; // null => Home Shelf
  activeDetailTab: 'overview' | 'logs' | 'prompts' | 'config';
  sidebarCollapsed: boolean;
  sidebarFilter: SidebarFilter;
  searchQuery: string;
  kindFilter: 'all' | ProjectKind;
  aiToolFilter: string;
  sortMode: SortMode;

  // Modals & Toasts
  addModalOpen: boolean;
  settingsModalOpen: boolean;
  commandPaletteOpen: boolean;
  toasts: ToastMessage[];

  // Actions
  bootstrap: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  refreshWatchedFolders: () => Promise<void>;
  refreshToolsAndSettings: () => Promise<void>;
  rescanFolders: () => Promise<void>;

  selectProject: (projectId: string | null, tab?: 'overview' | 'logs' | 'prompts' | 'config') => void;
  setActiveDetailTab: (tab: 'overview' | 'logs' | 'prompts' | 'config') => void;
  toggleSidebar: () => void;
  setSidebarFilter: (filter: SidebarFilter) => void;
  setSearchQuery: (q: string) => void;
  setKindFilter: (kind: 'all' | ProjectKind) => void;
  setAiToolFilter: (tool: string) => void;
  setSortMode: (mode: SortMode) => void;

  setAddModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  pushToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;

  // Runtime
  launchProject: (projectId: string) => Promise<void>;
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
  externalTools: [],
  settings: {
    minimizeToTray: true,
    autoDiscoverAntigravity: true,
    defaultDispatchMode: 'clipboard_focus',
    mcpConfig: { enabled: true, port: 48215, token: '' },
    toolOverrides: {},
    customTools: []
  },
  mcpStatus: null,
  appVersion: '0.1.0',
  updateStatus: { state: 'idle' },
  runningStates: {},
  logsByProject: {},
  gitByProject: {},

  selectedProjectId: null,
  activeDetailTab: 'overview',
  sidebarCollapsed: false,
  sidebarFilter: { type: 'all' },
  searchQuery: '',
  kindFilter: 'all',
  aiToolFilter: 'all',
  sortMode: 'lastPlayed',

  addModalOpen: false,
  settingsModalOpen: false,
  commandPaletteOpen: false,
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

      const stateMap: Record<string, RunningProjectState> = {};
      for (const s of states) stateMap[s.projectId] = s;

      set({
        projects,
        collections,
        watchedFolders,
        externalTools,
        settings,
        mcpStatus,
        appVersion,
        updateStatus,
        runningStates: stateMap,
        initialized: true,
        loading: false
      });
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

  refreshToolsAndSettings: async () => {
    const [externalTools, settings, mcpStatus] = await Promise.all([
      window.launchdeck.listExternalTools(),
      window.launchdeck.getSettings(),
      window.launchdeck.getMcpStatus()
    ]);
    set({ externalTools, settings, mcpStatus });
  },

  rescanFolders: async () => {
    set({ rescanning: true });
    try {
      const { addedCount } = await window.launchdeck.rescanWatchedFolders();
      await get().refreshProjects();
      get().pushToast(
        addedCount > 0
          ? `Discovered ${addedCount} new ${addedCount === 1 ? 'project' : 'projects'}.`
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
    set((s) => ({
      selectedProjectId: projectId,
      activeDetailTab: tab ?? (projectId === s.selectedProjectId ? s.activeDetailTab : 'overview')
    }));
    if (projectId) {
      void get().loadProjectLogs(projectId);
      void get().refreshGitStatus(projectId);
    }
  },

  setActiveDetailTab: (tab) => set({ activeDetailTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarFilter: (sidebarFilter) => set({ sidebarFilter, selectedProjectId: null }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setKindFilter: (kindFilter) => set({ kindFilter }),
  setAiToolFilter: (aiToolFilter) => set({ aiToolFilter }),
  setSortMode: (sortMode) => set({ sortMode }),

  setAddModalOpen: (addModalOpen) => set({ addModalOpen }),
  setSettingsModalOpen: (settingsModalOpen) => set({ settingsModalOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  pushToast: (text, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  launchProject: async (projectId) => {
    try {
      await window.launchdeck.launchProject(projectId);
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
