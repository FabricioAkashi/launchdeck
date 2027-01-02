import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderPlus,
  FolderSearch,
  HelpCircle,
  KeyRound,
  Plus,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wrench,
  X
} from 'lucide-react';
import type {
  AgentDispatchMode,
  AgentSyncEvent,
  LiveAgentSettings,
  Project,
  SettingsSectionId
} from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
import { formatRelativeDate } from '../utils/format';

const NAV_ITEMS: Array<{
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: 'General & Tray', description: 'Startup, close behavior, memory', icon: SlidersHorizontal },
  { id: 'folders', label: 'Folders & Discovery', description: 'Watched roots, suggestions, hidden', icon: FolderSearch },
  { id: 'agent', label: 'Live Agent (agy)', description: 'CLI path, model, effort, limits', icon: Bot },
  { id: 'mcp', label: 'MCP & Sync', description: 'Localhost server, token, activity', icon: Radio },
  { id: 'tools', label: 'IDEs & Tools', description: 'Auto-detected and custom launchers', icon: Wrench },
  { id: 'backup', label: 'Backup & Updates', description: 'JSON snapshots and app updates', icon: Database }
];

export const SettingsModal: React.FC = () => {
  const {
    settingsModalOpen,
    settingsSection,
    setSettingsModalOpen,
    setSettingsSection,
    openGuide,
    watchedFolders,
    externalTools,
    settings,
    mcpStatus,
    appVersion,
    updateStatus,
    setUpdateStatus,
    refreshWatchedFolders,
    refreshProjects,
    refreshToolsAndSettings,
    agentModels,
    refreshAgentModels,
    agentAvailable,
    rescanFolders,
    pushToast
  } = useLauncherStore();

  const [hiddenProjects, setHiddenProjects] = useState<Project[]>([]);
  const [syncEvents, setSyncEvents] = useState<AgentSyncEvent[]>([]);
  const [toolDrafts, setToolDrafts] = useState<Record<string, string>>({});
  const [customName, setCustomName] = useState('');
  const [customPath, setCustomPath] = useState('');
  const [mcpPortDraft, setMcpPortDraft] = useState(String(settings.mcpConfig.port));
  const [agyPathDraft, setAgyPathDraft] = useState(settings.liveAgent.cliPath);
  const [revealToken, setRevealToken] = useState(false);
  const [importingAgy, setImportingAgy] = useState(false);

  useEffect(() => {
    setMcpPortDraft(String(settings.mcpConfig.port));
  }, [settings.mcpConfig.port]);

  useEffect(() => setAgyPathDraft(settings.liveAgent.cliPath), [settings.liveAgent.cliPath]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    if (agentAvailable) void refreshAgentModels();
  }, [settingsModalOpen, agentAvailable, refreshAgentModels]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    void (async () => {
      const [all, events] = await Promise.all([
        window.launchdeck.listProjects(true),
        window.launchdeck.listAgentSyncEvents(50)
      ]);
      setHiddenProjects(all.filter((p) => p.hidden));
      setSyncEvents(events);
      const initial: Record<string, string> = {};
      for (const t of externalTools) {
        if (!t.isCustom) initial[t.id] = settings.toolOverrides[t.id] ?? t.commandOrPath;
      }
      setToolDrafts(initial);
    })();
  }, [settingsModalOpen, externalTools, settings.toolOverrides]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSettingsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [settingsModalOpen, setSettingsModalOpen]);

  if (!settingsModalOpen) return null;

  const handleAddWatched = async () => {
    const picked = await window.launchdeck.pickFolder();
    if (!picked) return;
    const { addedCount } = await window.launchdeck.addWatchedFolder(picked);
    await Promise.all([refreshWatchedFolders(), useLauncherStore.getState().refreshSuggestionCount()]);
    pushToast(`Added watched folder (${addedCount} project suggestions found).`, 'success');
  };

  const handleRemoveWatched = async (id: string) => {
    await window.launchdeck.removeWatchedFolder(id);
    await refreshWatchedFolders();
    pushToast('Removed watched folder.', 'info');
  };

  const handleRestoreHidden = async (project: Project) => {
    await window.launchdeck.updateProject(project.id, { hidden: false });
    setHiddenProjects((prev) => prev.filter((p) => p.id !== project.id));
    await refreshProjects();
    pushToast(`Restored "${project.name}" to library.`, 'success');
  };

  const handleToggleTray = async (checked: boolean) => {
    await window.launchdeck.updateSettings({ minimizeToTray: checked });
    await refreshToolsAndSettings();
  };

  const handleToggleLaunchAtLogin = async (checked: boolean) => {
    await window.launchdeck.setLaunchAtLogin(checked);
    await refreshToolsAndSettings();
    pushToast(
      checked
        ? 'Launchdeck will start minimized to the tray with Windows.'
        : 'Disabled start with Windows.',
      'info'
    );
  };

  const handleToggleLowMemoryTray = async (checked: boolean) => {
    await window.launchdeck.updateSettings({ lowMemoryTrayMode: checked });
    await refreshToolsAndSettings();
    pushToast(
      checked
        ? 'Low-Memory Tray Mode enabled (renderer unloads after 60s hidden).'
        : 'Low-Memory Tray Mode disabled.',
      'info'
    );
  };

  const handleRefreshSyncEvents = async () => {
    const events = await window.launchdeck.listAgentSyncEvents(50);
    setSyncEvents(events);
  };

  const handleToggleAutoDiscoverAgy = async (checked: boolean) => {
    await window.launchdeck.updateSettings({ autoDiscoverAntigravity: checked });
    await refreshToolsAndSettings();
  };

  const handleImportAntigravityNow = async () => {
    setImportingAgy(true);
    try {
      const res = await window.launchdeck.discoverAntigravityWorkspaces();
      await refreshProjects();
      pushToast(
        res.discoveredCount > 0
          ? `Found ${res.discoveredCount} Antigravity project suggestion(s). Open Add Project to review.`
          : 'No new Antigravity project suggestions found.',
        res.discoveredCount > 0 ? 'success' : 'info'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setImportingAgy(false);
    }
  };

  const handleDefaultDispatchChange = async (mode: AgentDispatchMode) => {
    await window.launchdeck.updateSettings({ defaultDispatchMode: mode });
    await refreshToolsAndSettings();
  };

  const updateLiveAgent = async (partial: Partial<LiveAgentSettings>) => {
    await window.launchdeck.updateSettings({ liveAgent: { ...settings.liveAgent, ...partial } });
    await refreshToolsAndSettings();
    await useLauncherStore.getState().refreshAgentAvailability();
  };

  const handleToggleMcp = async (enabled: boolean) => {
    await window.launchdeck.updateMcpConfig({ enabled });
    await refreshToolsAndSettings();
    pushToast(enabled ? 'Local MCP server started.' : 'Local MCP server stopped.', 'info');
  };

  const handleSaveMcpPort = async () => {
    const parsed = Number(mcpPortDraft);
    if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
      pushToast('MCP port must be an integer between 1024 and 65535.', 'error');
      return;
    }
    await window.launchdeck.updateMcpConfig({ port: parsed });
    await refreshToolsAndSettings();
    pushToast(`Local MCP server bound to 127.0.0.1:${parsed}.`, 'success');
  };

  const handleRegenerateMcpToken = async () => {
    await window.launchdeck.updateMcpConfig({}, true);
    await refreshToolsAndSettings();
    pushToast('Regenerated MCP Bearer token. Update your client mcp_config.json.', 'info');
  };

  const handleCopyMcpSnippet = async (kind: 'config' | 'rules') => {
    const snippets = await window.launchdeck.getMcpClientSnippet();
    const text = kind === 'config' ? snippets.mcpConfigJson : snippets.agentRulesMarkdown;
    await navigator.clipboard.writeText(text);
    pushToast(
      kind === 'config'
        ? 'Copied mcp_config.json snippet to clipboard.'
        : 'Copied Agent Rules snippet to clipboard.',
      'success'
    );
  };

  const handleCheckUpdates = async () => {
    const status = await window.launchdeck.checkForUpdates();
    setUpdateStatus(status);
  };

  const handleDownloadUpdate = async () => {
    try {
      await window.launchdeck.downloadUpdate();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleInstallUpdate = async () => {
    await window.launchdeck.installUpdate();
  };

  const handleSaveToolOverride = async (toolId: string) => {
    const nextOverrides = { ...settings.toolOverrides };
    const val = (toolDrafts[toolId] ?? '').trim();
    if (val) nextOverrides[toolId] = val;
    else delete nextOverrides[toolId];
    await window.launchdeck.updateSettings({ toolOverrides: nextOverrides });
    await refreshToolsAndSettings();
    pushToast('Updated tool path.', 'success');
  };

  const handleAddCustomTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customPath.trim()) return;
    const nextCustom = [
      ...settings.customTools,
      {
        id: `custom-${crypto.randomUUID().slice(0, 8)}`,
        name: customName.trim(),
        commandOrPath: customPath.trim()
      }
    ];
    await window.launchdeck.updateSettings({ customTools: nextCustom });
    await refreshToolsAndSettings();
    setCustomName('');
    setCustomPath('');
    pushToast('Added custom external tool.', 'success');
  };

  const handleRemoveCustomTool = async (id: string) => {
    const nextCustom = settings.customTools.filter((t) => t.id !== id);
    await window.launchdeck.updateSettings({ customTools: nextCustom });
    await refreshToolsAndSettings();
  };

  const handleExport = async () => {
    const { savedPath } = await window.launchdeck.exportBackup();
    if (savedPath) {
      pushToast(`Backup exported to ${savedPath}`, 'success');
    }
  };

  const handleImport = async () => {
    try {
      const res = await window.launchdeck.importBackup();
      if (res.imported && res.summary) {
        await Promise.all([refreshProjects(), refreshWatchedFolders(), refreshToolsAndSettings()]);
        pushToast(
          `Restored ${res.summary.projects} projects and ${res.summary.prompts} vault entries.`,
          'success'
        );
      }
    } catch (err) {
      pushToast(
        `Import failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const activeNav = NAV_ITEMS.find((item) => item.id === settingsSection) ?? NAV_ITEMS[0];

  return (
    <div
      className="ld-enter-backdrop app-no-drag fixed inset-x-0 top-11 bottom-0 z-50 bg-black/70 backdrop-blur-[2px] flex justify-start pb-2.5 pr-2.5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettingsModalOpen(false);
      }}
    >
      {/* Left Slide-Over 2-Column Settings Sheet */}
      <div className="ld-enter-sheet-left app-no-drag w-[min(940px,calc(100vw-24px))] h-full bg-[#19191D] border-t border-r border-b border-white/[0.07] rounded-r-[16px] shadow-2xl flex flex-col overflow-hidden">
        {/* Sheet Header */}
        <div className="app-no-drag px-5 py-3.5 border-b border-white/[0.055] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 id="settings-title" className="text-[15px] font-semibold text-[#EAECEF]">
              Launchdeck Settings
            </h2>
            <span className="hidden sm:inline font-mono text-[10.5px] px-2 py-0.5 rounded bg-[#25252C] text-[#9297A3]">
              Ctrl+,
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            aria-label="Close settings"
            className="app-no-drag h-8 px-2.5 rounded-[8px] hover:bg-[#25252C] text-xs text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1.5 transition-colors"
          >
            <span className="hidden sm:inline font-mono text-[10.5px] text-[#646975]">Esc</span>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2-Column Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Category Navigation Rail */}
          <nav
            aria-label="Settings categories"
            className="w-[216px] shrink-0 border-r border-white/[0.055] bg-[#151519]/80 p-3 flex flex-col justify-between gap-3 overflow-y-auto"
          >
            <ul className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === settingsSection;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSettingsSection(item.id)}
                      className={`w-full px-2.5 py-2 rounded-[10px] text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                          : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[#E07A38]' : 'text-[#646975]'
                          }`}
                        />
                        <span className="text-xs truncate">{item.label}</span>
                      </span>

                      {item.id === 'folders' && watchedFolders.length > 0 && (
                        <span className="font-mono text-[10px] text-[#646975]">
                          {watchedFolders.length}
                        </span>
                      )}
                      {item.id === 'agent' && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            agentAvailable ? 'bg-[#3FB984]' : 'bg-[#646975]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      {item.id === 'mcp' && mcpStatus?.running && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#3FB984] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      {item.id === 'backup' && updateStatus.state === 'downloaded' && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#E07A38] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="pt-2.5 border-t border-white/[0.055] space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSettingsModalOpen(false);
                  openGuide(
                    settingsSection === 'mcp'
                      ? 'mcp'
                      : settingsSection === 'agent'
                        ? 'chat'
                        : settingsSection === 'folders'
                          ? 'discovery'
                          : 'preview'
                  );
                }}
                className="w-full h-8 px-2.5 rounded-[9px] bg-[#202026] hover:bg-[#25252C] text-xs text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center gap-1.5 transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#E07A38]" aria-hidden="true" />
                Open Guide
              </button>
              <div className="text-center font-mono text-[10px] text-[#646975]">
                Launchdeck v{appVersion}
              </div>
            </div>
          </nav>

          {/* Right Roomy Content Pane */}
          <div className="flex-1 min-w-0 overflow-y-auto px-7 py-6">
            <div key={settingsSection} className="ld-enter-tab max-w-2xl space-y-6">
              <header className="pb-4 border-b border-white/[0.055]">
                <h3 className="text-base font-semibold text-[#EAECEF] tracking-tight">
                  {activeNav.label}
                </h3>
                <p className="mt-0.5 text-xs text-[#9297A3]">{activeNav.description}</p>
              </header>

              {/* SECTION 1: General & Tray */}
              {settingsSection === 'general' && (
                <section className="space-y-3">
                  <label className="flex items-center justify-between rounded-[12px] bg-[#202026] px-4 py-3.5">
                    <div>
                      <div className="text-xs font-medium text-[#EAECEF]">
                        Start Launchdeck minimized to tray with Windows
                      </div>
                      <div className="text-[11px] text-[#646975] mt-0.5">
                        Boots the local MCP server and tray quietly on login (active in installed builds).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.launchAtLogin}
                      onChange={(e) => void handleToggleLaunchAtLogin(e.target.checked)}
                      className="w-4 h-4 accent-[#E07A38] ml-4"
                    />
                  </label>

                  <label className="flex items-center justify-between rounded-[12px] bg-[#202026] px-4 py-3.5">
                    <div>
                      <div className="text-xs font-medium text-[#EAECEF]">
                        Minimize to Windows System Tray on Close
                      </div>
                      <div className="text-[11px] text-[#646975] mt-0.5">
                        Keeps running dev servers alive when you close the window.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.minimizeToTray}
                      onChange={(e) => void handleToggleTray(e.target.checked)}
                      className="w-4 h-4 accent-[#E07A38] ml-4"
                    />
                  </label>

                  <label className="flex items-center justify-between rounded-[12px] bg-[#202026] px-4 py-3.5">
                    <div>
                      <div className="text-xs font-medium text-[#EAECEF]">Low-Memory Tray Mode</div>
                      <div className="text-[11px] text-[#646975] mt-0.5">
                        Unloads the hidden UI window after 60s in tray while keeping servers & MCP alive.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.lowMemoryTrayMode}
                      onChange={(e) => void handleToggleLowMemoryTray(e.target.checked)}
                      className="w-4 h-4 accent-[#E07A38] ml-4"
                    />
                  </label>
                </section>
              )}

              {/* SECTION 2: Folders & Discovery */}
              {settingsSection === 'folders' && (
                <div className="space-y-6">
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-semibold text-[#EAECEF]">
                            Watched Project Folders
                          </h4>
                          <button
                            type="button"
                            onClick={() => {
                              setSettingsModalOpen(false);
                              openGuide('discovery');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-[#EA8949] hover:underline"
                          >
                            <HelpCircle className="w-3 h-3" aria-hidden="true" />
                            How scanning works
                          </button>
                        </div>
                        <p className="text-xs text-[#646975] mt-0.5">
                          Discovered projects land in Add Project → Suggestions for review before entering your library.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void rescanFolders()}
                          className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Rescan
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddWatched()}
                          className="h-8 px-3 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5"
                        >
                          <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                          Add Folder
                        </button>
                      </div>
                    </div>

                    {watchedFolders.length === 0 ? (
                      <div className="rounded-[12px] bg-[#202026] p-4 text-xs text-[#646975]">
                        No watched folders configured yet.
                      </div>
                    ) : (
                      <ul className="space-y-1.5">
                        {watchedFolders.map((wf) => (
                          <li
                            key={wf.id}
                            className="rounded-[10px] bg-[#202026] px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <span className="font-mono text-xs text-[#EAECEF] truncate">
                              {wf.path}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleRemoveWatched(wf.id)}
                              aria-label={`Remove ${wf.path}`}
                              className="text-[#646975] hover:text-[#E05252] p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="pt-4 border-t border-white/[0.055] space-y-3">
                    <h4 className="text-sm font-semibold text-[#EAECEF]">Antigravity Workspaces</h4>
                    <div className="rounded-[12px] bg-[#202026] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2.5 text-xs text-[#EAECEF] flex-1 min-w-[200px]">
                        <input
                          type="checkbox"
                          checked={settings.autoDiscoverAntigravity}
                          onChange={(e) => void handleToggleAutoDiscoverAgy(e.target.checked)}
                          className="w-4 h-4 accent-[#E07A38]"
                        />
                        <span>
                          <span className="font-medium block">Auto-discover Antigravity workspaces</span>
                          <span className="text-[11px] text-[#646975]">
                            Adds recent workspaces to Suggestions in Add Project; nothing enters the library until you add it.
                          </span>
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={importingAgy}
                        onClick={() => void handleImportAntigravityNow()}
                        className="h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] disabled:opacity-50"
                      >
                        {importingAgy ? 'Scanning...' : 'Find Suggestions'}
                      </button>
                    </div>
                  </section>

                  <section className="pt-4 border-t border-white/[0.055] space-y-2.5">
                    <h4 className="text-sm font-semibold text-[#EAECEF]">
                      Hidden Projects ({hiddenProjects.length})
                    </h4>
                    {hiddenProjects.length === 0 ? (
                      <p className="text-xs text-[#646975]">No hidden projects.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {hiddenProjects.map((hp) => (
                          <li
                            key={hp.id}
                            className="rounded-[10px] bg-[#202026] px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#EAECEF] truncate">
                                {hp.name}
                              </div>
                              {hp.rootPath && (
                                <div className="font-mono text-[11px] text-[#646975] truncate">
                                  {hp.rootPath}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRestoreHidden(hp)}
                              className="h-7 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#3FB984] flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" aria-hidden="true" />
                              Restore
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              )}

              {/* SECTION 3: Live Agent (agy) */}
              {settingsSection === 'agent' && (
                <div className="space-y-4">
                  <div className="rounded-[12px] bg-[#202026] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label
                        htmlFor="default-dispatch-mode"
                        className="text-xs text-[#EAECEF] font-medium block"
                      >
                        Default Quick-Prompt Dispatch Mode
                      </label>
                      <span className="text-[11px] text-[#646975]">
                        Used by the quick prompt bar on Overview and Logs tabs.
                      </span>
                    </div>
                    <select
                      id="default-dispatch-mode"
                      value={settings.defaultDispatchMode}
                      onChange={(e) =>
                        void handleDefaultDispatchChange(e.target.value as AgentDispatchMode)
                      }
                      className="h-8 px-2.5 rounded-[9px] bg-[#25252C] text-xs text-[#EAECEF]"
                    >
                      <option value="cli_terminal" className="bg-[#19191D]">
                        Open Terminal (agy)
                      </option>
                      <option value="cli_headless" className="bg-[#19191D]">
                        Run Headless (agy -p)
                      </option>
                      <option value="live" className="bg-[#19191D]" disabled={!agentAvailable}>
                        Live Chat Session{agentAvailable ? '' : ' (agy unavailable)'}
                      </option>
                    </select>
                  </div>

                  <div className="rounded-[12px] bg-[#202026] p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-[#EAECEF]">
                          Antigravity CLI & Session Controls
                        </h4>
                        <p className="text-[11px] text-[#646975] mt-0.5">
                          Workers start only when you send a message and automatically resume via --conversation.
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono ${
                          agentAvailable
                            ? 'bg-[#192C25] text-[#3FB984]'
                            : 'bg-[#2A191B] text-[#F9B4B4]'
                        }`}
                      >
                        {agentAvailable ? 'CLI Detected' : 'CLI Not Found'}
                      </span>
                    </div>

                    <label className="block text-[11px] text-[#9297A3]">
                      agy CLI Path Override
                      <input
                        value={agyPathDraft}
                        onChange={(e) => setAgyPathDraft(e.target.value)}
                        onBlur={() => {
                          if (agyPathDraft !== settings.liveAgent.cliPath) {
                            void updateLiveAgent({ cliPath: agyPathDraft });
                          }
                        }}
                        placeholder="Auto-detect (agy.exe)"
                        className="mt-1 w-full h-9 px-3 rounded-[9px] bg-[#111113] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="text-[11px] text-[#9297A3]">
                        Default Model
                        <select
                          value={settings.liveAgent.defaultModel}
                          onChange={(e) => void updateLiveAgent({ defaultModel: e.target.value })}
                          className="mt-1 w-full h-9 px-2.5 rounded-[9px] bg-[#111113] text-xs text-[#EAECEF]"
                        >
                          <option value="">Choose automatically</option>
                          {agentModels.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[11px] text-[#9297A3]">
                        Default Effort
                        <select
                          value={settings.liveAgent.defaultEffort}
                          onChange={(e) =>
                            void updateLiveAgent({
                              defaultEffort: e.target.value as LiveAgentSettings['defaultEffort']
                            })
                          }
                          className="mt-1 w-full h-9 px-2.5 rounded-[9px] bg-[#111113] text-xs text-[#EAECEF]"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </label>
                    </div>

                    <label className="block text-[11px] text-[#9297A3]">
                      Approval Mode
                      <select
                        value={settings.liveAgent.approvalMode}
                        onChange={(e) =>
                          void updateLiveAgent({
                            approvalMode: e.target.value as LiveAgentSettings['approvalMode']
                          })
                        }
                        className="mt-1 w-full h-9 px-2.5 rounded-[9px] bg-[#111113] text-xs text-[#EAECEF]"
                      >
                        <option value="accept-edits">Accept workspace edits</option>
                        <option value="auto">Auto (sandboxed commands where available)</option>
                      </select>
                      <span className="block mt-1 text-[10.5px] text-[#646975]">
                        Accept edits auto-approves workspace file changes. Switching approval mode automatically recycles warm workers on the next turn.
                      </span>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="text-[11px] text-[#9297A3]">
                        Idle timeout (min)
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={settings.liveAgent.idleMinutes}
                          onChange={(e) =>
                            void updateLiveAgent({ idleMinutes: Number(e.target.value) })
                          }
                          className="mt-1 w-full h-9 px-2.5 rounded-[9px] bg-[#111113] font-mono text-xs text-[#EAECEF]"
                        />
                      </label>
                      <label className="text-[11px] text-[#9297A3]">
                        Max turns / worker
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={settings.liveAgent.maxTurns}
                          onChange={(e) =>
                            void updateLiveAgent({ maxTurns: Number(e.target.value) })
                          }
                          className="mt-1 w-full h-9 px-2.5 rounded-[9px] bg-[#111113] font-mono text-xs text-[#EAECEF]"
                        />
                      </label>
                      <label className="text-[11px] text-[#9297A3]">
                        Quota warn (%)
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={settings.liveAgent.quotaWarnThreshold}
                          onChange={(e) =>
                            void updateLiveAgent({ quotaWarnThreshold: Number(e.target.value) })
                          }
                          className="mt-1 w-full h-9 px-2.5 rounded-[9px] bg-[#111113] font-mono text-xs text-[#EAECEF]"
                        />
                      </label>
                    </div>

                    <label className="flex items-start gap-2.5 text-[11px] text-[#9297A3] pt-1">
                      <input
                        type="checkbox"
                        checked={settings.liveAgent.preferSingleAgentHint}
                        onChange={(e) =>
                          void updateLiveAgent({ preferSingleAgentHint: e.target.checked })
                        }
                        className="mt-0.5 accent-[#E07A38]"
                      />
                      <span>
                        <span className="block text-[#EAECEF] font-medium">
                          Prefer single-agent mode (prompt hint)
                        </span>
                        Adds a request not to spawn subagents; it is a preference hint rather than a CLI lock.
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* SECTION 4: MCP & Sync */}
              {settingsSection === 'mcp' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {mcpStatus && (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono ${
                            mcpStatus.running
                              ? 'bg-[#192C25] text-[#3FB984]'
                              : 'bg-[#25252C] text-[#9297A3]'
                          }`}
                        >
                          <Radio className="w-3 h-3" aria-hidden="true" />
                          {mcpStatus.running ? `127.0.0.1:${mcpStatus.port}` : 'Stopped'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsModalOpen(false);
                        openGuide('mcp');
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[#EA8949] hover:underline"
                    >
                      <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      How MCP sync works
                    </button>
                  </div>

                  <div className="rounded-[12px] bg-[#202026] p-4 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2.5 text-xs text-[#EAECEF]">
                        <input
                          type="checkbox"
                          checked={settings.mcpConfig.enabled}
                          onChange={(e) => void handleToggleMcp(e.target.checked)}
                          className="w-4 h-4 accent-[#E07A38]"
                        />
                        <span className="font-medium">Enable Local MCP Server (127.0.0.1)</span>
                      </label>

                      <div className="flex items-center gap-1.5">
                        <label htmlFor="mcp-port-input" className="text-[11px] text-[#9297A3]">
                          Port
                        </label>
                        <input
                          id="mcp-port-input"
                          type="number"
                          min={1024}
                          max={65535}
                          value={mcpPortDraft}
                          onChange={(e) => setMcpPortDraft(e.target.value)}
                          className="w-24 h-8 px-2.5 rounded-[8px] bg-[#111113] font-mono text-xs text-[#EAECEF]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveMcpPort()}
                          className="h-8 px-3 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF]"
                        >
                          Apply
                        </button>
                      </div>
                    </div>

                    {mcpStatus?.lastError && (
                      <div className="text-xs text-[#E05252] font-mono">
                        Error: {mcpStatus.lastError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-[#9297A3]">Bearer Token:</span>
                      <code className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-[8px] bg-[#111113] font-mono text-[11px] text-[#9297A3] truncate">
                        {revealToken
                          ? settings.mcpConfig.token
                          : `${settings.mcpConfig.token.slice(0, 8)}••••••••••••••••••••••••`}
                      </code>
                      <button
                        type="button"
                        onClick={() => setRevealToken((v) => !v)}
                        aria-label={revealToken ? 'Hide token' : 'Reveal token'}
                        className="h-8 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF]"
                      >
                        {revealToken ? (
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRegenerateMcpToken()}
                        className="h-8 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" aria-hidden="true" />
                        Regenerate
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyMcpSnippet('config')}
                        className="h-8 px-3 rounded-[9px] bg-[#E07A38]/16 hover:bg-[#E07A38]/25 text-xs text-[#EA8949] font-medium flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy MCP Config
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyMcpSnippet('rules')}
                        className="h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy Agent Rules
                      </button>
                    </div>
                  </div>

                  {/* Recent Sync Activity Log */}
                  <div className="rounded-[12px] bg-[#202026] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-[#EAECEF]">
                          Recent Sync Activity
                        </h4>
                        <p className="text-[11px] text-[#646975]">
                          Latest 50 automated updates from MCP, manifests, and Antigravity discovery.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRefreshSyncEvents()}
                        aria-label="Refresh sync activity"
                        className="h-7 w-7 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {syncEvents.length === 0 ? (
                      <div className="rounded-[8px] bg-[#19191D] px-3 py-4 text-[11px] text-[#646975]">
                        No automated sync events recorded yet.
                      </div>
                    ) : (
                      <ul className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                        {syncEvents.map((ev) => (
                          <li
                            key={ev.id}
                            className="rounded-[8px] bg-[#19191D] px-3 py-2 text-[11px] flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded bg-[#25252C] font-mono text-[10px] text-[#EA8949] uppercase">
                                  {ev.source === 'antigravity_discovery' ? 'Antigravity' : ev.source}
                                </span>
                                <span className="font-medium text-[#EAECEF] truncate">
                                  {ev.projectName}
                                </span>
                                <span className="font-mono text-[10px] text-[#9297A3]">
                                  {ev.action}
                                </span>
                              </div>
                              {ev.changedFields.length > 0 && (
                                <div className="text-[10.5px] text-[#9297A3] truncate">
                                  Updated: {ev.changedFields.join(', ')}
                                </div>
                              )}
                              {ev.skippedLockedFields.length > 0 && (
                                <div className="text-[10.5px] text-[#E5A93B] truncate">
                                  Locked (skipped): {ev.skippedLockedFields.join(', ')}
                                </div>
                              )}
                            </div>
                            <span className="font-mono text-[10px] text-[#646975] shrink-0">
                              {formatRelativeDate(ev.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* SECTION 5: IDEs & Tools */}
              {settingsSection === 'tools' && (
                <div className="space-y-4">
                  <p className="text-xs text-[#646975]">
                    Auto-detected from PATH and Windows install folders. Override paths or register custom editors and terminals below.
                  </p>

                  <div className="space-y-2">
                    {externalTools
                      .filter((t) => !t.isCustom)
                      .map((tool) => (
                        <div
                          key={tool.id}
                          className="rounded-[10px] bg-[#202026] p-3 flex flex-wrap items-center gap-2.5"
                        >
                          <span className="w-32 text-xs font-medium text-[#EAECEF] flex items-center gap-2">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                tool.detected ? 'bg-[#3FB984]' : 'bg-[#646975]'
                              }`}
                            />
                            {tool.name}
                          </span>
                          <input
                            type="text"
                            value={toolDrafts[tool.id] ?? ''}
                            onChange={(e) =>
                              setToolDrafts((prev) => ({ ...prev, [tool.id]: e.target.value }))
                            }
                            placeholder="Executable path or CLI command"
                            aria-label={`${tool.name} path`}
                            className="flex-1 min-w-[200px] h-8 px-2.5 rounded-[8px] bg-[#111113] font-mono text-[11px] text-[#EAECEF] placeholder:text-[#646975]"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveToolOverride(tool.id)}
                            className="h-8 px-3 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF]"
                          >
                            Save
                          </button>
                        </div>
                      ))}

                    {settings.customTools.map((ct) => (
                      <div
                        key={ct.id}
                        className="rounded-[10px] bg-[#202026] p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-medium text-[#EAECEF]">{ct.name}</span>
                          <span className="ml-2 font-mono text-[11px] text-[#646975] truncate">
                            {ct.commandOrPath}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveCustomTool(ct.id)}
                          aria-label={`Remove ${ct.name}`}
                          className="text-[#646975] hover:text-[#E05252] p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={handleAddCustomTool}
                    className="rounded-[12px] bg-[#202026] p-3.5 flex flex-wrap gap-2"
                  >
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Custom tool name"
                      className="w-40 h-8 px-2.5 rounded-[8px] bg-[#111113] text-xs text-[#EAECEF] placeholder:text-[#646975]"
                    />
                    <input
                      type="text"
                      value={customPath}
                      onChange={(e) => setCustomPath(e.target.value)}
                      placeholder="Path to executable or command"
                      className="flex-1 min-w-[200px] h-8 px-2.5 rounded-[8px] bg-[#111113] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded-[8px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Add Tool
                    </button>
                  </form>
                </div>
              )}

              {/* SECTION 6: Backup & Updates */}
              {settingsSection === 'backup' && (
                <div className="space-y-6">
                  <section className="space-y-3">
                    <div>
                      <h4 className="text-sm font-semibold text-[#EAECEF]">Backup & Restore</h4>
                      <p className="text-xs text-[#646975] mt-0.5">
                        All projects, chat threads, collections, and settings live in{' '}
                        <code className="font-mono text-[#9297A3]">%APPDATA%\Launchdeck</code>{' '}
                        without touching your Git repos.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleExport()}
                        className="h-9 px-3.5 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-2"
                      >
                        <Download className="w-3.5 h-3.5 text-[#E07A38]" aria-hidden="true" />
                        Export JSON Backup
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleImport()}
                        className="h-9 px-3.5 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-2"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
                        Import & Restore Backup
                      </button>
                    </div>
                  </section>

                  <section className="pt-5 border-t border-white/[0.055] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-[#EAECEF]">App Updates</h4>
                        <p className="text-xs text-[#646975] mt-0.5">
                          Launchdeck{' '}
                          <span className="font-mono text-[#EAECEF]">v{appVersion}</span> · Checks
                          every 15 min, downloads quietly, and installs silently on restart.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={
                          updateStatus.state === 'checking' || updateStatus.state === 'downloading'
                        }
                        onClick={() => void handleCheckUpdates()}
                        className="h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            updateStatus.state === 'checking' ? 'animate-spin' : ''
                          }`}
                          aria-hidden="true"
                        />
                        Check for Updates
                      </button>
                    </div>

                    <div className="rounded-[12px] bg-[#202026] px-4 py-3.5 space-y-2.5 text-xs">
                      {updateStatus.state === 'idle' && (
                        <span className="text-[#9297A3]">
                          Ready to check GitHub Releases for new versions.
                        </span>
                      )}
                      {updateStatus.state === 'dev-mode' && (
                        <span className="text-[#9297A3]">
                          Running in development mode. Auto-updates are active in packaged NSIS builds.
                        </span>
                      )}
                      {updateStatus.state === 'checking' && (
                        <span className="text-[#EAECEF]">
                          Checking GitHub Releases for updates...
                        </span>
                      )}
                      {updateStatus.state === 'not-available' && (
                        <span className="text-[#3FB984]">
                          You are up to date (v{updateStatus.version}).
                        </span>
                      )}
                      {updateStatus.state === 'available' && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[#EA8949] font-medium">
                            Update v{updateStatus.version} found — downloading automatically...
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDownloadUpdate()}
                            className="h-8 px-3 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            Download Now
                          </button>
                        </div>
                      )}
                      {updateStatus.state === 'downloading' && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[#EAECEF] font-mono text-[11px]">
                            <span>Downloading update...</span>
                            <span>{updateStatus.percent}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[#111113] overflow-hidden">
                            <div
                              className="h-full bg-[#E07A38] transition-all duration-150"
                              style={{
                                width: `${Math.min(100, Math.max(0, updateStatus.percent))}%`
                              }}
                            />
                          </div>
                        </div>
                      )}
                      {updateStatus.state === 'downloaded' && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[#3FB984] font-medium">
                            Launchdeck v{updateStatus.version} is ready to install.
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleInstallUpdate()}
                            className="h-8 px-3.5 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs"
                          >
                            Restart & Install Update
                          </button>
                        </div>
                      )}
                      {updateStatus.state === 'error' && (
                        <span className="text-[#E05252] font-mono break-all">
                          Update check failed: {updateStatus.message}
                        </span>
                      )}
                    </div>
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
