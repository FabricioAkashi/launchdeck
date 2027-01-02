import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  EyeOff,
  FolderOpen,
  HelpCircle,
  Image as ImageIcon,
  Lock,
  Plus,
  Save,
  Trash2,
  Unlock,
  X
} from 'lucide-react';
import {
  ACCENT_PALETTE,
  type LaunchTarget,
  type LockableProjectField,
  type PlayCommand,
  type Project,
  type ProjectKind,
  type SecondaryAction
} from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { assetUrl, formatRelativeDate } from '../../utils/format';

export const ConfigTab: React.FC<{ project: Project }> = ({ project }) => {
  const { refreshProjects, selectProject, openGuide, pushToast } = useLauncherStore();

  const [name, setName] = useState(project.name);
  const [kind, setKind] = useState<ProjectKind>(project.kind);
  const [rootPath, setRootPath] = useState(project.rootPath ?? '');
  const [executablePath, setExecutablePath] = useState(project.executablePath ?? '');
  const [url, setUrl] = useState(project.url ?? '');
  const [localPreviewUrl, setLocalPreviewUrl] = useState(project.localPreviewUrl ?? '');
  const [launchTarget, setLaunchTarget] = useState<LaunchTarget>(project.launchTarget);
  const [accentColor, setAccentColor] = useState(project.accentColor);
  const [playCommands, setPlayCommands] = useState<PlayCommand[]>(project.playCommands);
  const [secondaryActions, setSecondaryActions] = useState<SecondaryAction[]>(
    project.secondaryActions
  );
  const [expandedEnvIds, setExpandedEnvIds] = useState<Record<string, boolean>>({});
  const [envDraftsByCmd, setEnvDraftsByCmd] = useState<
    Record<string, Array<{ id: string; key: string; value: string }>>
  >({});
  const [saving, setSaving] = useState(false);

  const buildEnvDrafts = (cmds: PlayCommand[]) => {
    const map: Record<string, Array<{ id: string; key: string; value: string }>> = {};
    for (const c of cmds) {
      map[c.id] = Object.entries(c.env ?? {}).map(([key, value]) => ({
        id: crypto.randomUUID(),
        key,
        value
      }));
    }
    return map;
  };

  useEffect(() => {
    setName(project.name);
    setKind(project.kind);
    setRootPath(project.rootPath ?? '');
    setExecutablePath(project.executablePath ?? '');
    setUrl(project.url ?? '');
    setLocalPreviewUrl(project.localPreviewUrl ?? '');
    setLaunchTarget(project.launchTarget);
    setAccentColor(project.accentColor);
    setPlayCommands(project.playCommands);
    setSecondaryActions(project.secondaryActions);
    setEnvDraftsByCmd(buildEnvDrafts(project.playCommands));
  }, [project]);

  const isLocked = (field: LockableProjectField) => project.lockedFields.includes(field);

  const handleToggleLock = async (field: LockableProjectField) => {
    const nextLocked = !isLocked(field);
    await window.launchdeck.toggleProjectFieldLock(project.id, field, nextLocked);
    await refreshProjects();
    pushToast(
      nextLocked
        ? `Locked "${field}" against agent sync.`
        : `Unlocked "${field}" for agent sync.`,
      'info'
    );
  };

  const renderLockChip = (field: LockableProjectField) => {
    const locked = isLocked(field);
    return (
      <button
        type="button"
        onClick={() => void handleToggleLock(field)}
        title={locked ? 'Locked (click to unlock for agent sync)' : 'Click to lock from agent sync'}
        aria-label={locked ? `Unlock ${field} for agent sync` : `Lock ${field} from agent sync`}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] transition-colors ${
          locked
            ? 'bg-[#2E261A] text-[#E5A93B]'
            : 'text-[#646975] hover:text-[#EAECEF] hover:bg-[#25252C]'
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextName = name.trim() || project.name;
      const nextUrl = url.trim() || null;
      const nextPlayCommands = playCommands
        .filter((c) => c.command.trim().length > 0)
        .map((c) => {
          const rows = envDraftsByCmd[c.id] ?? [];
          const envObj: Record<string, string> = {};
          for (const row of rows) {
            const k = row.key.trim();
            if (k) envObj[k] = row.value;
          }
          return {
            ...c,
            env: Object.keys(envObj).length > 0 ? envObj : undefined
          };
        });
      const nextSecondary = secondaryActions.filter((a) => a.label.trim() && a.target.trim());

      const newlyLocked = new Set<LockableProjectField>(project.lockedFields);
      if (nextName !== project.name) newlyLocked.add('name');
      if (nextUrl !== project.url) newlyLocked.add('url');
      if (accentColor !== project.accentColor) newlyLocked.add('accentColor');
      if (JSON.stringify(nextPlayCommands) !== JSON.stringify(project.playCommands)) {
        newlyLocked.add('playCommands');
      }
      if (JSON.stringify(nextSecondary) !== JSON.stringify(project.secondaryActions)) {
        newlyLocked.add('secondaryActions');
      }

      await window.launchdeck.updateProject(project.id, {
        name: nextName,
        kind,
        rootPath: rootPath.trim() || null,
        executablePath: executablePath.trim() || null,
        url: nextUrl,
        localPreviewUrl: localPreviewUrl.trim() || null,
        launchTarget: kind === 'url' ? 'url' : nextUrl ? launchTarget : 'local',
        accentColor,
        playCommands: nextPlayCommands,
        secondaryActions: nextSecondary,
        lockedFields: Array.from(newlyLocked)
      });
      await refreshProjects();
      pushToast('Saved project configuration.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const addPlayCommand = () => {
    const newId = crypto.randomUUID();
    setPlayCommands((prev) => [
      ...prev,
      {
        id: newId,
        label: prev.length === 0 ? 'Dev Server' : `Process ${prev.length + 1}`,
        command: '',
        cwd: '',
        autoOpenUrl: prev.length === 0
      }
    ]);
    setEnvDraftsByCmd((prev) => ({ ...prev, [newId]: [] }));
  };

  const addEnvRow = (cmdId: string) => {
    setExpandedEnvIds((prev) => ({ ...prev, [cmdId]: true }));
    setEnvDraftsByCmd((prev) => ({
      ...prev,
      [cmdId]: [...(prev[cmdId] ?? []), { id: crypto.randomUUID(), key: '', value: '' }]
    }));
  };

  const updateEnvRow = (cmdId: string, rowId: string, field: 'key' | 'value', val: string) => {
    setEnvDraftsByCmd((prev) => ({
      ...prev,
      [cmdId]: (prev[cmdId] ?? []).map((r) => (r.id === rowId ? { ...r, [field]: val } : r))
    }));
  };

  const removeEnvRow = (cmdId: string, rowId: string) => {
    setEnvDraftsByCmd((prev) => ({
      ...prev,
      [cmdId]: (prev[cmdId] ?? []).filter((r) => r.id !== rowId)
    }));
  };

  const addSecondaryAction = () => {
    setSecondaryActions((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: 'Open Prod URL',
        kind: 'url',
        target: ''
      }
    ]);
  };

  const handleDropImage = (slot: 'cover' | 'hero') => (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await window.launchdeck.saveImageDataUrl(project.id, slot, reader.result);
        await window.launchdeck.toggleProjectFieldLock(
          project.id,
          slot === 'cover' ? 'coverImage' : 'heroImage',
          true
        );
        await refreshProjects();
        pushToast(`Updated ${slot} image.`, 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePasteImage = (slot: 'cover' | 'hero') => (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await window.launchdeck.saveImageDataUrl(project.id, slot, reader.result);
        await window.launchdeck.toggleProjectFieldLock(
          project.id,
          slot === 'cover' ? 'coverImage' : 'heroImage',
          true
        );
        await refreshProjects();
        pushToast(`Pasted ${slot} image.`, 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleHide = async () => {
    await window.launchdeck.updateProject(project.id, { hidden: true });
    await refreshProjects();
    selectProject(null);
    pushToast(`Hidden "${project.name}". Restore hidden projects in Settings.`, 'info');
  };

  const handleDelete = async () => {
    await window.launchdeck.deleteProject(project.id);
    await refreshProjects();
    selectProject(null);
    pushToast(`Removed "${project.name}" from Launchdeck (local files untouched).`, 'info');
  };

  const coverPreview = assetUrl(project.coverImage);
  const heroPreview = assetUrl(project.heroImage);

  const jumpToSection = (sectionId: string) => {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <form onSubmit={handleSave} className="space-y-4 pb-2">
      {/* Compact Section Jump Strip + Field Locks Guide Link */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {[
            ['cfg-sec-general', 'General'],
            ...(kind === 'code' ? [['cfg-sec-commands', 'Run Commands']] : []),
            ['cfg-sec-actions', 'Actions'],
            ['cfg-sec-artwork', 'Artwork']
          ].map(([secId, label]) => (
            <button
              key={secId}
              type="button"
              onClick={() => jumpToSection(secId)}
              className="h-7 px-2.5 rounded-[8px] bg-[#202026] hover:bg-[#25252C] text-[11px] text-[#9297A3] hover:text-[#EAECEF] transition-colors"
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => openGuide('manifests')}
          className="inline-flex items-center gap-1 text-[11px] text-[#9297A3] hover:text-[#EA8949] transition-colors"
        >
          <HelpCircle className="w-3 h-3" aria-hidden="true" />
          How field locks & manifests work
        </button>
      </div>

      {/* General & Paths */}
      <section id="cfg-sec-general" className="rounded-[12px] bg-[#202026] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#EAECEF]">General & Paths</h2>
          {project.lastAgentSyncAt && (
            <span className="text-[11px] font-mono text-[#646975]">
              Synced {formatRelativeDate(project.lastAgentSyncAt)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="cfg-name" className="block text-xs text-[#9297A3]">
                Project Name
              </label>
              {renderLockChip('name')}
            </div>
            <input
              id="cfg-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-3 rounded-[10px] bg-[#111113] text-sm text-[#EAECEF]"
            />
          </div>

          <div>
            <label htmlFor="cfg-kind" className="block text-xs text-[#9297A3] mb-1">
              Launch Type
            </label>
            <select
              id="cfg-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as ProjectKind)}
              className="w-full h-9 px-3 rounded-[10px] bg-[#111113] text-sm text-[#EAECEF]"
            >
              <option value="code" className="bg-[#19191D]">
                Local App / Dev Server
              </option>
              <option value="executable" className="bg-[#19191D]">
                Compiled Binary / Game (.exe)
              </option>
              <option value="url" className="bg-[#19191D]">
                Hosted Web URL
              </option>
            </select>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="cfg-root" className="block text-xs text-[#9297A3] mb-1">
              Local Project Folder
            </label>
            <div className="flex gap-2">
              <input
                id="cfg-root"
                type="text"
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder="C:\dev\my-project"
                className="flex-1 h-9 px-3 rounded-[10px] bg-[#111113] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
              />
              <button
                type="button"
                onClick={async () => {
                  const picked = await window.launchdeck.pickFolder();
                  if (picked) setRootPath(picked);
                }}
                className="h-9 px-3 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                Browse
              </button>
            </div>
          </div>

          {kind === 'executable' && (
            <div>
              <label htmlFor="cfg-exe" className="block text-xs text-[#9297A3] mb-1">
                Executable Path (.exe)
              </label>
              <div className="flex gap-2">
                <input
                  id="cfg-exe"
                  type="text"
                  value={executablePath}
                  onChange={(e) => setExecutablePath(e.target.value)}
                  placeholder="C:\path\to\game.exe"
                  className="flex-1 h-9 px-3 rounded-[10px] bg-[#111113] font-mono text-xs text-[#EAECEF]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await window.launchdeck.pickExecutable();
                    if (picked) setExecutablePath(picked);
                  }}
                  className="h-9 px-3 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF]"
                >
                  Browse
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="cfg-url" className="block text-xs text-[#9297A3]">
                {kind === 'url' ? 'Hosted App URL' : 'Live / Production URL (optional)'}
              </label>
              {renderLockChip('url')}
            </div>
            <input
              id="cfg-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://my-app.vercel.app"
              className="w-full h-9 px-3 rounded-[10px] bg-[#111113] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
            />
          </div>

          {kind === 'code' && (
            <div>
              <label htmlFor="cfg-local-preview-url" className="block text-xs text-[#9297A3] mb-1">
                Local Preview URL Override (optional, for multi-port apps)
              </label>
              <input
                id="cfg-local-preview-url"
                type="url"
                value={localPreviewUrl}
                onChange={(e) => setLocalPreviewUrl(e.target.value)}
                placeholder="http://localhost:5173"
                className="w-full h-9 px-3 rounded-[10px] bg-[#111113] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
              />
            </div>
          )}

          {kind !== 'url' && url.trim() && (
            <div>
              <label htmlFor="cfg-launch-target" className="block text-xs text-[#9297A3] mb-1">
                Default RUN Target
              </label>
              <select
                id="cfg-launch-target"
                value={launchTarget}
                onChange={(e) => setLaunchTarget(e.target.value as LaunchTarget)}
                className="w-full h-9 px-3 rounded-[10px] bg-[#111113] text-sm text-[#EAECEF]"
              >
                <option value="local" className="bg-[#19191D]">
                  Local (Commands / Binary)
                </option>
                <option value="url" className="bg-[#19191D]">
                  Live URL (Open in Browser)
                </option>
              </select>
            </div>
          )}
        </div>
      </section>

      {/* Primary Run Commands */}
      {kind === 'code' && (
        <section id="cfg-sec-commands" className="rounded-[12px] bg-[#202026] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#EAECEF]">Primary Run Commands</h2>
                {renderLockChip('playCommands')}
              </div>
              <p className="text-xs text-[#646975]">
                Launch one or multiple concurrent commands on RUN.
              </p>
            </div>
            <button
              type="button"
              onClick={addPlayCommand}
              className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Command
            </button>
          </div>

          <div className="space-y-2">
            {playCommands.map((cmd, idx) => {
              const envRows = envDraftsByCmd[cmd.id] ?? [];
              const envExpanded = Boolean(expandedEnvIds[cmd.id]);
              const envCount = envRows.filter((r) => r.key.trim().length > 0).length;
              return (
                <div key={cmd.id} className="rounded-[10px] bg-[#19191D] p-2.5 space-y-2">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={cmd.label}
                      onChange={(e) =>
                        setPlayCommands((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, label: e.target.value } : c))
                        )
                      }
                      placeholder="Label"
                      aria-label="Command label"
                      className="md:col-span-3 h-8 px-2.5 rounded-[8px] bg-[#111113] text-xs text-[#EAECEF]"
                    />
                    <input
                      type="text"
                      value={cmd.command}
                      onChange={(e) =>
                        setPlayCommands((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, command: e.target.value } : c))
                        )
                      }
                      placeholder="pnpm dev"
                      aria-label="Shell command"
                      className="md:col-span-4 h-8 px-2.5 rounded-[8px] bg-[#111113] font-mono text-xs text-[#EA8949]"
                    />
                    <input
                      type="text"
                      value={cmd.cwd ?? ''}
                      onChange={(e) =>
                        setPlayCommands((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, cwd: e.target.value || undefined } : c
                          )
                        )
                      }
                      placeholder="Subfolder"
                      aria-label="Working directory"
                      className="md:col-span-3 h-8 px-2.5 rounded-[8px] bg-[#111113] font-mono text-xs text-[#9297A3]"
                    />
                    <div className="md:col-span-2 flex items-center justify-between gap-1">
                      <label className="inline-flex items-center gap-1 text-[11px] text-[#9297A3]">
                        <input
                          type="checkbox"
                          checked={cmd.autoOpenUrl !== false}
                          onChange={(e) =>
                            setPlayCommands((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, autoOpenUrl: e.target.checked } : c
                              )
                            )
                          }
                          className="accent-[#E07A38]"
                        />
                        Open URL
                      </label>
                      <button
                        type="button"
                        onClick={() => setPlayCommands((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove command"
                        className="text-[#646975] hover:text-[#E05252] p-1"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Collapsible Env Vars (KEY=VALUE) editor */}
                  <div className="pt-1 border-t border-white/[0.04]">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedEnvIds((prev) => ({ ...prev, [cmd.id]: !prev[cmd.id] }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-[#9297A3] hover:text-[#EAECEF]"
                      >
                        {envExpanded ? (
                          <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>Env Vars{envCount > 0 ? ` (${envCount})` : ''}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addEnvRow(cmd.id)}
                        className="text-[11px] text-[#9297A3] hover:text-[#EA8949] inline-flex items-center gap-0.5"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Add Var
                      </button>
                    </div>

                    {envExpanded && (
                      <div className="mt-2 space-y-1.5">
                        {envRows.length === 0 ? (
                          <p className="text-[11px] text-[#646975]">
                            No overrides yet (e.g. PORT=3001). Click Add Var to inject environment variables on RUN.
                          </p>
                        ) : (
                          envRows.map((row) => (
                            <div key={row.id} className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={row.key}
                                onChange={(e) => updateEnvRow(cmd.id, row.id, 'key', e.target.value)}
                                placeholder="KEY (e.g. PORT)"
                                aria-label="Environment variable key"
                                className="w-40 h-7 px-2 rounded-[7px] bg-[#111113] font-mono text-[11px] text-[#EAECEF] placeholder:text-[#646975]"
                              />
                              <span className="text-[#646975] font-mono text-xs">=</span>
                              <input
                                type="text"
                                value={row.value}
                                onChange={(e) =>
                                  updateEnvRow(cmd.id, row.id, 'value', e.target.value)
                                }
                                placeholder="VALUE"
                                aria-label="Environment variable value"
                                className="flex-1 min-w-0 h-7 px-2 rounded-[7px] bg-[#111113] font-mono text-[11px] text-[#9297A3] placeholder:text-[#646975]"
                              />
                              <button
                                type="button"
                                onClick={() => removeEnvRow(cmd.id, row.id)}
                                aria-label="Remove env variable"
                                className="text-[#646975] hover:text-[#E05252] p-1"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Secondary Actions */}
      <section id="cfg-sec-actions" className="rounded-[12px] bg-[#202026] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#EAECEF]">Secondary Launch Actions</h2>
              {renderLockChip('secondaryActions')}
            </div>
            <p className="text-xs text-[#646975]">
              Appears in the dropdown beside RUN.
            </p>
          </div>
          <button
            type="button"
            onClick={addSecondaryAction}
            className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Action
          </button>
        </div>

        {secondaryActions.length > 0 && (
          <div className="space-y-2">
            {secondaryActions.map((act, idx) => (
              <div
                key={act.id}
                className="rounded-[10px] bg-[#19191D] p-2.5 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
              >
                <select
                  value={act.kind}
                  onChange={(e) =>
                    setSecondaryActions((prev) =>
                      prev.map((a, i) =>
                        i === idx ? { ...a, kind: e.target.value as SecondaryAction['kind'] } : a
                      )
                    )
                  }
                  aria-label="Action kind"
                  className="md:col-span-2 h-8 px-2 rounded-[8px] bg-[#111113] text-xs text-[#EAECEF]"
                >
                  <option value="url" className="bg-[#19191D]">
                    URL
                  </option>
                  <option value="command" className="bg-[#19191D]">
                    Command
                  </option>
                  <option value="executable" className="bg-[#19191D]">
                    Executable
                  </option>
                </select>
                <input
                  type="text"
                  value={act.label}
                  onChange={(e) =>
                    setSecondaryActions((prev) =>
                      prev.map((a, i) => (i === idx ? { ...a, label: e.target.value } : a))
                    )
                  }
                  placeholder="Label"
                  aria-label="Action label"
                  className="md:col-span-3 h-8 px-2.5 rounded-[8px] bg-[#111113] text-xs text-[#EAECEF]"
                />
                <input
                  type="text"
                  value={act.target}
                  onChange={(e) =>
                    setSecondaryActions((prev) =>
                      prev.map((a, i) => (i === idx ? { ...a, target: e.target.value } : a))
                    )
                  }
                  placeholder="Target command, URL, or .exe"
                  aria-label="Action target"
                  className="md:col-span-6 h-8 px-2.5 rounded-[8px] bg-[#111113] font-mono text-xs text-[#EAECEF]"
                />
                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSecondaryActions((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove action"
                    className="text-[#646975] hover:text-[#E05252] p-1"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Artwork & Accent */}
      <section id="cfg-sec-artwork" className="rounded-[12px] bg-[#202026] p-4 space-y-4">
        <h2 className="text-sm font-semibold text-[#EAECEF]">Artwork & Accent</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {(
            [
              ['cover', 'Library Cover Art', coverPreview],
              ['hero', 'Hero Preview Art', heroPreview]
            ] as const
          ).map(([slot, title, preview]) => (
            <div
              key={slot}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropImage(slot)}
              onPaste={handlePasteImage(slot)}
              tabIndex={0}
              className="rounded-[10px] bg-[#19191D] p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-[#EAECEF]">{title}</span>
                  {renderLockChip(slot === 'cover' ? 'coverImage' : 'heroImage')}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const updated = await window.launchdeck.pickAndSaveImage(project.id, slot);
                      if (updated) {
                        await window.launchdeck.toggleProjectFieldLock(
                          project.id,
                          slot === 'cover' ? 'coverImage' : 'heroImage',
                          true
                        );
                        await refreshProjects();
                        pushToast(`Updated ${slot} image.`, 'success');
                      }
                    }}
                    className="h-7 px-2 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF] flex items-center gap-1"
                  >
                    <ImageIcon className="w-3 h-3" aria-hidden="true" />
                    Choose
                  </button>
                  {preview && (
                    <button
                      type="button"
                      onClick={async () => {
                        await window.launchdeck.clearProjectImage(project.id, slot);
                        await refreshProjects();
                      }}
                      className="h-7 px-2 rounded-[8px] bg-[#25252C] hover:bg-[#E05252]/20 text-[11px] text-[#9297A3] hover:text-[#E05252]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {preview ? (
                <img
                  src={preview}
                  alt={title}
                  className="w-full aspect-[16/9] object-cover rounded-[8px]"
                />
              ) : (
                <div className="w-full aspect-[16/9] rounded-[8px] bg-[#111113] flex items-center justify-center text-center p-4 text-[11px] text-[#646975]">
                  Drop an image here, click and press Ctrl+V, or click Choose.
                </div>
              )}
            </div>
          ))}
        </div>

        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="block text-xs text-[#9297A3]">Procedural Accent Color</span>
            {renderLockChip('accentColor')}
          </div>
          <div className="flex items-center gap-2">
            {ACCENT_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAccentColor(c)}
                aria-label={`Select accent ${c}`}
                className={`w-6 h-6 rounded-full transition-transform ${
                  accentColor === c ? 'ring-2 ring-white scale-110' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Sticky Bottom Save & Danger Bar */}
      <div className="sticky bottom-0 z-10 -mx-1 px-3 py-2.5 rounded-[12px] bg-[#19191D]/95 backdrop-blur-sm border border-white/[0.06] shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleHide()}
            className="h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#9297A3] hover:text-[#EAECEF] flex items-center gap-1.5"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            Hide
          </button>

          <button
            type="button"
            onClick={() => void handleDelete()}
            className="h-8 px-3 rounded-[9px] bg-[#E05252]/14 hover:bg-[#E05252]/25 text-xs text-[#F9B4B4] flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Remove
          </button>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="ld-press h-8 px-4 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 disabled:opacity-60"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </div>
    </form>
  );
};
