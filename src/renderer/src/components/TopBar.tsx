import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Gauge,
  GitBranch,
  PanelLeft,
  RefreshCw,
  Search,
  Settings,
  X
} from 'lucide-react';
import { useLauncherStore } from '../store/useLauncherStore';
import { formatRelativeDate } from '../utils/format';

function formatResetCountdown(resetAt: string | null | undefined): {
  label: string;
  exactLocal: string;
} | null {
  if (!resetAt) return null;
  const targetMs = Date.parse(resetAt);
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - Date.now();
  const exactLocal = new Date(targetMs).toLocaleString();
  if (diffMs <= 0) {
    return { label: 'Resets soon', exactLocal };
  }
  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return { label: `Resets in ${days}d ${hours}h`, exactLocal };
  }
  if (hours > 0) {
    return { label: `Resets in ${hours}h ${mins}m`, exactLocal };
  }
  return { label: `Resets in ${mins}m`, exactLocal };
}

const MANUAL_REFRESH_COOLDOWN_MS = 5000;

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
    refreshLiveAgentStates,
    selectConversation,
    pushPreviewOverlay,
    popPreviewOverlay,
    pushToast
  } = useLauncherStore();

  const refreshedTurns = useRef<Record<string, number>>({});
  const usagePanelRef = useRef<HTMLDivElement>(null);
  const lastManualRefreshRef = useRef<number>(0);
  const [usagePanelOpen, setUsagePanelOpen] = useState(false);
  const [refreshingUsage, setRefreshingUsage] = useState(false);
  const [endingSessionId, setEndingSessionId] = useState<string | null>(null);
  const [endingAllSessions, setEndingAllSessions] = useState(false);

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

  // Suspend native WebContentsView while popover is open + close on outside click or Esc
  useEffect(() => {
    if (!usagePanelOpen) return;
    pushPreviewOverlay();

    const onMouseDown = (event: MouseEvent) => {
      if (!usagePanelRef.current?.contains(event.target as Node)) {
        setUsagePanelOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setUsagePanelOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      popPreviewOverlay();
    };
  }, [usagePanelOpen, pushPreviewOverlay, popPreviewOverlay]);

  const runningCount = Object.keys(runningStates).length;
  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );
  const activeGit = activeProject ? gitByProject[activeProject.id] : undefined;
  const isActiveRunning = activeProject ? Boolean(runningStates[activeProject.id]) : false;

  const activeSessions = useMemo(
    () => Object.values(liveAgentStates).filter((state) => state.sessionActive),
    [liveAgentStates]
  );

  const hasUsageBuckets = Boolean(agentUsage?.supported && agentUsage.buckets.length > 0);
  const showQuotaPill = agentAvailable || activeSessions.length > 0;
  const lowestRemaining = hasUsageBuckets
    ? Math.min(...agentUsage!.buckets.map((bucket) => bucket.remainingPercent))
    : null;
  const lowestRemainingRounded = lowestRemaining !== null ? Math.round(lowestRemaining) : null;

  const quotaTone =
    lowestRemainingRounded === null
      ? agentUsage?.rawError
        ? 'text-[#E5A93B]'
        : 'text-[#9297A3]'
      : lowestRemainingRounded < 10
        ? 'text-[#E05252]'
        : lowestRemainingRounded < 25
          ? 'text-[#E5A93B]'
          : 'text-[#9297A3]';

  const progressColor =
    lowestRemainingRounded === null
      ? '#646975'
      : lowestRemainingRounded < 10
        ? '#E05252'
        : lowestRemainingRounded < 25
          ? '#E5A93B'
          : '#3FB984';

  const handleManualUsageRefresh = async () => {
    const now = Date.now();
    if (refreshingUsage || now - lastManualRefreshRef.current < MANUAL_REFRESH_COOLDOWN_MS) {
      return;
    }
    lastManualRefreshRef.current = now;
    setRefreshingUsage(true);
    try {
      await Promise.all([refreshAgentUsage(), refreshLiveAgentStates()]);
    } finally {
      setRefreshingUsage(false);
    }
  };

  const handleEndSession = async (projectId: string) => {
    setEndingSessionId(projectId);
    try {
      await window.launchdeck.endLiveAgentSession(projectId);
      await refreshLiveAgentStates();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setEndingSessionId(null);
    }
  };

  const handleEndAllSessions = async () => {
    setEndingAllSessions(true);
    try {
      await window.launchdeck.endAllLiveAgentSessions();
      await refreshLiveAgentStates();
      pushToast('Ended all live agent sessions.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setEndingAllSessions(false);
    }
  };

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
          className="h-7 w-7 rounded-[7px] text-[#9297A3] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center transition-colors"
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => selectProject(null)}
          className="flex items-center gap-2 px-1.5 py-1 rounded-[7px] hover:bg-white/[0.06] transition-colors shrink-0"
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
            <span className="text-[#4B505B] text-xs select-none">/</span>
            <span className="text-[13px] font-medium text-[#EAECEF] truncate max-w-[180px]">
              {activeProject.name}
            </span>

            {activeGit?.isRepo && (
              <>
                <span className="hidden lg:block w-px h-3.5 bg-white/[0.08] mx-0.5" aria-hidden="true" />
                <div
                  title={
                    activeGit.dirtyCount > 0
                      ? `${activeGit.branch} · ${activeGit.dirtyCount} uncommitted changes`
                      : `${activeGit.branch} · clean working tree`
                  }
                  className="hidden lg:inline-flex items-center gap-1.5 text-[11px] font-mono text-[#9297A3] min-w-0"
                >
                  <GitBranch className="w-3 h-3 text-[#646975] shrink-0" aria-hidden="true" />
                  <span className="text-[#C8CCD6] truncate max-w-[130px]">{activeGit.branch}</span>
                  {activeGit.dirtyCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#E5A93B] shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#E5A93B]" aria-hidden="true" />
                      {activeGit.dirtyCount}
                    </span>
                  )}
                </div>
              </>
            )}

            {isActiveRunning && (
              <span className="hidden lg:inline-flex items-center gap-1.5 text-[11px] font-mono text-[#3FB984] ml-1 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
                running
              </span>
            )}
          </div>
        )}

        {!activeProject && runningCount > 0 && (
          <>
            <span className="w-px h-3.5 bg-white/[0.08] mx-0.5" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#3FB984]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
              {runningCount} running
            </span>
          </>
        )}
      </div>

      {/* Right: Flat native titlebar controls */}
      <div className="flex items-center gap-1 shrink-0 app-no-drag">
        {showQuotaPill && (
          <div className="relative" ref={usagePanelRef}>
            <button
              type="button"
              aria-expanded={usagePanelOpen}
              aria-label={
                lowestRemainingRounded !== null
                  ? `Antigravity quota: ${lowestRemainingRounded}% remaining; ${activeSessions.length} live sessions`
                  : `Antigravity sessions: ${activeSessions.length} active`
              }
              onClick={() => {
                const opening = !usagePanelOpen;
                setUsagePanelOpen(opening);
                if (opening) {
                  void refreshLiveAgentStates();
                  if (agentAvailable) {
                    const now = Date.now();
                    if (now - lastManualRefreshRef.current >= MANUAL_REFRESH_COOLDOWN_MS) {
                      lastManualRefreshRef.current = now;
                      void refreshAgentUsage();
                    }
                  }
                }
              }}
              title={
                lowestRemainingRounded !== null
                  ? `${lowestRemainingRounded}% remaining · Click for details & active sessions`
                  : 'Click for Antigravity quota & active sessions'
              }
              className={`h-7 px-2 rounded-[7px] text-[11px] font-mono inline-flex items-center gap-1.5 hover:bg-white/[0.06] transition-colors ${
                usagePanelOpen ? 'bg-white/[0.08] text-[#EAECEF]' : quotaTone
              }`}
            >
              <Gauge className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
              {lowestRemainingRounded !== null ? (
                <span>{lowestRemainingRounded}%</span>
              ) : agentUsage?.rawError ? (
                <span>Quota</span>
              ) : (
                <span>Agent</span>
              )}
              {activeSessions.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[#C4B5FD] pl-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#A78BFA]" aria-hidden="true" />
                  {activeSessions.length}
                </span>
              )}
            </button>

            {usagePanelOpen && (
              <div
                role="dialog"
                aria-label="Antigravity Quota & Active Sessions"
                className="ld-enter-popover absolute right-0 top-full mt-2 w-[min(360px,calc(100vw-24px))] rounded-[12px] bg-[#202026] border border-white/[0.08] shadow-2xl p-3.5 z-50 text-left space-y-3"
              >
                {/* Header & Refresh */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#EAECEF]">Antigravity Quota</h3>
                    {agentUsage?.fetchedAt && (
                      <p className="text-[10px] text-[#646975]">
                        Updated {formatRelativeDate(agentUsage.fetchedAt)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={refreshingUsage}
                    onClick={() => void handleManualUsageRefresh()}
                    className="h-6 px-2 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[10.5px] text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${refreshingUsage ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh
                  </button>
                </div>

                {/* Quota Headline + Progress Bar + Per-Bucket Breakdown */}
                {hasUsageBuckets && lowestRemainingRounded !== null ? (
                  <div className="space-y-2.5">
                    <div className="rounded-[10px] bg-[#19191D] p-2.5 space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#EAECEF]">
                          {lowestRemainingRounded}% remaining
                        </span>
                        <span className="font-mono text-[10px] text-[#9297A3]">
                          {100 - lowestRemainingRounded}% used · lowest bucket
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#111113] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.max(2, Math.min(100, lowestRemainingRounded))}%`,
                            backgroundColor: progressColor
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
                      {agentUsage!.buckets.map((bucket) => {
                        const pct = Math.max(0, Math.min(100, bucket.remainingPercent));
                        const reset = formatResetCountdown(bucket.resetAt);
                        const barColor =
                          pct < 10 ? '#E05252' : pct < 25 ? '#E5A93B' : '#3FB984';
                        return (
                          <div
                            key={`${bucket.group}-${bucket.resetAt ?? ''}`}
                            className="space-y-1 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#EAECEF] truncate">{bucket.group}</span>
                              <span
                                className={`shrink-0 font-mono ${
                                  pct < 10
                                    ? 'text-[#E05252]'
                                    : pct < 25
                                      ? 'text-[#E5A93B]'
                                      : 'text-[#EAECEF]'
                                }`}
                              >
                                {pct.toFixed(pct % 1 ? 1 : 0)}% left
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex-1 h-1 rounded-full bg-[#111113] overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{ width: `${Math.max(2, pct)}%`, backgroundColor: barColor }}
                                />
                              </div>
                              {reset && (
                                <span
                                  title={`Resets at ${reset.exactLocal}`}
                                  className="shrink-0 font-mono text-[10px] text-[#646975] cursor-help"
                                >
                                  {reset.label}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[10px] bg-[#19191D] p-2.5 flex items-start gap-2 text-[11px] text-[#9297A3]">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#E5A93B] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[#EAECEF] font-medium">
                        {!agentAvailable
                          ? 'Antigravity CLI not detected'
                          : agentUsage?.rawError
                            ? 'Could not fetch quota'
                            : 'Quota breakdown unavailable'}
                      </div>
                      <p className="text-[10.5px] text-[#646975] break-words">
                        {!agentAvailable
                          ? 'Install agy from antigravity.google/cli or set its path in Agent Settings.'
                          : agentUsage?.rawError
                            ? agentUsage.rawError
                            : 'Run "agy" in a terminal to verify sign-in, or click Refresh.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Active Live Sessions */}
                <div className="pt-2.5 border-t border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#EAECEF]">
                      Active Live Sessions ({activeSessions.length})
                    </span>
                    {activeSessions.length > 0 && (
                      <button
                        type="button"
                        disabled={endingAllSessions}
                        onClick={() => void handleEndAllSessions()}
                        className="text-[10.5px] text-[#E05252] hover:text-[#F07878] disabled:opacity-50"
                      >
                        {endingAllSessions ? 'Ending...' : 'End All'}
                      </button>
                    )}
                  </div>

                  {activeSessions.length === 0 ? (
                    <p className="text-[11px] text-[#646975]">No warm or running agy.exe workers.</p>
                  ) : (
                    <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                      {activeSessions.map((session) => {
                        const project = projects.find((candidate) => candidate.id === session.projectId);
                        const isBusy =
                          session.status === 'streaming' || session.status === 'starting';
                        return (
                          <div
                            key={session.projectId}
                            className="rounded-[8px] bg-[#19191D] px-2 py-1.5 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                selectProject(session.projectId, 'chat');
                                if (session.threadId) {
                                  void selectConversation(session.projectId, session.threadId);
                                }
                                setUsagePanelOpen(false);
                              }}
                              className="min-w-0 flex-1 text-left group"
                            >
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    isBusy ? 'bg-[#3FB984] animate-pulse' : 'bg-[#A78BFA]'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="truncate text-[11px] font-medium text-[#EAECEF] group-hover:text-[#EA8949]">
                                  {project?.name ?? session.projectId}
                                </span>
                              </div>
                              <div className="truncate text-[10px] text-[#646975] font-mono pl-3">
                                {session.model || 'Default'} · Turn {session.turnCount}/{session.maxTurns} ·{' '}
                                {isBusy ? 'Running' : session.status === 'error' ? 'Error' : 'Idle'}
                              </div>
                            </button>

                            <button
                              type="button"
                              disabled={endingSessionId === session.projectId}
                              onClick={() => void handleEndSession(session.projectId)}
                              title={`End live session for ${project?.name ?? session.projectId}`}
                              className="h-6 px-2 rounded-[6px] bg-[#25252C] hover:bg-[#E05252]/20 text-[10px] text-[#9297A3] hover:text-[#F9B4B4] inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                            >
                              <X className="w-2.5 h-2.5" aria-hidden="true" />
                              End
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Footer Link to Agent Settings */}
                <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setUsagePanelOpen(false);
                      setSettingsModalOpen(true, 'agent');
                    }}
                    className="text-[11px] text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1.5"
                  >
                    <Settings className="w-3 h-3" aria-hidden="true" />
                    Agent Settings
                  </button>
                  <span className="font-mono text-[10px] text-[#646975]">Esc to close</span>
                </div>
              </div>
            )}
          </div>
        )}

        {updateStatus.state === 'downloading' && (
          <span
            title="Downloading Launchdeck update in background"
            className="h-7 px-2 rounded-[7px] text-[11px] font-mono text-[#EA8949] flex items-center"
          >
            Updating {updateStatus.percent}%
          </span>
        )}

        {updateStatus.state === 'downloaded' && (
          <button
            type="button"
            onClick={() => void window.launchdeck.installUpdate()}
            title={`Restart Launchdeck to silently apply v${updateStatus.version}`}
            className="h-7 px-2.5 rounded-[7px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 transition-colors"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Restart to Update</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="Quick Launcher (Ctrl+K)"
          className="h-7 w-7 sm:w-[168px] px-2 rounded-[7px] bg-[#19191D] hover:bg-[#202026] border border-white/[0.06] hover:border-white/[0.11] text-xs text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center sm:justify-between gap-2 transition-colors mx-0.5"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#646975] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline text-[11.5px] text-[#646975]">Search...</span>
          </span>
          <kbd className="hidden sm:inline font-mono text-[9.5px] px-1.5 py-0.5 rounded-[5px] bg-[#25252C] text-[#9297A3]">
            Ctrl+K
          </kbd>
        </button>

        <span className="w-px h-3.5 bg-white/[0.08] mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={() => void rescanFolders()}
          disabled={rescanning}
          aria-label="Rescan watched folders"
          title="Rescan watched folders"
          className="h-7 w-7 rounded-[7px] text-[#9297A3] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center transition-colors disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          aria-label="Open Settings"
          title="Settings (Ctrl+,)"
          className="h-7 w-7 rounded-[7px] text-[#9297A3] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center transition-colors"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
