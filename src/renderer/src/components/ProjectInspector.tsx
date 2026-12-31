import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  Copy,
  FilePlus2,
  GitCommitHorizontal,
  Globe,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Square,
  Terminal,
  Unlock,
  X
} from 'lucide-react';
import type {
  EnvStatusInfo,
  LaunchTarget,
  LockableProjectField,
  Project,
  ProjectStatus,
  SecondaryAction
} from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
import { formatPlaytime, formatRelativeDate, STATUS_META } from '../utils/format';

const STATUS_LIST: ProjectStatus[] = ['idea', 'prototype', 'wip', 'shipped', 'archived'];
const AI_TOOL_PRESETS = [
  'Antigravity',
  'Claude Code',
  'Cursor',
  'v0',
  'Lovable',
  'ChatGPT',
  'Gemini',
  'Windsurf'
];

export const ProjectInspector: React.FC<{ project: Project }> = ({ project }) => {
  const {
    collections,
    runningStates,
    gitByProject,
    launchProject,
    stopProject,
    restartProject,
    refreshProjects,
    refreshCollections,
    refreshGitStatus,
    setActiveDetailTab,
    pushToast
  } = useLauncherStore();

  const [secondaryOpen, setSecondaryOpen] = useState(false);
  const [addTagMode, setAddTagMode] = useState<'none' | 'ai' | 'stack'>('none');
  const [tagDraft, setTagDraft] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);
  const [envStatus, setEnvStatus] = useState<EnvStatusInfo | null>(null);
  const [creatingEnv, setCreatingEnv] = useState(false);

  const secondaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    if (!project.rootPath) {
      setEnvStatus(null);
      return;
    }
    void window.launchdeck.checkEnvStatus(project.id).then((status) => {
      if (active) setEnvStatus(status);
    });
    return () => {
      active = false;
    };
  }, [project.id, project.rootPath]);

  const handleCreateEnvFromExample = async () => {
    setCreatingEnv(true);
    try {
      const res = await window.launchdeck.createEnvFromExample(project.id);
      const nextStatus = await window.launchdeck.checkEnvStatus(project.id);
      setEnvStatus(nextStatus);
      pushToast(
        res.created
          ? 'Created .env from example and opened it in your editor.'
          : 'Opened existing .env file.',
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCreatingEnv(false);
    }
  };

  const running = runningStates[project.id];
  const isRunning = Boolean(running);
  const git = gitByProject[project.id];

  const effectiveTarget: LaunchTarget =
    project.kind === 'url' ? 'url' : project.url ? project.launchTarget : 'local';
  const canSwitchTarget = project.kind !== 'url' && Boolean(project.url);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (secondaryRef.current && !secondaryRef.current.contains(e.target as Node)) {
        setSecondaryOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const isLocked = (field: LockableProjectField) => project.lockedFields.includes(field);
  const lockWith = (fields: LockableProjectField[]) =>
    Array.from(new Set([...project.lockedFields, ...fields]));

  const toggleLock = async (field: LockableProjectField) => {
    const next = !isLocked(field);
    await window.launchdeck.toggleProjectFieldLock(project.id, field, next);
    await refreshProjects();
    pushToast(
      next ? `Locked "${field}" from agent sync.` : `Unlocked "${field}" for agent sync.`,
      'info'
    );
  };

  const handleTargetSwitch = async (next: LaunchTarget) => {
    if (next === project.launchTarget) return;
    await window.launchdeck.updateProject(project.id, { launchTarget: next });
    await refreshProjects();
  };

  const handleStatusChange = async (status: ProjectStatus) => {
    await window.launchdeck.updateProject(project.id, {
      status,
      lockedFields: lockWith(['status'])
    });
    await refreshProjects();
  };

  const addAiTool = async (tool: string) => {
    const clean = tool.trim();
    if (!clean || project.aiTools.includes(clean)) return;
    await window.launchdeck.updateProject(project.id, {
      aiTools: [...project.aiTools, clean],
      lockedFields: lockWith(['aiTools'])
    });
    await refreshProjects();
  };

  const removeAiTool = async (tool: string) => {
    await window.launchdeck.updateProject(project.id, {
      aiTools: project.aiTools.filter((t) => t !== tool),
      lockedFields: lockWith(['aiTools'])
    });
    await refreshProjects();
  };

  const addStackTag = async (tag: string) => {
    const clean = tag.trim();
    if (!clean || project.techStack.includes(clean)) return;
    await window.launchdeck.updateProject(project.id, {
      techStack: [...project.techStack, clean],
      lockedFields: lockWith(['techStack'])
    });
    await refreshProjects();
  };

  const removeStackTag = async (tag: string) => {
    await window.launchdeck.updateProject(project.id, {
      techStack: project.techStack.filter((t) => t !== tag),
      lockedFields: lockWith(['techStack'])
    });
    await refreshProjects();
  };

  const handleAddTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagDraft.trim()) return;
    if (addTagMode === 'ai') await addAiTool(tagDraft);
    else if (addTagMode === 'stack') await addStackTag(tagDraft);
    setTagDraft('');
    setAddTagMode('none');
  };

  const toggleCollection = async (collectionId: string) => {
    const currentIds = collections
      .filter((c) => c.projectIds.includes(project.id))
      .map((c) => c.id);
    const next = currentIds.includes(collectionId)
      ? currentIds.filter((id) => id !== collectionId)
      : [...currentIds, collectionId];
    await window.launchdeck.setProjectCollections(project.id, next);
    await refreshCollections();
  };

  const handleSecondaryAction = async (action: SecondaryAction) => {
    setSecondaryOpen(false);
    try {
      await window.launchdeck.runSecondaryAction(project.id, action);
      if (action.kind === 'command') {
        setActiveDetailTab('logs');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCopyPath = async () => {
    if (!project.rootPath) return;
    await navigator.clipboard.writeText(project.rootPath);
    setCopiedPath(true);
    pushToast('Copied project path.', 'info');
    setTimeout(() => setCopiedPath(false), 1500);
  };

  const primaryCommandLabel =
    project.kind === 'url'
      ? project.url ?? 'No URL set'
      : project.kind === 'executable'
        ? project.executablePath ?? 'No binary set'
        : project.playCommands[0]?.command ?? 'No command configured';

  const statusMeta = STATUS_META[project.status];

  return (
    <aside
      aria-label="Project Inspector"
      className="w-full xl:w-[280px] shrink-0 flex flex-col gap-2.5 h-auto xl:h-full overflow-hidden"
    >
      {/* Scrollable Matte Inspector Cards */}
      <div className="flex-1 xl:overflow-y-auto flex flex-col gap-2.5 pr-0.5">
        {/* Card 1: Launch Target, Status & Stats */}
        <section className="rounded-[14px] bg-[#19191D] p-3.5 space-y-3">
          {canSwitchTarget && (
            <div
              role="group"
              aria-label="Run target"
              className="relative grid grid-cols-2 p-1 rounded-[10px] bg-[#111113] text-xs"
            >
              {/* Smooth sliding matte indicator */}
              <div
                aria-hidden="true"
                className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[8px] bg-[#25252C] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-none"
                style={{
                  transform: effectiveTarget === 'url' ? 'translateX(100%)' : 'translateX(0%)'
                }}
              />
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleTargetSwitch('local')}
                aria-pressed={effectiveTarget === 'local'}
                className={`relative z-10 h-7 rounded-[8px] flex items-center justify-center gap-1.5 transition-colors duration-150 disabled:opacity-50 ${
                  effectiveTarget === 'local'
                    ? 'text-[#EAECEF] font-medium'
                    : 'text-[#9297A3] hover:text-[#EAECEF]'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                Local
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleTargetSwitch('url')}
                aria-pressed={effectiveTarget === 'url'}
                className={`relative z-10 h-7 rounded-[8px] flex items-center justify-center gap-1.5 transition-colors duration-150 disabled:opacity-50 ${
                  effectiveTarget === 'url'
                    ? 'text-[#EAECEF] font-medium'
                    : 'text-[#9297A3] hover:text-[#EAECEF]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                URL
              </button>
            </div>
          )}

          {/* Compact Status Dropdown */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="inspector-status" className="text-[11px] text-[#9297A3]">
                Status
              </label>
              <button
                type="button"
                onClick={() => void toggleLock('status')}
                title={
                  isLocked('status')
                    ? 'Locked (click to unlock for agent sync)'
                    : 'Unlocked for agent sync'
                }
                aria-label="Toggle status lock"
                className="text-[#646975] hover:text-[#EAECEF] p-0.5 rounded"
              >
                {isLocked('status') ? (
                  <Lock className="w-3 h-3 text-[#E5A93B]" aria-hidden="true" />
                ) : (
                  <Unlock className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            </div>

            <select
              id="inspector-status"
              value={project.status}
              onChange={(e) => void handleStatusChange(e.target.value as ProjectStatus)}
              className={`h-7 px-2.5 rounded-full text-xs font-medium ${statusMeta.bg} ${statusMeta.text}`}
            >
              {STATUS_LIST.map((st) => (
                <option key={st} value={st} className="bg-[#19191D] text-[#EAECEF]">
                  {STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>

          {/* Quiet 2-column stats */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.055]">
            <div className="rounded-[10px] bg-[#202026] px-2.5 py-2">
              <div className="text-[10px] text-[#646975]">Playtime</div>
              <div className="mt-0.5 font-mono text-xs text-[#EAECEF] flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#646975]" aria-hidden="true" />
                {formatPlaytime(project.totalPlaySeconds)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[#202026] px-2.5 py-2">
              <div className="text-[10px] text-[#646975]">Runs</div>
              <div className="mt-0.5 font-mono text-xs text-[#EAECEF]">
                {project.launchCount}{' '}
                <span className="text-[10px] text-[#646975]">
                  · {formatRelativeDate(project.lastPlayedAt)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Stack & AI Tools (active chips only + compact [+] popover) */}
        <section className="rounded-[14px] bg-[#19191D] p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#9297A3]">AI Tools & Stack</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void toggleLock('techStack')}
                title={
                  isLocked('techStack') || isLocked('aiTools')
                    ? 'Locked from agent sync (click to toggle stack lock)'
                    : 'Unlocked for agent sync'
                }
                aria-label="Toggle stack lock"
                className="text-[#646975] hover:text-[#EAECEF] p-1 rounded"
              >
                {isLocked('techStack') || isLocked('aiTools') ? (
                  <Lock className="w-3 h-3 text-[#E5A93B]" aria-hidden="true" />
                ) : (
                  <Unlock className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Active AI Tools */}
          <div className="flex flex-wrap gap-1.5">
            {project.aiTools.map((tool) => (
              <span
                key={`ai-${tool}`}
                className="group inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E07A38]/14 text-[#EA8949] text-[11px] font-medium"
              >
                {tool}
                <button
                  type="button"
                  onClick={() => void removeAiTool(tool)}
                  aria-label={`Remove ${tool}`}
                  className="opacity-60 hover:opacity-100"
                >
                  <X className="w-2.5 h-2.5" aria-hidden="true" />
                </button>
              </span>
            ))}

            {project.techStack.map((tag) => (
              <span
                key={`stack-${tag}`}
                className="group inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#25252C] text-[#EAECEF] text-[11px] font-mono"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => void removeStackTag(tag)}
                  aria-label={`Remove ${tag}`}
                  className="text-[#646975] hover:text-[#E05252]"
                >
                  <X className="w-2.5 h-2.5" aria-hidden="true" />
                </button>
              </span>
            ))}

            <button
              type="button"
              onClick={() => setAddTagMode((m) => (m === 'none' ? 'stack' : 'none'))}
              aria-label="Add AI tool or stack tag"
              title="Add AI tool or stack tag"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] text-[11px] transition-colors"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>

          {/* Inline Compact Add Tag Popover */}
          {addTagMode !== 'none' && (
            <div className="ld-enter-popover rounded-[10px] bg-[#202026] p-2.5 space-y-2">
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAddTagMode('stack')}
                  className={`px-2 py-0.5 rounded-[6px] ${
                    addTagMode === 'stack'
                      ? 'bg-[#2E2E37] text-[#EAECEF] font-medium'
                      : 'text-[#9297A3]'
                  }`}
                >
                  Stack
                </button>
                <button
                  type="button"
                  onClick={() => setAddTagMode('ai')}
                  className={`px-2 py-0.5 rounded-[6px] ${
                    addTagMode === 'ai'
                      ? 'bg-[#2E2E37] text-[#EAECEF] font-medium'
                      : 'text-[#9297A3]'
                  }`}
                >
                  AI Tool
                </button>
              </div>

              {addTagMode === 'ai' && (
                <div className="flex flex-wrap gap-1">
                  {AI_TOOL_PRESETS.filter((t) => !project.aiTools.includes(t)).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        void addAiTool(preset);
                        setAddTagMode('none');
                      }}
                      className="px-2 py-0.5 rounded-full bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#9297A3] hover:text-[#EAECEF]"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddTagSubmit} className="flex gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  placeholder={addTagMode === 'ai' ? 'Custom AI tool...' : 'e.g. React, Rust...'}
                  className="flex-1 min-w-0 h-7 px-2 rounded-[8px] bg-[#111113] text-xs text-[#EAECEF] placeholder:text-[#646975]"
                />
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded-[8px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] text-xs font-semibold"
                >
                  Add
                </button>
              </form>
            </div>
          )}

          {/* Collections quick-pills if any exist */}
          {collections.length > 0 && (
            <div className="pt-2 border-t border-white/[0.055] space-y-1.5">
              <div className="text-[10px] text-[#646975]">Collections</div>
              <div className="flex flex-wrap gap-1">
                {collections.map((col) => {
                  const active = col.projectIds.includes(project.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => void toggleCollection(col.id)}
                      className={`px-2 py-0.5 rounded-full text-[11px] flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[#2E2E37] text-[#EAECEF] font-medium'
                          : 'bg-[#202026] text-[#9297A3] hover:text-[#EAECEF]'
                      }`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: col.color }}
                      />
                      {col.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Card 3: Dev Command, Path & Git */}
        <section className="rounded-[14px] bg-[#19191D] p-3.5 space-y-3">
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[#9297A3]">
              {effectiveTarget === 'url' ? 'Run URL' : 'Primary Command'}
            </div>
            <div className="rounded-[10px] bg-[#202026] px-2.5 py-2 font-mono text-[11.5px] text-[#EAECEF] truncate">
              {effectiveTarget === 'url' ? project.url : primaryCommandLabel}
            </div>
          </div>

          {project.rootPath && (
            <button
              type="button"
              onClick={() => void handleCopyPath()}
              title="Click to copy local path"
              className="w-full text-left group rounded-[10px] bg-[#202026] hover:bg-[#25252C] px-2.5 py-2 transition-colors flex items-center justify-between gap-2"
            >
              <span className="font-mono text-[11px] text-[#9297A3] group-hover:text-[#EAECEF] truncate">
                {project.rootPath}
              </span>
              {copiedPath ? (
                <Check className="w-3.5 h-3.5 text-[#3FB984] shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 text-[#646975] shrink-0" aria-hidden="true" />
              )}
            </button>
          )}

          {envStatus?.missingEnv && (
            <div className="rounded-[10px] bg-[#2E261A] px-2.5 py-2 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#F3CF86]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#E5A93B] shrink-0" aria-hidden="true" />
                <span>Missing .env ({envStatus.exampleFile} found)</span>
              </div>
              <button
                type="button"
                disabled={creatingEnv}
                onClick={() => void handleCreateEnvFromExample()}
                className="ld-press w-full h-7 px-2.5 rounded-[8px] bg-[#E5A93B] hover:bg-[#EEBA57] text-[#111113] font-semibold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <FilePlus2 className="w-3 h-3" aria-hidden="true" />
                {creatingEnv ? 'Creating...' : 'Create from Example'}
              </button>
            </div>
          )}

          {git?.isRepo && (
            <div className="pt-2 border-t border-white/[0.055] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#9297A3] flex items-center gap-1">
                  <GitCommitHorizontal className="w-3.5 h-3.5 text-[#646975]" aria-hidden="true" />
                  Latest Commit
                </span>
                <button
                  type="button"
                  onClick={() => void refreshGitStatus(project.id)}
                  aria-label="Refresh git status"
                  className="text-[#646975] hover:text-[#EAECEF] p-0.5 rounded"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
              {git.lastCommitHash ? (
                <div className="rounded-[10px] bg-[#202026] px-2.5 py-2 space-y-0.5">
                  <div className="text-xs text-[#EAECEF] truncate">{git.lastCommitMessage}</div>
                  <div className="font-mono text-[10.5px] text-[#646975]">
                    {git.lastCommitHash} · {formatRelativeDate(git.lastCommitDate)}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[#646975]">No commits yet</p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Sticky Bottom Primary CTA Card */}
      <div className="shrink-0 rounded-[14px] bg-[#19191D] p-2.5 flex items-center gap-2">
        <div className="relative flex-1 flex" ref={secondaryRef}>
          {isRunning ? (
            <button
              type="button"
              onClick={() => void stopProject(project.id)}
              className={`ld-press flex-1 h-11 px-4 bg-[#E05252] hover:bg-[#EA6262] text-[#111113] font-bold text-sm tracking-wide flex items-center justify-center gap-2 ${
                project.secondaryActions.length > 0 ? 'rounded-l-[12px]' : 'rounded-[12px]'
              }`}
            >
              <Square className="w-4 h-4 fill-current" aria-hidden="true" />
              STOP
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void launchProject(project.id)}
              title={
                effectiveTarget === 'url' && project.url
                  ? `Open ${project.url}`
                  : 'Run local project'
              }
              className={`ld-press flex-1 h-11 px-4 bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-bold text-sm tracking-wide flex items-center justify-center gap-2 ${
                project.secondaryActions.length > 0 ? 'rounded-l-[12px]' : 'rounded-[12px]'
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
                onClick={() => setSecondaryOpen((v) => !v)}
                aria-label="More launch actions"
                aria-expanded={secondaryOpen}
                className={`h-11 px-2.5 rounded-r-[12px] border-l border-black/20 flex items-center justify-center transition-colors ${
                  isRunning
                    ? 'bg-[#D34545] hover:bg-[#E05252] text-[#111113]'
                    : 'bg-[#CF6D2E] hover:bg-[#E07A38] text-[#111113]'
                }`}
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </button>

              {secondaryOpen && (
                <div className="ld-enter-popover absolute right-0 bottom-full mb-2 w-60 rounded-[12px] bg-[#202026] border border-white/[0.06] shadow-2xl py-1 z-30">
                  {project.secondaryActions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => void handleSecondaryAction(act)}
                      className="w-full px-3 py-2 text-left text-xs text-[#EAECEF] hover:bg-[#2E2E37] flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-medium">{act.label}</span>
                      <span className="font-mono text-[10px] text-[#646975] uppercase">
                        {act.kind}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {isRunning && (
          <button
            type="button"
            onClick={() => void restartProject(project.id)}
            title="Restart project"
            aria-label="Restart project"
            className="h-11 w-11 rounded-[12px] bg-[#25252C] hover:bg-[#2E2E37] text-[#EAECEF] flex items-center justify-center transition-colors shrink-0"
          >
            <RotateCw className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </aside>
  );
};
