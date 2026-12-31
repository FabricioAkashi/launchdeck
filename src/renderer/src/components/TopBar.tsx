import React from 'react';
import { ArrowUpCircle, Home, PanelLeft, Plus, RefreshCw, Search, Settings } from 'lucide-react';
import { useLauncherStore } from '../store/useLauncherStore';

export const TopBar: React.FC = () => {
  const {
    selectedProjectId,
    selectProject,
    sidebarCollapsed,
    toggleSidebar,
    setAddModalOpen,
    setSettingsModalOpen,
    setCommandPaletteOpen,
    rescanFolders,
    rescanning,
    runningStates,
    updateStatus
  } = useLauncherStore();

  const runningCount = Object.keys(runningStates).length;

  return (
    <header className="h-11 shrink-0 bg-[#10141B] border-b border-[#242E3F] flex items-center justify-between px-3 pr-36 select-none app-drag">
      <div className="flex items-center gap-2 app-no-drag">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#1C2431] transition-colors"
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => selectProject(null)}
          className={`flex items-center gap-2 px-2 py-1 rounded-md transition-colors ${
            selectedProjectId === null
              ? 'text-slate-100 bg-[#161C26] border border-[#242E3F]'
              : 'text-slate-300 hover:text-slate-100 hover:bg-[#1C2431] border border-transparent'
          }`}
        >
          <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
            <Home className="w-3 h-3" aria-hidden="true" />
          </span>
          <span className="text-sm font-semibold tracking-tight">Launchdeck</span>
        </button>

        {runningCount > 0 && (
          <span className="ml-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono bg-emerald-950/70 text-emerald-300 border border-emerald-800/70">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            {runningCount} running
          </span>
        )}
      </div>

      {/* Center Command Palette Trigger */}
      <div className="flex-1 max-w-md mx-4 app-no-drag">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="w-full h-7 px-2.5 rounded-md bg-[#0B0E13] border border-[#242E3F] hover:border-[#334155] flex items-center justify-between text-xs text-slate-400 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            <span className="truncate">Jump to project, launch, or run command...</span>
          </span>
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#161C26] border border-[#242E3F] text-slate-400 shrink-0 ml-2">
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Right Action Buttons */}
      <div className="flex items-center gap-1.5 app-no-drag">
        {updateStatus.state === 'downloading' && (
          <span
            title="Downloading Launchdeck update in background"
            className="h-7 px-2 rounded-md bg-[#161C26] border border-[#242E3F] text-[11px] font-mono text-sky-300 flex items-center gap-1.5"
          >
            Updating {updateStatus.percent}%
          </span>
        )}

        {updateStatus.state === 'downloaded' && (
          <button
            type="button"
            onClick={() => void window.launchdeck.installUpdate()}
            title={`Restart Launchdeck to silently apply v${updateStatus.version}`}
            className="h-7 px-2.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/60 text-emerald-300 font-semibold text-xs flex items-center gap-1.5 transition-colors"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Restart to Update</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void rescanFolders()}
          disabled={rescanning}
          title="Rescan watched folders"
          className="h-7 px-2.5 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span className="hidden sm:inline">Rescan</span>
        </button>

        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="h-7 px-2.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs flex items-center gap-1 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Project</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          aria-label="Open Settings"
          title="Settings"
          className="h-7 w-7 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-slate-300 hover:text-slate-100 flex items-center justify-center transition-colors"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
