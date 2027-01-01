import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Gauge,
  GitBranch,
  PanelLeft,
  RefreshCw,
  Search,
  Settings
} from 'lucide-react';
import { useLauncherStore } from '../store/useLauncherStore';
import { formatRelativeDate } from '../utils/format';

export const TopBar: React.FC = () => {
  const {
    projects,
    selectedProjectId,
    selectProject,
    sidebarCollapsed,
    toggleSidebar,
    setSettingsModalOpen,
    setCommandPaletteOpen,
    rescanFolders,
    rescanning,
    runningStates,
    gitByProject,
    updateStatus,
    agentAvailable,
    agentUsage,
    refreshAgentUsage,
    liveAgentStates,
    refreshLiveAgentStates
  } = useLauncherStore();
  const refreshedTurns = useRef<Record<string, number>>({});
  const usagePanelRef = useRef<HTMLDivElement>(null);
  const [usagePanelOpen, setUsagePanelOpen] = useState(false);

  useEffect(() => {
    if (!agentAvailable) return;
    const timer = setTimeout(() => void refreshAgentUsage(), 2500);
    return () => clearTimeout(timer);
  }, [agentAvailable, refreshAgentUsage]);

  useEffect(() => {
    if (!agentAvailable) return;
    let shouldRefresh = false;
    for (const state of Object.values(liveAgentStates)) {
      const previous = refreshedTurns.current[state.projectId] ?? 0;
      if (state.status === 'starting' && state.turnCount === 0) {
        refreshedTurns.current[state.projectId] = -1;
        continue;
      }
      if (state.status === 'idle' && state.turnCount > previous) {
        refreshedTurns.current[state.projectId] = state.turnCount;
        shouldRefresh = true;
      }
    }
    if (shouldRefresh) void refreshAgentUsage();
  }, [agentAvailable, liveAgentStates, refreshAgentUsage]);

  useEffect(() => {
    const dismiss = (event: MouseEvent) => {
      if (!usagePanelRef.current?.contains(event.target as Node)) setUsagePanelOpen(false);
    };
    document.addEventListener('mousedown', dismiss);
    return () => document.removeEventListener('mousedown', dismiss);
  }, []);

  const runningCount = Object.keys(runningStates).length;
  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );
  const activeGit = activeProject ? gitByProject[activeProject.id] : undefined;
  const isActiveRunning = activeProject ? Boolean(runningStates[activeProject.id]) : false;

  return (
    <header className="h-11 shrink-0 bg-[#111113] flex items-center justify-between px-3 pr-36 select-none app-drag">
      {/* Left: Collapse, Brand, Active Project & Quiet Status Pill */}
      <div className="flex items-center gap-2 min-w-0 app-no-drag">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="h-7 w-7 rounded-[8px] text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#19191D] flex items-center justify-center transition-colors"
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => selectProject(null)}
          className="flex items-center gap-2 px-2 py-1 rounded-[8px] hover:bg-[#19191D] transition-colors shrink-0"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <defs>
              <linearGradient id="ld-copper" x1="10" y1="6" x2="26" y2="26" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F49A56" />
                <stop offset="100%" stopColor="#CE6026" />
              </linearGradient>
            </defs>
            <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" fill="#1C1C22" stroke="rgba(255,255,255,0.09)" strokeWidth="1.2" />
            <rect x="6" y="11" width="2.2" height="10" rx="1.1" fill="#9297A3" />
            <rect x="9.8" y="8.5" width="2.8" height="15" rx="1.4" fill="#EAECEF" />
            <path d="M15.4 9.5C15.4 8.55 16.45 7.98 17.25 8.48L25.4 13.98C26.1 14.45 26.1 15.55 25.4 16.02L17.25 21.52C16.45 22.02 15.4 21.45 15.4 20.5V9.5Z" fill="url(#ld-copper)" />
          </svg>
          <span className="text-[13px] font-semibold tracking-tight text-[#EAECEF]">Launchdeck</span>
        </button>

        {activeProject && (
          <div className="hidden md:flex items-center gap-2 min-w-0">
            <span className="text-[#646975] text-xs">/</span>
            <span className="text-[13px] font-medium text-[#EAECEF] truncate max-w-[180px]">
              {activeProject.name}
            </span>

            {/* Quiet inline status pill */}
            {(activeGit?.isRepo || activeProject.lastAgentSyncAt || isActiveRunning) && (
              <div className="hidden lg:inline-flex items-center gap-2 px-2.5 h-6 rounded-full bg-[#19191D] text-[11px] text-[#9297A3] font-mono">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isActiveRunning
                      ? '#3FB984'
                      : activeGit?.dirtyCount
                        ? '#E5A93B'
                        : '#3FB984'
                  }}
                  aria-hidden="true"
                />
                {activeGit?.isRepo && (
                  <span className="inline-flex items-center gap-1 text-[#EAECEF]">
                    <GitBranch className="w-3 h-3 text-[#646975]" aria-hidden="true" />
                    {activeGit.branch}
                    <span className={activeGit.dirtyCount > 0 ? 'text-[#E5A93B]' : 'text-[#9297A3]'}>
                      · {activeGit.dirtyCount > 0 ? `${activeGit.dirtyCount} mod` : 'clean'}
                    </span>
                  </span>
                )}
                {activeProject.lastAgentSyncAt && (
                  <span className="text-[#646975]">
                    {activeGit?.isRepo ? '· ' : ''}Synced {formatRelativeDate(activeProject.lastAgentSyncAt)}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {!activeProject && runningCount > 0 && (
          <span className="inline-flex items-center gap-1.5 px-2.5 h-6 rounded-full bg-[#19191D] text-[11px] font-mono text-[#3FB984]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
            {runningCount} running
          </span>
        )}
      </div>

      {/* Right: Update Pill, Compact Ctrl+K, Rescan, Settings */}
      <div className="flex items-center gap-1.5 shrink-0 app-no-drag">
        {agentAvailable && agentUsage?.supported && agentUsage.buckets.length > 0 && (() => {
          const remaining = Math.round(Math.min(...agentUsage.buckets.map((bucket) => bucket.remainingPercent)));
          const tone = remaining < 10 ? 'text-[#E05252]' : remaining < 25 ? 'text-[#E5A93B]' : 'text-[#9297A3]';
          const sessions = Object.values(liveAgentStates).filter((state) => state.sessionActive);
          return (
            <div className="relative" ref={usagePanelRef}>
              <button
                type="button"
                aria-expanded={usagePanelOpen}
                aria-label={`Antigravity quota: ${remaining}% remaining; ${sessions.length} live sessions`}
                onClick={() => {
                  const opening = !usagePanelOpen;
                  setUsagePanelOpen(opening);
                  if (opening) {
                    void refreshAgentUsage();
                    void refreshLiveAgentStates();
                  }
                }}
                title={`${remaining}% remaining`}
                className={`h-7 px-2 rounded-full bg-[#19191D] text-[10px] font-mono inline-flex items-center gap-1.5 hover:bg-[#25252C] ${tone}`}
              >
                <Gauge className="w-3 h-3" aria-hidden="true" />{remaining}% left<span className="text-[#646975]">·</span>{sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
              </button>
              {usagePanelOpen && (
                <div className="absolute right-0 top-full mt-2 w-[min(340px,calc(100vw-24px))] rounded-[12px] bg-[#202026] border border-white/[0.08] shadow-2xl p-3 z-50 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#EAECEF]">Antigravity usage</h3>
                    <button type="button" onClick={() => void refreshAgentUsage()} className="text-[10px] text-[#9297A3] hover:text-white">Refresh</button>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {agentUsage.buckets.map((bucket) => (
                      <div key={`${bucket.group}-${bucket.resetAt ?? ''}`} className="flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-[#9297A3]">{bucket.group}</span>
                        <span className={`shrink-0 font-mono ${bucket.remainingPercent < 10 ? 'text-[#E05252]' : bucket.remainingPercent < 25 ? 'text-[#E5A93B]' : 'text-[#EAECEF]'}`}>{bucket.remainingPercent.toFixed(bucket.remainingPercent % 1 ? 1 : 0)}% left</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] font-medium text-[#EAECEF]">Live sessions ({sessions.length})</div>
                    {sessions.length === 0 ? (
                      <p className="mt-1 text-[11px] text-[#646975]">No warm or running sessions.</p>
                    ) : (
                      <div className="mt-1.5 space-y-1">
                        {sessions.map((session) => {
                          const project = projects.find((candidate) => candidate.id === session.projectId);
                          return <button key={session.projectId} type="button" onClick={() => { selectProject(session.projectId); setUsagePanelOpen(false); }} className="w-full rounded-[8px] px-2 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[#292930]">
                            <span className="min-w-0"><span className="block truncate text-[11px] text-[#EAECEF]">{project?.name ?? session.projectId}</span><span className="block truncate text-[10px] text-[#9297A3]">{session.model || 'Default model'} · Turn {session.turnCount}/{session.maxTurns}</span></span>
                            <span className={`shrink-0 text-[10px] ${session.status === 'streaming' || session.status === 'starting' ? 'text-[#3FB984]' : 'text-[#9297A3]'}`}>{session.status === 'streaming' || session.status === 'starting' ? 'Running' : session.status === 'error' ? 'Error' : 'Idle'}</span>
                          </button>;
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
        {updateStatus.state === 'downloading' && (
          <span
            title="Downloading Launchdeck update in background"
            className="h-7 px-2.5 rounded-full bg-[#19191D] text-[11px] font-mono text-[#EA8949] flex items-center"
          >
            Updating {updateStatus.percent}%
          </span>
        )}

        {updateStatus.state === 'downloaded' && (
          <button
            type="button"
            onClick={() => void window.launchdeck.installUpdate()}
            title={`Restart Launchdeck to silently apply v${updateStatus.version}`}
            className="h-7 px-3 rounded-full bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 transition-colors"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Restart to Update</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="Quick Launcher (Ctrl+K)"
          className="h-7 px-2.5 rounded-full bg-[#19191D] hover:bg-[#25252C] text-xs text-[#9297A3] hover:text-[#EAECEF] flex items-center gap-2 transition-colors"
        >
          <Search className="w-3.5 h-3.5 text-[#646975]" aria-hidden="true" />
          <span className="hidden sm:inline text-[12px]">Search</span>
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#25252C] text-[#9297A3]">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => void rescanFolders()}
          disabled={rescanning}
          aria-label="Rescan watched folders"
          title="Rescan watched folders"
          className="h-7 w-7 rounded-full bg-[#19191D] hover:bg-[#25252C] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          aria-label="Open Settings"
          title="Settings"
          className="h-7 w-7 rounded-full bg-[#19191D] hover:bg-[#25252C] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
