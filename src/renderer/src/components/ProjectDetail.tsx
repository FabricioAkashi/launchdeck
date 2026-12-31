import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  Clock,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Globe,
  Image as ImageIcon,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  Star,
  Terminal,
  AlertTriangle
} from 'lucide-react';
import type { LaunchTarget, Project, SecondaryAction } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
import { assetUrl, formatPlaytime, formatRelativeDate, KIND_LABEL, STATUS_META } from '../utils/format';
import { ProceduralCover } from './ProceduralCover';
import { ConfigTab } from './detail/ConfigTab';
import { LogsTab } from './detail/LogsTab';
import { OverviewTab } from './detail/OverviewTab';
import { PromptsTab } from './detail/PromptsTab';

export const ProjectDetail: React.FC<{ project: Project }> = ({ project }) => {
  const {
    runningStates,
    gitByProject,
    externalTools,
    activeDetailTab,
    setActiveDetailTab,
    selectProject,
    launchProject,
    stopProject,
    restartProject,
    toggleFavorite,
    refreshProjects,
    refreshGitStatus,
    pushToast
  } = useLauncherStore();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const running = runningStates[project.id];
  const isRunning = Boolean(running);
  const git = gitByProject[project.id];
  const heroSrc = assetUrl(project.heroImage ?? project.coverImage);
  const liveUrl = running?.detectedUrls[0] ?? project.url;
  const statusMeta = STATUS_META[project.status];

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleCaptureScreenshot = async () => {
    if (!liveUrl) {
      pushToast('Start the project or configure a URL first to capture a screenshot.', 'info');
      return;
    }
    setCapturing(true);
    try {
      await window.launchdeck.captureLiveScreenshot(project.id, liveUrl);
      await refreshProjects();
      pushToast('Captured live screenshot and updated hero banner.', 'success');
    } catch (err) {
      pushToast(
        `Screenshot failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setCapturing(false);
    }
  };

  const handleUploadHero = async () => {
    const updated = await window.launchdeck.pickAndSaveImage(project.id, 'hero');
    if (updated) {
      await refreshProjects();
      pushToast('Updated hero artwork.', 'success');
    }
  };

  const handleSecondaryAction = async (action: SecondaryAction) => {
    setDropdownOpen(false);
    try {
      await window.launchdeck.runSecondaryAction(project.id, action);
      if (action.kind === 'command') {
        setActiveDetailTab('logs');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleOpenTool = async (toolId: string) => {
    if (!project.rootPath) return;
    try {
      await window.launchdeck.openInTool(toolId, project.rootPath);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleSwitchLaunchTarget = async (nextTarget: LaunchTarget) => {
    if (nextTarget === project.launchTarget) return;
    await window.launchdeck.updateProject(project.id, { launchTarget: nextTarget });
    await refreshProjects();
  };

  const effectiveTarget: LaunchTarget =
    project.kind === 'url' ? 'url' : project.url ? project.launchTarget : 'local';
  const canSwitchTarget = project.kind !== 'url' && Boolean(project.url);

  const installedTools = externalTools.filter((t) => t.detected && t.commandOrPath);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto">
        {/* Hero Banner */}
        <div className="relative h-[260px] w-full bg-[#10141B] overflow-hidden border-b border-[#242E3F]">
          {heroSrc ? (
            <img
              src={heroSrc}
              alt={`${project.name} hero banner`}
              fetchPriority="high"
              className="w-full h-full object-cover"
            />
          ) : (
            <ProceduralCover project={project} variant="hero" className="w-full h-full" />
          )}

          {/* Scrim for guaranteed WCAG AA text contrast */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(180deg, rgba(11,14,19,0.45) 0%, rgba(11,14,19,0.68) 55%, rgba(11,14,19,0.97) 100%)'
            }}
          />

          {/* Top-left back button & Top-right artwork actions */}
          <div className="absolute top-4 left-5 right-5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => selectProject(null)}
              className="h-8 px-2.5 rounded-md bg-[#0B0E13]/80 hover:bg-[#161C26] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Library
            </button>

            <div className="flex items-center gap-2">
              {liveUrl && (
                <button
                  type="button"
                  onClick={() => void handleCaptureScreenshot()}
                  disabled={capturing}
                  title={`Capture live screenshot from ${liveUrl}`}
                  className="h-8 px-2.5 rounded-md bg-[#0B0E13]/80 hover:bg-[#161C26] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  {capturing ? 'Capturing...' : 'Capture Screenshot'}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleUploadHero()}
                className="h-8 px-2.5 rounded-md bg-[#0B0E13]/80 hover:bg-[#161C26] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                Set Artwork
              </button>

              <button
                type="button"
                onClick={() => void toggleFavorite(project)}
                aria-label={project.favorite ? 'Remove from favorites' : 'Add to favorites'}
                className={`h-8 w-8 rounded-md bg-[#0B0E13]/80 hover:bg-[#161C26] border border-[#242E3F] flex items-center justify-center transition-colors ${
                  project.favorite ? 'text-amber-400' : 'text-slate-400 hover:text-amber-300'
                }`}
              >
                <Star
                  className={`w-4 h-4 ${project.favorite ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Hero Bottom Title & Badges */}
          <div className="absolute bottom-5 left-6 right-6 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium border ${statusMeta.bg} ${statusMeta.text} ${statusMeta.border}`}
              >
                {statusMeta.label}
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#161C26]/90 text-slate-300 border border-[#242E3F]">
                {KIND_LABEL[project.kind]}
              </span>
              {project.aiTools.map((tool) => (
                <span
                  key={tool}
                  className="px-2 py-0.5 rounded text-[11px] bg-[#10141B]/90 text-slate-200 border border-[#334155]"
                >
                  {tool}
                </span>
              ))}
              {isRunning && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono bg-emerald-950/90 text-emerald-300 border border-emerald-500/50">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  RUNNING
                </span>
              )}
            </div>

            <h1 className="text-3xl font-bold text-slate-50 tracking-tight leading-tight">
              {project.name}
            </h1>
          </div>
        </div>

        {/* Steam-style Action & Stats Bar */}
        <div className="bg-[#10141B] border-b border-[#242E3F] px-6 py-4">
          <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-4">
            {/* Primary Launch Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative inline-flex" ref={dropdownRef}>
                {isRunning ? (
                  <button
                    type="button"
                    onClick={() => void stopProject(project.id)}
                    className={`h-11 px-6 bg-red-500 hover:bg-red-400 text-white font-bold text-sm tracking-wide flex items-center gap-2 transition-colors ${
                      project.secondaryActions.length > 0 ? 'rounded-l-md' : 'rounded-md'
                    }`}
                  >
                    <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                    STOP
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void launchProject(project.id)}
                    title={effectiveTarget === 'url' && project.url ? `Open ${project.url}` : 'Run local project'}
                    className={`h-11 px-7 bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-bold text-sm tracking-wide flex items-center gap-2 transition-colors ${
                      project.secondaryActions.length > 0 ? 'rounded-l-md' : 'rounded-md'
                    }`}
                  >
                    {effectiveTarget === 'url' ? (
                      <Globe className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    )}
                    RUN
                  </button>
                )}

                {project.secondaryActions.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDropdownOpen((v) => !v)}
                      aria-label="More launch actions"
                      aria-expanded={dropdownOpen}
                      className={`h-11 px-2.5 rounded-r-md border-l flex items-center justify-center transition-colors ${
                        isRunning
                          ? 'bg-red-600 hover:bg-red-500 text-white border-red-400/40'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-[#04130D] border-emerald-950/30'
                      }`}
                    >
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                    </button>

                    {dropdownOpen && (
                      <div className="absolute left-0 top-full mt-1.5 w-56 rounded-md bg-[#161C26] border border-[#334155] shadow-xl py-1 z-30">
                        {project.secondaryActions.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => void handleSecondaryAction(act)}
                            className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-[#1C2431] flex items-center justify-between gap-2"
                          >
                            <span className="truncate font-medium">{act.label}</span>
                            <span className="font-mono text-[10px] text-slate-500 uppercase">
                              {act.kind}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {canSwitchTarget && !isRunning && (
                <div
                  role="group"
                  aria-label="Run target"
                  className="h-11 p-1 rounded-md bg-[#0B0E13] border border-[#242E3F] inline-flex items-center gap-0.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => void handleSwitchLaunchTarget('local')}
                    aria-pressed={effectiveTarget === 'local'}
                    className={`h-full px-3 rounded flex items-center gap-1.5 transition-colors ${
                      effectiveTarget === 'local'
                        ? 'bg-[#1C2431] text-slate-100 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    Local
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchLaunchTarget('url')}
                    aria-pressed={effectiveTarget === 'url'}
                    className={`h-full px-3 rounded flex items-center gap-1.5 transition-colors ${
                      effectiveTarget === 'url'
                        ? 'bg-[#1C2431] text-sky-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    URL
                  </button>
                </div>
              )}

              {isRunning && (
                <button
                  type="button"
                  onClick={() => void restartProject(project.id)}
                  title="Restart project"
                  className="h-11 px-3.5 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Restart
                </button>
              )}
            </div>

            {/* Stats Strip */}
            <div className="flex flex-wrap items-center gap-6 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Playtime</div>
                <div className="mt-0.5 font-mono text-slate-200 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-slate-500" aria-hidden="true" />
                  {formatPlaytime(project.totalPlaySeconds)}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Last Played</div>
                <div className="mt-0.5 font-mono text-slate-200">
                  {formatRelativeDate(project.lastPlayedAt)}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Launches</div>
                <div className="mt-0.5 font-mono text-slate-200">{project.launchCount}</div>
              </div>

              {git?.isRepo && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    Git
                    <button
                      type="button"
                      onClick={() => void refreshGitStatus(project.id)}
                      aria-label="Refresh git status"
                      className="text-slate-500 hover:text-slate-200"
                    >
                      <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-0.5 font-mono flex items-center gap-2">
                    <span className="text-slate-200 inline-flex items-center gap-1">
                      <GitBranch className="w-3 h-3 text-slate-400" aria-hidden="true" />
                      {git.branch}
                    </span>
                    {git.dirtyCount > 0 ? (
                      <span className="text-amber-400">{git.dirtyCount} modified</span>
                    ) : (
                      <span className="text-emerald-400">clean</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick-Open Tools Strip */}
          {(project.rootPath || git?.remoteUrl || project.url) && (
            <div className="max-w-[1400px] mx-auto mt-3.5 pt-3.5 border-t border-[#242E3F]/80 flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-slate-500 mr-1">Open in:</span>
              {project.rootPath &&
                installedTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => void handleOpenTool(tool.id)}
                    className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors"
                  >
                    <Terminal className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    {tool.name}
                  </button>
                ))}

              {project.rootPath && (
                <button
                  type="button"
                  onClick={() => void window.launchdeck.openFolder(project.rootPath!)}
                  className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors"
                >
                  <FolderOpen className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  Explorer
                </button>
              )}

              {git?.remoteUrl && (
                <button
                  type="button"
                  onClick={() => void window.launchdeck.openUrl(git.remoteUrl!)}
                  className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3 h-3 text-sky-400" aria-hidden="true" />
                  GitHub / Remote
                </button>
              )}

              {project.url && (
                <button
                  type="button"
                  onClick={() => void window.launchdeck.openUrl(project.url!)}
                  className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  Live URL
                </button>
              )}
            </div>
          )}
        </div>

        {/* Section Tabs */}
        <div className="bg-[#0B0E13] border-b border-[#242E3F] px-6 sticky top-0 z-10">
          <div className="max-w-[1400px] mx-auto flex items-center gap-1" role="tablist">
            {(
              [
                ['overview', 'Overview'],
                ['logs', 'Logs'],
                ['prompts', 'Prompts & Notes'],
                ['config', 'Config']
              ] as const
            ).map(([tabId, label]) => {
              const active = activeDetailTab === tabId;
              const hasConflict = tabId === 'logs' && Boolean(running?.portConflict);
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveDetailTab(tabId)}
                  className={`px-4 py-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-2 ${
                    active
                      ? 'border-emerald-400 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                  {tabId === 'logs' && isRunning && !hasConflict && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  )}
                  {hasConflict && (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-label="Port conflict" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Tab Content */}
        <div className="max-w-[1400px] mx-auto p-6">
          {activeDetailTab === 'overview' && <OverviewTab project={project} />}
          {activeDetailTab === 'logs' && <LogsTab project={project} />}
          {activeDetailTab === 'prompts' && <PromptsTab project={project} />}
          {activeDetailTab === 'config' && <ConfigTab project={project} />}
        </div>
      </div>
    </div>
  );
};
