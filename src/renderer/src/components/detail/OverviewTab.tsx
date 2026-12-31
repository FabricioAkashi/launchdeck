import React, { useEffect, useState } from 'react';
import { Check, GitCommitHorizontal, Lock, Plus, Unlock, X } from 'lucide-react';
import type { LockableProjectField, Project, ProjectStatus } from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { formatRelativeDate, STATUS_META } from '../../utils/format';

const AI_TOOL_PRESETS = ['Antigravity', 'Claude Code', 'Cursor', 'v0', 'Lovable', 'ChatGPT', 'Gemini', 'Windsurf'];
const STATUS_LIST: ProjectStatus[] = ['idea', 'prototype', 'wip', 'shipped', 'archived'];

export const OverviewTab: React.FC<{ project: Project }> = ({ project }) => {
  const { collections, gitByProject, refreshProjects, refreshCollections, pushToast } =
    useLauncherStore();

  const [description, setDescription] = useState(project.description);
  const [aiInput, setAiInput] = useState('');
  const [stackInput, setStackInput] = useState('');
  const [savingDesc, setSavingDesc] = useState(false);

  useEffect(() => {
    setDescription(project.description);
  }, [project.id, project.description]);

  const git = gitByProject[project.id];

  const isLocked = (field: LockableProjectField) => project.lockedFields.includes(field);

  const lockFields = (fields: LockableProjectField[]) =>
    Array.from(new Set([...project.lockedFields, ...fields]));

  const handleToggleLock = async (field: LockableProjectField) => {
    const nextLocked = !isLocked(field);
    await window.launchdeck.toggleProjectFieldLock(project.id, field, nextLocked);
    await refreshProjects();
    pushToast(
      nextLocked
        ? `Locked "${field}" against agent overwrites.`
        : `Unlocked "${field}" for agent sync.`,
      'info'
    );
  };

  const renderLockButton = (field: LockableProjectField) => {
    const locked = isLocked(field);
    return (
      <button
        type="button"
        onClick={() => void handleToggleLock(field)}
        title={locked ? 'Locked (click to unlock for agent sync)' : 'Unlocked for agent sync (click to lock)'}
        aria-label={locked ? `Unlock ${field} for agent sync` : `Lock ${field} from agent sync`}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
          locked
            ? 'bg-amber-950/50 text-amber-300 border-amber-700/60 hover:bg-amber-950/80'
            : 'bg-transparent text-slate-500 border-transparent hover:text-slate-300 hover:border-[#242E3F]'
        }`}
      >
        {locked ? (
          <>
            <Lock className="w-2.5 h-2.5" aria-hidden="true" />
            <span>Locked</span>
          </>
        ) : (
          <Unlock className="w-2.5 h-2.5" aria-hidden="true" />
        )}
      </button>
    );
  };

  const saveDescription = async () => {
    if (description === project.description) return;
    setSavingDesc(true);
    try {
      await window.launchdeck.updateProject(project.id, {
        description,
        lockedFields: lockFields(['description'])
      });
      await refreshProjects();
    } finally {
      setSavingDesc(false);
    }
  };

  const updateStatus = async (status: ProjectStatus) => {
    await window.launchdeck.updateProject(project.id, {
      status,
      lockedFields: lockFields(['status'])
    });
    await refreshProjects();
  };

  const toggleAiTool = async (tool: string) => {
    const clean = tool.trim();
    if (!clean) return;
    const exists = project.aiTools.includes(clean);
    const next = exists ? project.aiTools.filter((t) => t !== clean) : [...project.aiTools, clean];
    await window.launchdeck.updateProject(project.id, {
      aiTools: next,
      lockedFields: lockFields(['aiTools'])
    });
    await refreshProjects();
  };

  const addCustomAiTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiInput.trim()) return;
    if (!project.aiTools.includes(aiInput.trim())) {
      await window.launchdeck.updateProject(project.id, {
        aiTools: [...project.aiTools, aiInput.trim()],
        lockedFields: lockFields(['aiTools'])
      });
      await refreshProjects();
    }
    setAiInput('');
  };

  const addStackTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = stackInput.trim();
    if (!clean) return;
    if (!project.techStack.includes(clean)) {
      await window.launchdeck.updateProject(project.id, {
        techStack: [...project.techStack, clean],
        lockedFields: lockFields(['techStack'])
      });
      await refreshProjects();
    }
    setStackInput('');
  };

  const removeStackTag = async (tag: string) => {
    await window.launchdeck.updateProject(project.id, {
      techStack: project.techStack.filter((t) => t !== tag),
      lockedFields: lockFields(['techStack'])
    });
    await refreshProjects();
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
    pushToast('Updated collections.', 'info');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Main Column */}
      <div className="lg:col-span-2 space-y-5">
        {/* Description */}
        <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor="project-desc" className="text-xs font-semibold text-slate-200">
                Description
              </label>
              {renderLockButton('description')}
            </div>
            <div className="flex items-center gap-2">
              {project.lastAgentSyncAt && (
                <span className="text-[11px] font-mono text-slate-500">
                  Last synced by agent · {formatRelativeDate(project.lastAgentSyncAt)}
                </span>
              )}
              {savingDesc && <span className="text-[11px] text-emerald-400">Saving...</span>}
            </div>
          </div>
          <textarea
            id="project-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => void saveDescription()}
            placeholder="Write what this project does, what AI workflow built it, or what you want to tackle next..."
            className="w-full rounded-md bg-[#0B0E13] border border-[#242E3F] focus:border-emerald-500/70 p-3 text-sm text-slate-200 placeholder:text-slate-600 outline-none resize-y"
          />
        </section>

        {/* Launch Profile Summary */}
        <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-3">
          <h2 className="text-xs font-semibold text-slate-200">Launch Target</h2>
          {project.kind === 'url' && (
            <div className="font-mono text-xs text-sky-300 bg-[#0B0E13] border border-[#242E3F] rounded px-3 py-2 break-all">
              {project.url ?? 'No URL configured'}
            </div>
          )}
          {project.kind === 'executable' && (
            <div className="font-mono text-xs text-amber-300 bg-[#0B0E13] border border-[#242E3F] rounded px-3 py-2 break-all">
              {project.executablePath ?? 'No executable configured'}
            </div>
          )}
          {project.kind === 'code' && (
            <div className="space-y-2">
              {project.playCommands.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No play commands configured yet. Open the Config tab to add one.
                </p>
              ) : (
                project.playCommands.map((cmd) => (
                  <div
                    key={cmd.id}
                    className="rounded bg-[#0B0E13] border border-[#242E3F] px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-medium text-slate-200">{cmd.label}</span>
                      <code className="text-xs font-mono text-emerald-300 bg-[#161C26] px-2 py-0.5 rounded">
                        {cmd.command}
                      </code>
                    </div>
                    {cmd.cwd && (
                      <span className="text-[11px] font-mono text-slate-500">cwd: {cmd.cwd}</span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {project.rootPath && (
            <div className="text-[11px] font-mono text-slate-500 break-all pt-1">
              Path: {project.rootPath}
            </div>
          )}
        </section>

        {/* Live Git Commit Card */}
        {git?.isRepo && (
          <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-2">
            <h2 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <GitCommitHorizontal className="w-4 h-4 text-slate-400" aria-hidden="true" />
              Latest Git Activity
            </h2>
            {git.lastCommitHash ? (
              <div className="rounded bg-[#0B0E13] border border-[#242E3F] p-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-200 font-medium truncate">
                    {git.lastCommitMessage}
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-slate-500">
                    {git.lastCommitHash} · branch {git.branch}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 shrink-0">
                  {formatRelativeDate(git.lastCommitDate)}
                </span>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Repository initialized with no commits yet.</p>
            )}
          </section>
        )}
      </div>

      {/* Right Metadata Rail */}
      <div className="space-y-5">
        {/* Status */}
        <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Lifecycle Status</h2>
            {renderLockButton('status')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUS_LIST.map((st) => {
              const active = project.status === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => void updateStatus(st)}
                  className={`px-2.5 py-1 rounded text-xs border transition-colors ${
                    active
                      ? `${STATUS_META[st].bg} ${STATUS_META[st].text} ${STATUS_META[st].border} font-semibold`
                      : 'bg-[#0B0E13] text-slate-400 border-[#242E3F] hover:text-slate-200'
                  }`}
                >
                  {STATUS_META[st].label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Built With AI Tools */}
        <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Built With (AI Tool / Model)</h2>
            {renderLockButton('aiTools')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Array.from(new Set([...AI_TOOL_PRESETS, ...project.aiTools])).map((tool) => {
              const selected = project.aiTools.includes(tool);
              return (
                <button
                  key={tool}
                  type="button"
                  onClick={() => void toggleAiTool(tool)}
                  className={`px-2 py-1 rounded text-xs border flex items-center gap-1 transition-colors ${
                    selected
                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-600/60 font-medium'
                      : 'bg-[#0B0E13] text-slate-400 border-[#242E3F] hover:text-slate-200'
                  }`}
                >
                  {selected && <Check className="w-3 h-3" aria-hidden="true" />}
                  {tool}
                </button>
              );
            })}
          </div>

          <form onSubmit={addCustomAiTool} className="flex gap-1.5">
            <input
              type="text"
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder="Add custom AI tool or model..."
              className="flex-1 h-8 px-2.5 rounded bg-[#0B0E13] border border-[#242E3F] text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              aria-label="Add AI tool"
              className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-slate-200"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>
        </section>

        {/* Tech Stack */}
        <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Tech Stack</h2>
            {renderLockButton('techStack')}
          </div>
          {project.techStack.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {project.techStack.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161C26] border border-[#242E3F] text-xs text-slate-200 font-mono"
                >
                  {tag}
                  <button
                    type="button"
                    onClick={() => void removeStackTag(tag)}
                    aria-label={`Remove ${tag}`}
                    className="text-slate-500 hover:text-red-400"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <form onSubmit={addStackTag} className="flex gap-1.5">
            <input
              type="text"
              value={stackInput}
              onChange={(e) => setStackInput(e.target.value)}
              placeholder="Add stack tag (e.g. FastAPI, Unity)..."
              className="flex-1 h-8 px-2.5 rounded bg-[#0B0E13] border border-[#242E3F] text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              aria-label="Add tech stack tag"
              className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-slate-200"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>
        </section>

        {/* Collections */}
        {collections.length > 0 && (
          <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-4 space-y-2.5">
            <h2 className="text-xs font-semibold text-slate-200">Collections</h2>
            <div className="flex flex-wrap gap-1.5">
              {collections.map((col) => {
                const inCol = col.projectIds.includes(project.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => void toggleCollection(col.id)}
                    className={`px-2.5 py-1 rounded text-xs border flex items-center gap-1.5 transition-colors ${
                      inCol
                        ? 'bg-[#1C2431] text-slate-100 border-[#334155] font-medium'
                        : 'bg-[#0B0E13] text-slate-400 border-[#242E3F] hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-sm"
                      style={{ backgroundColor: col.color }}
                    />
                    {col.name}
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
