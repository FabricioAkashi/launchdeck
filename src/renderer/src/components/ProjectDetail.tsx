import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Copy,
  Code2,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Image as ImageIcon,
  Monitor,
  Radio,
  RotateCw,
  Send,
  Square,
  Smartphone,
  Star,
  Terminal,
  X
} from 'lucide-react';
import type { AgentDispatchMode, PreviewBounds, Project } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
import { assetUrl, STATUS_META } from '../utils/format';
import { ProceduralCover } from './ProceduralCover';
import { ProjectInspector } from './ProjectInspector';
import { ConfigTab } from './detail/ConfigTab';
import { LogsTab } from './detail/LogsTab';
import { OverviewTab } from './detail/OverviewTab';
import { PromptsTab } from './detail/PromptsTab';

export const ProjectDetail: React.FC<{ project: Project }> = ({ project }) => {
  const {
    runningStates,
    gitByProject,
    externalTools,
    settings,
    activeDetailTab,
    setActiveDetailTab,
    toggleFavorite,
    refreshProjects,
    previewSuspended,
    agentAvailable,
    agentModels,
    agentUsage,
    liveAgentStates,
    refreshAgentModels,
    pendingPromptDraft,
    setPendingPromptDraft,
    pushToast
  } = useLauncherStore();

  const [capturing, setCapturing] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [dispatchMode, setDispatchMode] = useState<AgentDispatchMode>(settings.defaultDispatchMode);
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [quotaNeedsConfirm, setQuotaNeedsConfirm] = useState(false);
  const [liveDrawerExpanded, setLiveDrawerExpanded] = useState(false);
  const [selectedModel, setSelectedModel] = useState(settings.liveAgent.defaultModel);
  const [selectedEffort, setSelectedEffort] = useState(settings.liveAgent.defaultEffort);
  const [preferSingleAgentHint, setPreferSingleAgentHint] = useState(settings.liveAgent.preferSingleAgentHint);

  // Opt-in Live Preview (WebContentsView) state — defaults to static Cover (0 MB overhead)
  const [previewMode, setPreviewMode] = useState<'cover' | 'live'>('cover');
  const [viewportMode, setViewportMode] = useState<'desktop' | 'mobile'>('desktop');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const stageScrollRef = useRef<HTMLDivElement>(null);
  const previewTargetRef = useRef<HTMLDivElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const rafRef = useRef<number | null>(null);

  const running = runningStates[project.id];
  const liveState = liveAgentStates[project.id];
  const showLiveOutput = liveDrawerExpanded;
  const liveTurnRunning = liveState?.status === 'starting' || liveState?.status === 'streaming';
  const lowestQuota = agentUsage?.supported && agentUsage.buckets.length
    ? Math.min(...agentUsage.buckets.map((bucket) => bucket.remainingPercent))
    : 100;
  const isRunning = Boolean(running);
  const git = gitByProject[project.id];
  const heroSrc = assetUrl(project.heroImage ?? project.coverImage);
  const liveUrl = running?.detectedUrls[0] ?? project.url;
  const statusMeta = STATUS_META[project.status];
  const installedTools = externalTools.filter((t) => t.detected && t.commandOrPath);

  useEffect(() => {
    setDispatchMode(settings.defaultDispatchMode);
  }, [settings.defaultDispatchMode, agentAvailable]);

  useEffect(() => {
    setSelectedModel(settings.liveAgent.defaultModel);
    setSelectedEffort(settings.liveAgent.defaultEffort);
    setPreferSingleAgentHint(settings.liveAgent.preferSingleAgentHint);
  }, [settings.liveAgent.defaultModel, settings.liveAgent.defaultEffort, settings.liveAgent.preferSingleAgentHint]);

  useEffect(() => {
    if (!agentAvailable) return;
    void refreshAgentModels();
    void window.launchdeck.getLiveAgentState(project.id).then((state) => {
      if (state) useLauncherStore.getState().setLiveAgentState(state);
    });
  }, [agentAvailable, project.id, refreshAgentModels]);

  useEffect(() => {
    if (liveState?.status === 'starting' || liveState?.status === 'streaming') setLiveDrawerExpanded(true);
  }, [liveState?.status]);

  // Consume error tail / external prompt drafts into the bottom docked Agent Prompt bar
  useEffect(() => {
    if (pendingPromptDraft && pendingPromptDraft.projectId === project.id) {
      setPromptText(pendingPromptDraft.text);
      setPendingPromptDraft(null);
      requestAnimationFrame(() => {
        promptInputRef.current?.focus();
      });
    }
  }, [pendingPromptDraft, project.id, setPendingPromptDraft]);

  // Compute clamped bounds relative to viewport so native WebContentsView never overflows scroll frame
  const computeClampedBounds = useCallback((): PreviewBounds | null => {
    const target = previewTargetRef.current;
    const scroller = stageScrollRef.current;
    if (!target) return null;

    const rect = target.getBoundingClientRect();
    const clip = scroller?.getBoundingClientRect();

    const left = clip ? Math.max(rect.left, clip.left) : rect.left;
    const top = clip ? Math.max(rect.top, clip.top) : rect.top;
    const right = clip ? Math.min(rect.right, clip.right) : rect.right;
    const bottom = clip ? Math.min(rect.bottom, clip.bottom) : rect.bottom;

    const width = Math.max(0, Math.round(right - left));
    const height = Math.max(0, Math.round(bottom - top));
    return {
      x: Math.max(0, Math.round(left)),
      y: Math.max(0, Math.round(top)),
      width: width < 24 || height < 24 ? 0 : width,
      height: width < 24 || height < 24 ? 0 : height
    };
  }, []);

  const syncBoundsSoon = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const bounds = computeClampedBounds();
      if (bounds) {
        void window.launchdeck.setPreviewBounds(bounds);
      }
    });
  }, [computeClampedBounds]);

  // Fall back to Cover automatically if liveUrl disappears
  useEffect(() => {
    if (!liveUrl && previewMode === 'live') {
      setPreviewMode('cover');
    }
  }, [liveUrl, previewMode]);

  // Manage single-instance WebContentsView lifecycle strictly on Overview + Live mode
  useEffect(() => {
    const shouldShowLive =
      previewMode === 'live' && activeDetailTab === 'overview' && Boolean(liveUrl);

    if (!shouldShowLive || !liveUrl) {
      void window.launchdeck.closePreview();
      setPreviewLoading(false);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const bounds = computeClampedBounds() ?? { x: 0, y: 0, width: 0, height: 0 };
      void window.launchdeck.setPreviewSuspended(previewSuspended);
      void window.launchdeck.openPreview(project.id, liveUrl, bounds).then((res) => {
        if (cancelled) return;
        setPreviewLoading(false);
        if (!res.ok) {
          setPreviewError(res.error ?? 'Failed to load live preview.');
        } else {
          syncBoundsSoon();
        }
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      void window.launchdeck.closePreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewMode, activeDetailTab, project.id, liveUrl]);

  // Observe layout, scroll, window resize, and Desktop/Mobile toggle while Live Preview is active
  useEffect(() => {
    if (previewMode !== 'live' || activeDetailTab !== 'overview' || !liveUrl) return;

    syncBoundsSoon();
    const target = previewTargetRef.current;
    const scroller = stageScrollRef.current;

    const ro = new ResizeObserver(() => syncBoundsSoon());
    if (target) ro.observe(target);
    if (scroller) ro.observe(scroller);

    const onScrollOrResize = () => syncBoundsSoon();
    scroller?.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize);

    return () => {
      ro.disconnect();
      scroller?.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [previewMode, activeDetailTab, liveUrl, viewportMode, syncBoundsSoon]);

  const handleCaptureScreenshot = async () => {
    if (!liveUrl) {
      pushToast('Start the project or configure a URL first to capture a screenshot.', 'info');
      return;
    }
    setCapturing(true);
    try {
      if (previewMode === 'live' && activeDetailTab === 'overview') {
        await window.launchdeck.capturePreviewCover(project.id);
      } else {
        await window.launchdeck.captureLiveScreenshot(project.id, liveUrl);
      }
      await refreshProjects();
      pushToast('Captured live screenshot and updated artwork.', 'success');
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
      pushToast('Updated artwork.', 'success');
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

  const submitQuickPrompt = async (saveOnly = false, quotaConfirmed = false) => {
    const text = promptText.trim();
    if (!text || sendingPrompt) return;
    if (!saveOnly && !quotaConfirmed && agentUsage?.supported && agentUsage.buckets.length > 0 && lowestQuota < settings.liveAgent.quotaWarnThreshold) {
      setQuotaNeedsConfirm(true);
      return;
    }
    setSendingPrompt(true);
    try {
      const firstLine = text.split('\n').find((l) => l.trim().length > 0)?.trim() ?? text;
      const title = firstLine.length > 64 ? `${firstLine.slice(0, 61)}...` : firstLine;
      const entry = await window.launchdeck.createPrompt({
        projectId: project.id,
        type: 'prompt',
        title,
        content: text
      });
      if (saveOnly) {
        setPromptText('');
        pushToast('Saved draft to Prompts & Notes.', 'success');
        return;
      }
      const res = await window.launchdeck.dispatchPrompt(
        project.id,
        entry.id,
        dispatchMode,
        'antigravity',
        { model: selectedModel || undefined, effort: selectedEffort, preferSingleAgentHint }
      );
      setPromptText('');
      setQuotaNeedsConfirm(false);
      pushToast(res.message, 'success');
      if (dispatchMode === 'cli_headless') {
        setActiveDetailTab('logs');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSendingPrompt(false);
    }
  };

  const handleQuickPromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuickPrompt();
  };

  const isMultilinePrompt = promptText.includes('\n');

  return (
    <div className="h-full flex flex-col xl:flex-row gap-2.5 overflow-y-auto xl:overflow-hidden ld-enter-stage">
      {/* Center Floating Stage Card */}
      <div className="flex-1 min-w-0 min-h-[520px] xl:min-h-0 rounded-[14px] bg-[#19191D] flex flex-col overflow-hidden">
        {/* Unified Stage Header: Segmented Pill Tabs + Compact Icon Quick-Open Strip */}
        <div className="px-4 pt-3 pb-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 border-b border-white/[0.055]">
          <div
            role="tablist"
            aria-label="Project sections"
            className="relative grid grid-cols-4 p-1 rounded-[10px] bg-[#111113] w-[328px]"
          >
            {/* Smooth sliding active tab pill */}
            <div
              aria-hidden="true"
              className="absolute top-1 bottom-1 left-1 w-[calc(25%-2px)] rounded-[8px] bg-[#25252C] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-none"
              style={{
                transform: `translateX(${
                  ['overview', 'logs', 'prompts', 'config'].indexOf(activeDetailTab) * 100
                }%)`
              }}
            />
            {(
              [
                ['overview', 'Overview'],
                ['logs', 'Logs'],
                ['prompts', 'Prompts'],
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
                  className={`relative z-10 h-7 px-2 rounded-[8px] text-xs font-medium transition-colors duration-150 flex items-center justify-center gap-1.5 ${
                    active ? 'text-[#EAECEF]' : 'text-[#9297A3] hover:text-[#EAECEF]'
                  }`}
                >
                  {label}
                  {tabId === 'logs' && isRunning && !hasConflict && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
                  )}
                  {hasConflict && (
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-[#E5A93B]"
                      aria-label="Port conflict"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Compact Icon-Only Quick-Open Strip */}
          <div className="flex items-center gap-1">
            {project.rootPath &&
              installedTools.slice(0, 4).map((tool) => {
                const isTerm = tool.id === 'terminal';
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => void handleOpenTool(tool.id)}
                    title={`Open in ${tool.name}`}
                    aria-label={`Open in ${tool.name}`}
                    className="h-8 px-2.5 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] text-xs flex items-center gap-1.5 transition-colors"
                  >
                    {isTerm ? (
                      <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden 2xl:inline">{tool.name}</span>
                  </button>
                );
              })}

            {project.rootPath && (
              <button
                type="button"
                onClick={() => void window.launchdeck.openFolder(project.rootPath!)}
                title="Open Folder in Explorer"
                aria-label="Open Folder in Explorer"
                className="h-8 w-8 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {git?.remoteUrl && (
              <button
                type="button"
                onClick={() => void window.launchdeck.openUrl(git.remoteUrl!)}
                title="Open GitHub / Remote"
                aria-label="Open GitHub / Remote"
                className="h-8 w-8 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
              >
                <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {project.url && (
              <button
                type="button"
                onClick={() => void window.launchdeck.openUrl(project.url!)}
                title={`Open ${project.url}`}
                aria-label="Open Live URL"
                className="h-8 w-8 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void toggleFavorite(project)}
              title={project.favorite ? 'Remove from favorites' : 'Add to favorites'}
              aria-label={project.favorite ? 'Remove from favorites' : 'Add to favorites'}
              className={`h-8 w-8 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] flex items-center justify-center transition-colors ${
                project.favorite ? 'text-[#E5A93B]' : 'text-[#9297A3] hover:text-[#E5A93B]'
              }`}
            >
              <Star
                className={`w-3.5 h-3.5 ${project.favorite ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Scrollable Stage Content */}
        <div ref={stageScrollRef} className="flex-1 overflow-y-auto p-4">
          <div key={activeDetailTab} className="ld-enter-tab space-y-5">
            {activeDetailTab === 'overview' && (
              <>
                {previewMode === 'live' && liveUrl ? (
                  /* Opt-In Live Preview Frame (single-instance WebContentsView) */
                  <div className="rounded-[12px] overflow-hidden bg-[#111113] border border-white/[0.06] flex flex-col">
                    {/* Compact Matte Preview Controls Bar */}
                    <div className="h-10 px-3 bg-[#151519] border-b border-white/[0.055] flex items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {/* Segmented Cover | Live pill */}
                        <div
                          role="group"
                          aria-label="Preview mode"
                          className="relative grid grid-cols-2 p-0.5 rounded-[8px] bg-[#111113] w-[112px] shrink-0"
                        >
                          <div
                            aria-hidden="true"
                            className="absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-[6px] bg-[#25252C] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-none"
                            style={{ transform: 'translateX(100%)' }}
                          />
                          <button
                            type="button"
                            onClick={() => setPreviewMode('cover')}
                            className="relative z-10 h-6 text-[11px] font-medium text-[#9297A3] hover:text-[#EAECEF] transition-colors"
                          >
                            Cover
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewMode('live')}
                            className="relative z-10 h-6 text-[11px] font-medium text-[#EAECEF] flex items-center justify-center gap-1"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
                            Live
                          </button>
                        </div>

                        <span className="font-mono text-[11px] text-[#9297A3] truncate">
                          {liveUrl}
                        </span>
                      </div>

                      {/* 4 Minimal Icon Controls: Reload, Desktop/Mobile (390px), Snap Cover, Open External */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void window.launchdeck.reloadPreview()}
                          title="Reload preview"
                          aria-label="Reload preview"
                          className="h-7 w-7 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
                        >
                          <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setViewportMode((m) => (m === 'desktop' ? 'mobile' : 'desktop'))
                          }
                          title={
                            viewportMode === 'desktop'
                              ? 'Switch to Mobile viewport (390px)'
                              : 'Switch to Desktop viewport'
                          }
                          aria-label={
                            viewportMode === 'desktop'
                              ? 'Switch to Mobile viewport (390px)'
                              : 'Switch to Desktop viewport'
                          }
                          className={`h-7 px-2 rounded-[7px] text-[11px] flex items-center gap-1 transition-colors ${
                            viewportMode === 'mobile'
                              ? 'bg-[#E07A38]/20 text-[#EA8949]'
                              : 'bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF]'
                          }`}
                        >
                          {viewportMode === 'mobile' ? (
                            <>
                              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                              <span className="font-mono text-[10px]">390px</span>
                            </>
                          ) : (
                            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={capturing}
                          onClick={() => void handleCaptureScreenshot()}
                          title="Snap Cover from Live Preview"
                          aria-label="Snap Cover from Live Preview"
                          className="h-7 px-2 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[#EAECEF] text-[11px] flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5 text-[#E07A38]" aria-hidden="true" />
                          <span className="hidden sm:inline">
                            {capturing ? 'Snapping...' : 'Snap Cover'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void window.launchdeck.openUrl(liveUrl)}
                          title="Open in External Browser"
                          aria-label="Open in External Browser"
                          className="h-7 w-7 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Native WebContentsView Mount Viewport (inset padding + matching 10px border-radius) */}
                    <div className="relative h-[408px] w-full bg-[#151519] p-1.5 flex items-center justify-center overflow-hidden">
                      <div
                        ref={previewTargetRef}
                        className={
                          viewportMode === 'mobile'
                            ? 'w-[390px] max-w-full h-full rounded-[10px] overflow-hidden bg-[#111113] ring-1 ring-white/[0.08]'
                            : 'w-full h-full rounded-[10px] overflow-hidden bg-[#111113] ring-1 ring-white/[0.06]'
                        }
                      />

                      {(previewLoading || previewError || previewSuspended) && (
                        <div className="absolute inset-1.5 rounded-[10px] flex flex-col items-center justify-center gap-2 bg-[#111113]/92 text-xs text-[#9297A3] pointer-events-none px-6 text-center">
                          {previewSuspended ? (
                            <span>Live preview paused while dialog is open.</span>
                          ) : previewError ? (
                            <>
                              <AlertTriangle className="w-4 h-4 text-[#E5A93B]" aria-hidden="true" />
                              <span className="text-[#EAECEF] font-medium">Preview unavailable</span>
                              <span className="font-mono text-[11px] text-[#9297A3] max-w-md break-all">
                                {previewError}
                              </span>
                            </>
                          ) : (
                            <span>Connecting live preview to {liveUrl}...</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Default Static Framed Hero Preview (0 MB overhead) */
                  <div className="group relative h-[220px] w-full rounded-[12px] overflow-hidden bg-[#111113]">
                    {heroSrc ? (
                      <img
                        src={heroSrc}
                        alt={`${project.name} preview`}
                        fetchPriority="high"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500 ease-out"
                      />
                    ) : (
                      <ProceduralCover project={project} variant="hero" className="w-full h-full" />
                    )}

                    {/* Deep matte scrim so busy screenshots never bleed behind the title */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(17,17,19,0.22) 0%, rgba(17,17,19,0.52) 52%, rgba(17,17,19,0.95) 100%)'
                      }}
                    />

                    {/* Top-Left Segmented Cover | Live Pill (enabled when a URL exists) */}
                    {liveUrl && (
                      <div
                        role="group"
                        aria-label="Preview mode"
                        className="absolute top-3 left-3 grid grid-cols-2 p-0.5 rounded-full bg-[#111113]/80 backdrop-blur-sm border border-white/[0.08] w-[116px]"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewMode('cover')}
                          className="h-6 rounded-full bg-[#25252C] text-[11px] font-medium text-[#EAECEF]"
                        >
                          Cover
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewMode('live')}
                          title={`Open interactive live preview (${liveUrl})`}
                          className="h-6 rounded-full text-[11px] font-medium text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center gap-1 transition-colors"
                        >
                          <Radio className="w-2.5 h-2.5 text-[#3FB984]" aria-hidden="true" />
                          Live
                        </button>
                      </div>
                    )}

                    {/* Tucked Top-Right Capture & Artwork Controls */}
                    <div className="absolute top-3 right-3 flex items-center gap-1.5">
                      {liveUrl && (
                        <button
                          type="button"
                          onClick={() => void handleCaptureScreenshot()}
                          disabled={capturing}
                          title={`Capture live screenshot from ${liveUrl}`}
                          className="h-7 px-2.5 rounded-full bg-[#111113]/75 hover:bg-[#19191D]/90 backdrop-blur-sm text-[11px] text-[#EAECEF] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          <Camera className="w-3 h-3 text-[#E07A38]" aria-hidden="true" />
                          {capturing ? 'Capturing...' : 'Capture'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleUploadHero()}
                        className="h-7 px-2.5 rounded-full bg-[#111113]/75 hover:bg-[#19191D]/90 backdrop-blur-sm text-[11px] text-[#EAECEF] flex items-center gap-1.5 transition-colors"
                      >
                        <ImageIcon className="w-3 h-3 text-[#9297A3]" aria-hidden="true" />
                        Artwork
                      </button>
                    </div>

                    {/* Bottom-Left Title & Subtle Status Pills */}
                    <div className="absolute bottom-4 left-5 right-5 flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${statusMeta.bg} ${statusMeta.text}`}
                        >
                          {statusMeta.label}
                        </span>
                        {isRunning && (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-mono bg-[#192C25] text-[#3FB984]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
                            Running
                          </span>
                        )}
                      </div>
                      <h1 className="text-2xl font-semibold text-[#EAECEF] tracking-tight leading-tight">
                        {project.name}
                      </h1>
                    </div>
                  </div>
                )}

                <OverviewTab project={project} />
              </>
            )}

            {activeDetailTab === 'logs' && <LogsTab project={project} />}
            {activeDetailTab === 'prompts' && <PromptsTab project={project} />}
            {activeDetailTab === 'config' && <ConfigTab project={project} />}
          </div>
        </div>

        {/* Bottom Docked Agent Prompt Bar */}
        <form
          onSubmit={handleQuickPromptSubmit}
          className="shrink-0 p-3 pt-2.5 border-t border-white/[0.055] bg-[#19191D]"
        >
          {liveState?.sessionActive && (
            <section className="mb-2 rounded-[10px] bg-[#111113] border border-white/[0.055] overflow-hidden">
              <div className="min-h-9 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${liveTurnRunning ? 'bg-[#3FB984] animate-pulse' : 'bg-[#646975]'}`} aria-hidden="true" />
                  <span className="shrink-0 font-medium text-[#EAECEF]">Live Session · {liveTurnRunning ? 'Running' : liveState.status === 'error' ? 'Error' : 'Idle'}</span>
                  <span className="truncate text-[#9297A3]" title={liveState.model || 'Default model'}>{agentModels.find((model) => model.id === liveState.model)?.label ?? liveState.model ?? 'Default model'}</span>
                  <span className="hidden sm:inline text-[#646975] font-mono">Turn {liveState.turnCount}/{liveState.maxTurns}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[#9297A3]">
                  {liveState.lastTurnUsage && <span className="hidden md:inline font-mono">+{liveState.lastTurnUsage.inputTokens.toLocaleString()} in · {liveState.lastTurnUsage.outputTokens.toLocaleString()} out</span>}
                  {liveState.conversationId && <button type="button" title="Copy session ID" onClick={() => void navigator.clipboard.writeText(liveState.conversationId!)}><Copy className="w-3 h-3" aria-hidden="true" /></button>}
                  <button type="button" aria-expanded={showLiveOutput} onClick={() => setLiveDrawerExpanded((open) => !open)} className="text-[#C2C6CE] hover:text-white">{showLiveOutput ? 'Hide output' : 'Show output'}</button>
                  {liveTurnRunning ? (
                    <button type="button" title="Stop active turn" onClick={() => void window.launchdeck.stopLiveAgent(project.id)} className="inline-flex items-center gap-1 text-[#E05252] hover:text-[#F07878]"><Square className="w-3 h-3" aria-hidden="true" />Stop</button>
                  ) : (
                    <button type="button" title="End warm live session" onClick={() => void window.launchdeck.endLiveAgentSession(project.id)} className="inline-flex items-center gap-1 text-[#C2C6CE] hover:text-white"><X className="w-3 h-3" aria-hidden="true" />End Session</button>
                  )}
                </div>
              </div>
              {showLiveOutput && <pre className="max-h-[180px] overflow-y-auto border-t border-white/[0.055] px-2.5 py-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-[#C2C6CE]">{liveState.streamBuffer || liveState.lastError || 'Waiting for the next prompt.'}</pre>}
            </section>
          )}
          <div className="rounded-[12px] bg-[#25252C] p-2.5 flex flex-col gap-2">
            <textarea
              ref={promptInputRef}
              rows={isMultilinePrompt ? 4 : 1}
              value={promptText}
              onChange={(e) => { setPromptText(e.target.value); setQuotaNeedsConfirm(false); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && (!isMultilinePrompt || e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void submitQuickPrompt();
                }
              }}
              placeholder={`Send a prompt to Antigravity for ${project.name}...`}
              aria-label={`Send a prompt to Antigravity for ${project.name}`}
              className={`w-full min-w-0 bg-transparent text-[13px] text-[#EAECEF] placeholder:text-[#646975] outline-none resize-none leading-5 py-1 ${
                isMultilinePrompt ? 'font-mono text-xs max-h-36 overflow-y-auto' : 'overflow-hidden'
              }`}
            />

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={dispatchMode}
                onChange={(e) => setDispatchMode(e.target.value as AgentDispatchMode)}
                aria-label="Prompt dispatch mode"
                className="h-8 px-2 rounded-[8px] bg-[#19191D] text-[11px] text-[#9297A3] hover:text-[#EAECEF] shrink-0"
              >
                <option value="cli_terminal">Terminal</option>
                <option value="cli_headless">Headless</option>
                <option value="live">Live{agentAvailable ? '' : ' (agy unavailable)'}</option>
              </select>

              {dispatchMode === 'live' && agentAvailable && <>
                <select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} aria-label="Agent model" className="h-8 max-w-[120px] px-2 rounded-[8px] bg-[#19191D] text-[11px] text-[#9297A3]">
                  <option value="">Default model</option>{agentModels.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                </select>
                <select value={selectedEffort} onChange={(e) => setSelectedEffort(e.target.value as typeof selectedEffort)} aria-label="Agent effort" className="h-8 px-2 rounded-[8px] bg-[#19191D] text-[11px] text-[#9297A3]"><option value="low">Low</option><option value="medium">Med</option><option value="high">High</option></select>
                <label title="Adds a prompt preference asking the agent not to spawn subagents" className="flex items-center gap-1 text-[10px] text-[#9297A3]"><input type="checkbox" checked={preferSingleAgentHint} onChange={(e) => setPreferSingleAgentHint(e.target.checked)} className="accent-[#E07A38]" />Single agent hint</label>
              </>}

              <button
                type="submit"
                disabled={sendingPrompt || !promptText.trim()}
                className="ld-press h-8 px-3.5 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 disabled:opacity-40 shrink-0"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {liveState?.status === 'streaming' ? 'Sending…' : 'Send'}
              </button>
              <button
                type="button"
                disabled={sendingPrompt || !promptText.trim()}
                onClick={() => void submitQuickPrompt(true)}
                className="h-8 px-2.5 rounded-[9px] bg-[#19191D] hover:bg-[#111113] text-[#9297A3] hover:text-[#EAECEF] text-xs disabled:opacity-40 shrink-0"
              >
                Save Draft
              </button>
            </div>
          </div>
          {!agentAvailable && dispatchMode === 'live' && <p className="mt-1.5 text-[10px] text-[#646975]">Live sessions need the Antigravity CLI. Set its path in Settings or choose Terminal / Headless.</p>}
          {quotaNeedsConfirm && agentUsage?.supported && <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#E5A93B]"><span>Only {Math.round(lowestQuota)}% quota remaining — Send anyway?</span><button type="button" onClick={() => void submitQuickPrompt(false, true)} className="underline underline-offset-2">Send anyway</button></div>}
        </form>
      </div>

      {/* Right Floating Inspector Rail */}
      <ProjectInspector project={project} />
    </div>
  );
};
