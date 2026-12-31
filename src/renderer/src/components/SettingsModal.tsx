import React, { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderPlus,
  KeyRound,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { AgentDispatchMode, Project } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';

export const SettingsModal: React.FC = () => {
  const {
    settingsModalOpen,
    setSettingsModalOpen,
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
    rescanFolders,
    pushToast
  } = useLauncherStore();

  const [hiddenProjects, setHiddenProjects] = useState<Project[]>([]);
  const [toolDrafts, setToolDrafts] = useState<Record<string, string>>({});
  const [customName, setCustomName] = useState('');
  const [customPath, setCustomPath] = useState('');
  const [mcpPortDraft, setMcpPortDraft] = useState(String(settings.mcpConfig.port));
  const [revealToken, setRevealToken] = useState(false);
  const [importingAgy, setImportingAgy] = useState(false);

  useEffect(() => {
    setMcpPortDraft(String(settings.mcpConfig.port));
  }, [settings.mcpConfig.port]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    void (async () => {
      const all = await window.launchdeck.listProjects(true);
      setHiddenProjects(all.filter((p) => p.hidden));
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
      if (e.key === 'Escape') setSettingsModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsModalOpen, setSettingsModalOpen]);

  if (!settingsModalOpen) return null;

  const handleAddWatched = async () => {
    const picked = await window.launchdeck.pickFolder();
    if (!picked) return;
    const { addedCount } = await window.launchdeck.addWatchedFolder(picked);
    await Promise.all([refreshWatchedFolders(), refreshProjects()]);
    pushToast(`Added watched folder (${addedCount} projects discovered).`, 'success');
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
          ? `Imported ${res.discoveredCount} workspace(s) from Antigravity.`
          : 'No new Antigravity workspaces found.',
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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettingsModalOpen(false);
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] rounded-xl bg-[#10141B] border border-[#242E3F] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#242E3F] flex items-center justify-between shrink-0">
          <h2 id="settings-title" className="text-base font-semibold text-slate-100">
            Launchdeck Settings
          </h2>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            aria-label="Close settings"
            className="text-slate-400 hover:text-slate-100 p-1 rounded hover:bg-[#1C2431]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-6 overflow-y-auto">
          {/* Watched Root Folders */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Watched Project Folders</h3>
                <p className="text-xs text-slate-500">
                  Launchdeck watches these root directories to auto-discover new AI projects.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void rescanFolders()}
                  className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Rescan
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddWatched()}
                  className="h-8 px-3 rounded bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs flex items-center gap-1.5"
                >
                  <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Folder
                </button>
              </div>
            </div>

            {watchedFolders.length === 0 ? (
              <div className="rounded-md bg-[#0B0E13] border border-[#242E3F] p-4 text-xs text-slate-500">
                No watched folders configured yet.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {watchedFolders.map((wf) => (
                  <li
                    key={wf.id}
                    className="rounded-md bg-[#0B0E13] border border-[#242E3F] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-xs text-slate-200 truncate">{wf.path}</span>
                    <button
                      type="button"
                      onClick={() => void handleRemoveWatched(wf.id)}
                      aria-label={`Remove ${wf.path}`}
                      className="text-slate-500 hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Agent & MCP Integration */}
          <section className="pt-4 border-t border-[#242E3F] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Agent & MCP Integration</h3>
                <p className="text-xs text-slate-500">
                  Sync Antigravity workspaces, dispatch prompts, and expose a localhost-only MCP server for agents.
                </p>
              </div>
              {mcpStatus && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono border ${
                    mcpStatus.running
                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                      : 'bg-[#0B0E13] text-slate-400 border-[#242E3F]'
                  }`}
                >
                  <Radio className="w-3 h-3" aria-hidden="true" />
                  {mcpStatus.running ? `127.0.0.1:${mcpStatus.port}` : 'Stopped'}
                </span>
              )}
            </div>

            {/* Antigravity Workspace Auto-Discovery */}
            <div className="rounded-md bg-[#0B0E13] border border-[#242E3F] px-3.5 py-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 text-xs text-slate-200 flex-1 min-w-[200px]">
                <input
                  type="checkbox"
                  checked={settings.autoDiscoverAntigravity}
                  onChange={(e) => void handleToggleAutoDiscoverAgy(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500"
                />
                <span>
                  <span className="font-medium block">Auto-discover Antigravity workspaces</span>
                  <span className="text-[11px] text-slate-500">
                    Imports recent Antigravity project folders on startup and Rescan.
                  </span>
                </span>
              </label>

              <button
                type="button"
                disabled={importingAgy}
                onClick={() => void handleImportAntigravityNow()}
                className="h-8 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-100 disabled:opacity-50"
              >
                {importingAgy ? 'Scanning...' : 'Import Now'}
              </button>
            </div>

            {/* Default Send-to-Agent Mode */}
            <div className="rounded-md bg-[#0B0E13] border border-[#242E3F] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="default-dispatch-mode" className="text-xs text-slate-200 font-medium">
                Default "Send to Agent" Mode
              </label>
              <select
                id="default-dispatch-mode"
                value={settings.defaultDispatchMode}
                onChange={(e) => void handleDefaultDispatchChange(e.target.value as AgentDispatchMode)}
                className="h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] text-xs text-slate-100 outline-none focus:border-emerald-500"
              >
                <option value="clipboard_focus">Copy & Focus Antigravity</option>
                <option value="mcp_queue">Queue for MCP Pickup</option>
                <option value="cli_terminal">Open Terminal (agy)</option>
                <option value="cli_headless">Run Headless (agy -p)</option>
              </select>
            </div>

            {/* Local MCP Server Controls */}
            <div className="rounded-md bg-[#0B0E13] border border-[#242E3F] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={settings.mcpConfig.enabled}
                    onChange={(e) => void handleToggleMcp(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span className="font-medium">Enable Local MCP Server (127.0.0.1)</span>
                </label>

                <div className="flex items-center gap-1.5">
                  <label htmlFor="mcp-port-input" className="text-[11px] text-slate-400">
                    Port
                  </label>
                  <input
                    id="mcp-port-input"
                    type="number"
                    min={1024}
                    max={65535}
                    value={mcpPortDraft}
                    onChange={(e) => setMcpPortDraft(e.target.value)}
                    className="w-24 h-7 px-2 rounded bg-[#161C26] border border-[#242E3F] font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveMcpPort()}
                    className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200"
                  >
                    Apply
                  </button>
                </div>
              </div>

              {mcpStatus?.lastError && (
                <div className="text-xs text-red-400 font-mono">Error: {mcpStatus.lastError}</div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-400">Bearer Token:</span>
                <code className="flex-1 min-w-[160px] px-2 py-1 rounded bg-[#161C26] border border-[#242E3F] font-mono text-[11px] text-slate-300 truncate">
                  {revealToken
                    ? settings.mcpConfig.token
                    : `${settings.mcpConfig.token.slice(0, 8)}••••••••••••••••••••••••`}
                </code>
                <button
                  type="button"
                  onClick={() => setRevealToken((v) => !v)}
                  aria-label={revealToken ? 'Hide token' : 'Reveal token'}
                  className="h-7 px-2 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-slate-300"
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
                  className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1"
                >
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  Regenerate
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyMcpSnippet('config')}
                  className="h-8 px-3 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs text-emerald-300 font-medium flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy MCP Config
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMcpSnippet('rules')}
                  className="h-8 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy Agent Rules
                </button>
              </div>
            </div>
          </section>

          {/* System Tray & Window Behavior */}
          <section className="pt-4 border-t border-[#242E3F] space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-100">Window & System Tray</h3>
            <label className="flex items-center justify-between rounded-md bg-[#0B0E13] border border-[#242E3F] px-3.5 py-3">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  Minimize to Windows System Tray on Close
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Keeps running dev servers alive when you close the window. Quit from the tray menu to stop all processes.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.minimizeToTray}
                onChange={(e) => void handleToggleTray(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 ml-4"
              />
            </label>
          </section>

          {/* External AI IDEs & Tools */}
          <section className="pt-4 border-t border-[#242E3F] space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">AI IDEs & External Tools</h3>
              <p className="text-xs text-slate-500">
                Detected automatically from PATH and Windows install folders. Override or add custom tools below.
              </p>
            </div>

            <div className="space-y-2">
              {externalTools
                .filter((t) => !t.isCustom)
                .map((tool) => (
                  <div
                    key={tool.id}
                    className="rounded-md bg-[#0B0E13] border border-[#242E3F] p-2.5 flex flex-wrap items-center gap-2"
                  >
                    <span className="w-28 text-xs font-medium text-slate-200 flex items-center gap-1.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          tool.detected ? 'bg-emerald-400' : 'bg-slate-600'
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
                      className="flex-1 min-w-[180px] h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] font-mono text-[11px] text-slate-200 outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveToolOverride(tool.id)}
                      className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200"
                    >
                      Save
                    </button>
                  </div>
                ))}

              {settings.customTools.map((ct) => (
                <div
                  key={ct.id}
                  className="rounded-md bg-[#0B0E13] border border-[#242E3F] p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-slate-200">{ct.name}</span>
                    <span className="ml-2 font-mono text-[11px] text-slate-500 truncate">
                      {ct.commandOrPath}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveCustomTool(ct.id)}
                    aria-label={`Remove ${ct.name}`}
                    className="text-slate-500 hover:text-red-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddCustomTool} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Custom tool name"
                className="w-36 h-8 px-2.5 rounded bg-[#0B0E13] border border-[#242E3F] text-xs text-slate-200 outline-none focus:border-emerald-500"
              />
              <input
                type="text"
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                placeholder="Path to executable or command"
                className="flex-1 min-w-[180px] h-8 px-2.5 rounded bg-[#0B0E13] border border-[#242E3F] font-mono text-xs text-slate-200 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="h-8 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Tool
              </button>
            </form>
          </section>

          {/* Hidden Discovered Projects */}
          {hiddenProjects.length > 0 && (
            <section className="pt-4 border-t border-[#242E3F] space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-100">
                Hidden Projects ({hiddenProjects.length})
              </h3>
              <ul className="space-y-1.5">
                {hiddenProjects.map((hp) => (
                  <li
                    key={hp.id}
                    className="rounded-md bg-[#0B0E13] border border-[#242E3F] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">{hp.name}</div>
                      {hp.rootPath && (
                        <div className="font-mono text-[11px] text-slate-500 truncate">
                          {hp.rootPath}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRestoreHidden(hp)}
                      className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-emerald-300 flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Backup & Restore */}
          <section className="pt-4 border-t border-[#242E3F] space-y-2.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Backup & Restore</h3>
              <p className="text-xs text-slate-500">
                All Launchdeck data lives safely in %APPDATA%\Launchdeck without touching your project Git repos.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => void handleExport()}
                className="h-9 px-3.5 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-100 flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Export JSON Backup
              </button>
              <button
                type="button"
                onClick={() => void handleImport()}
                className="h-9 px-3.5 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-100 flex items-center gap-2"
              >
                <Upload className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                Import & Restore Backup
              </button>
            </div>
          </section>

          {/* About & Updates */}
          <section className="pt-4 border-t border-[#242E3F] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">About & Updates</h3>
                <p className="text-xs text-slate-500">
                  Launchdeck <span className="font-mono text-slate-300">v{appVersion}</span> · Automatically listens for new releases every 15 min, downloads in the background, and updates silently on restart.
                </p>
              </div>
              <button
                type="button"
                disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
                onClick={() => void handleCheckUpdates()}
                className="h-8 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-100 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${updateStatus.state === 'checking' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Check for Updates
              </button>
            </div>

            <div className="rounded-md bg-[#0B0E13] border border-[#242E3F] px-3.5 py-3 space-y-2.5 text-xs">
              {updateStatus.state === 'idle' && (
                <span className="text-slate-400">Ready to check GitHub Releases for new versions.</span>
              )}
              {updateStatus.state === 'dev-mode' && (
                <span className="text-slate-400">
                  Running in development mode. Auto-updates are active in packaged NSIS builds.
                </span>
              )}
              {updateStatus.state === 'checking' && (
                <span className="text-slate-300">Checking GitHub Releases for updates...</span>
              )}
              {updateStatus.state === 'not-available' && (
                <span className="text-emerald-300">
                  You are up to date (v{updateStatus.version}).
                </span>
              )}
              {updateStatus.state === 'available' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-300 font-medium">
                    Update v{updateStatus.version} found — downloading automatically...
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDownloadUpdate()}
                    className="h-8 px-3 rounded bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download Now
                  </button>
                </div>
              )}
              {updateStatus.state === 'downloading' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-slate-300 font-mono text-[11px]">
                    <span>Downloading update...</span>
                    <span>{updateStatus.percent}%</span>
                  </div>
                  <div className="w-full h-2 rounded bg-[#161C26] overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-150"
                      style={{ width: `${Math.min(100, Math.max(0, updateStatus.percent))}%` }}
                    />
                  </div>
                </div>
              )}
              {updateStatus.state === 'downloaded' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-300 font-medium">
                    Launchdeck v{updateStatus.version} is ready to install.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleInstallUpdate()}
                    className="h-8 px-3.5 rounded bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs"
                  >
                    Restart & Install Update
                  </button>
                </div>
              )}
              {updateStatus.state === 'error' && (
                <span className="text-red-400 font-mono break-all">
                  Update check failed: {updateStatus.message}
                </span>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
