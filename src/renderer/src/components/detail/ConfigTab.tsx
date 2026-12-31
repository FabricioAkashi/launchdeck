import React, { useEffect, useState } from 'react';
import { EyeOff, FolderOpen, Image as ImageIcon, Lock, Plus, Save, Trash2, Unlock, X } from 'lucide-react';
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
  const { refreshProjects, selectProject, pushToast } = useLauncherStore();

  const [name, setName] = useState(project.name);
  const [kind, setKind] = useState<ProjectKind>(project.kind);
  const [rootPath, setRootPath] = useState(project.rootPath ?? '');
  const [executablePath, setExecutablePath] = useState(project.executablePath ?? '');
  const [url, setUrl] = useState(project.url ?? '');
  const [launchTarget, setLaunchTarget] = useState<LaunchTarget>(project.launchTarget);
  const [accentColor, setAccentColor] = useState(project.accentColor);
  const [playCommands, setPlayCommands] = useState<PlayCommand[]>(project.playCommands);
  const [secondaryActions, setSecondaryActions] = useState<SecondaryAction[]>(
    project.secondaryActions
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(project.name);
    setKind(project.kind);
    setRootPath(project.rootPath ?? '');
    setExecutablePath(project.executablePath ?? '');
    setUrl(project.url ?? '');
    setLaunchTarget(project.launchTarget);
    setAccentColor(project.accentColor);
    setPlayCommands(project.playCommands);
    setSecondaryActions(project.secondaryActions);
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextName = name.trim() || project.name;
      const nextUrl = url.trim() || null;
      const nextPlayCommands = playCommands.filter((c) => c.command.trim().length > 0);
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
    setPlayCommands((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: prev.length === 0 ? 'Dev Server' : `Process ${prev.length + 1}`,
        command: '',
        cwd: '',
        autoOpenUrl: prev.length === 0
      }
    ]);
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
    pushToast(`Hidden "${project.name}". You can restore hidden projects in Settings.`, 'info');
  };

  const handleDelete = async () => {
    await window.launchdeck.deleteProject(project.id);
    await refreshProjects();
    selectProject(null);
    pushToast(`Removed "${project.name}" from Launchdeck (local files untouched).`, 'info');
  };

  const coverPreview = assetUrl(project.coverImage);
  const heroPreview = assetUrl(project.heroImage);

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      {/* Identity & Paths */}
      <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">General & Paths</h2>
          {project.lastAgentSyncAt && (
            <span className="text-[11px] font-mono text-slate-500">
              Last synced by agent · {formatRelativeDate(project.lastAgentSyncAt)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="cfg-name" className="block text-xs text-slate-400">
                Project Name
              </label>
              {renderLockChip('name')}
            </div>
            <input
              id="cfg-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label htmlFor="cfg-kind" className="block text-xs text-slate-400 mb-1">
              Launch Type
            </label>
            <select
              id="cfg-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as ProjectKind)}
              className="w-full h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] text-sm text-slate-100 outline-none focus:border-emerald-500"
            >
              <option value="code">Local App / Dev Server (Commands)</option>
              <option value="executable">Compiled Binary / Game (.exe)</option>
              <option value="url">Hosted Web URL</option>
            </select>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="cfg-root" className="block text-xs text-slate-400 mb-1">
              Local Project Folder (for IDE quick-open, Git status, and commands)
            </label>
            <div className="flex gap-2">
              <input
                id="cfg-root"
                type="text"
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder="C:\dev\my-project"
                className="flex-1 h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] font-mono text-xs text-slate-200 outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={async () => {
                  const picked = await window.launchdeck.pickFolder();
                  if (picked) setRootPath(picked);
                }}
                className="h-9 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                Browse
              </button>
            </div>
          </div>

          {kind === 'executable' && (
            <div>
              <label htmlFor="cfg-exe" className="block text-xs text-slate-400 mb-1">
                Executable Path (.exe)
              </label>
              <div className="flex gap-2">
                <input
                  id="cfg-exe"
                  type="text"
                  value={executablePath}
                  onChange={(e) => setExecutablePath(e.target.value)}
                  placeholder="C:\path\to\game.exe"
                  className="flex-1 h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] font-mono text-xs text-slate-200 outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await window.launchdeck.pickExecutable();
                    if (picked) setExecutablePath(picked);
                  }}
                  className="h-9 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200"
                >
                  Browse
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="cfg-url" className="block text-xs text-slate-400">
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
              className="w-full h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] font-mono text-xs text-slate-200 outline-none focus:border-emerald-500"
            />
          </div>

          {kind !== 'url' && url.trim() && (
            <div>
              <label htmlFor="cfg-launch-target" className="block text-xs text-slate-400 mb-1">
                Default RUN Target
              </label>
              <select
                id="cfg-launch-target"
                value={launchTarget}
                onChange={(e) => setLaunchTarget(e.target.value as LaunchTarget)}
                className="w-full h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] text-sm text-slate-100 outline-none focus:border-emerald-500"
              >
                <option value="local">Local (Commands / Binary)</option>
                <option value="url">Live URL (Open in Browser)</option>
              </select>
            </div>
          )}
        </div>
      </section>

      {/* Multi-Command Primary Play Actions */}
      {kind === 'code' && (
        <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">Primary Run Commands</h2>
                {renderLockChip('playCommands')}
              </div>
              <p className="text-xs text-slate-500">
                Add one or multiple commands (for example Backend + Frontend) to launch together on RUN.
              </p>
            </div>
            <button
              type="button"
              onClick={addPlayCommand}
              className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Command
            </button>
          </div>

          <div className="space-y-2.5">
            {playCommands.map((cmd, idx) => (
              <div
                key={cmd.id}
                className="rounded-md bg-[#0B0E13] border border-[#242E3F] p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
              >
                <input
                  type="text"
                  value={cmd.label}
                  onChange={(e) =>
                    setPlayCommands((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, label: e.target.value } : c))
                    )
                  }
                  placeholder="Label (e.g. Frontend)"
                  aria-label="Command label"
                  className="md:col-span-3 h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] text-xs text-slate-100 outline-none focus:border-emerald-500"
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
                  className="md:col-span-4 h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] font-mono text-xs text-emerald-300 outline-none focus:border-emerald-500"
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
                  placeholder="Subfolder (optional)"
                  aria-label="Working directory"
                  className="md:col-span-3 h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] font-mono text-xs text-slate-300 outline-none focus:border-emerald-500"
                />
                <div className="md:col-span-2 flex items-center justify-between gap-1">
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-400">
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
                      className="accent-emerald-500"
                    />
                    Open URL
                  </label>
                  <button
                    type="button"
                    onClick={() => setPlayCommands((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove command"
                    className="text-slate-500 hover:text-red-400 p-1"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Secondary Quick-Launch Actions */}
      <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Secondary Launch Actions</h2>
              {renderLockChip('secondaryActions')}
            </div>
            <p className="text-xs text-slate-500">
              Appears in the split dropdown beside the RUN button (e.g. Open Prod URL, Run Build, Launch .exe).
            </p>
          </div>
          <button
            type="button"
            onClick={addSecondaryAction}
            className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1"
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
                className="rounded-md bg-[#0B0E13] border border-[#242E3F] p-2.5 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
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
                  className="md:col-span-2 h-8 px-2 rounded bg-[#161C26] border border-[#242E3F] text-xs text-slate-100"
                >
                  <option value="url">URL</option>
                  <option value="command">Command</option>
                  <option value="executable">Executable</option>
                </select>
                <input
                  type="text"
                  value={act.label}
                  onChange={(e) =>
                    setSecondaryActions((prev) =>
                      prev.map((a, i) => (i === idx ? { ...a, label: e.target.value } : a))
                    )
                  }
                  placeholder="Button label"
                  aria-label="Action label"
                  className="md:col-span-3 h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={act.target}
                  onChange={(e) =>
                    setSecondaryActions((prev) =>
                      prev.map((a, i) => (i === idx ? { ...a, target: e.target.value } : a))
                    )
                  }
                  placeholder={
                    act.kind === 'url'
                      ? 'https://...'
                      : act.kind === 'executable'
                        ? 'C:\\path\\to\\app.exe'
                        : 'pnpm build'
                  }
                  aria-label="Action target"
                  className="md:col-span-6 h-8 px-2.5 rounded bg-[#161C26] border border-[#242E3F] font-mono text-xs text-slate-200"
                />
                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSecondaryActions((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove action"
                    className="text-slate-500 hover:text-red-400 p-1"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Cover Art, Hero Banner & Accent */}
      <section className="rounded-lg bg-[#10141B] border border-[#242E3F] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-100">Artwork & Accent Color</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(
            [
              ['cover', 'Library Cover Art (16:10)', coverPreview],
              ['hero', 'Hero Banner Artwork', heroPreview]
            ] as const
          ).map(([slot, title, preview]) => (
            <div
              key={slot}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropImage(slot)}
              onPaste={handlePasteImage(slot)}
              tabIndex={0}
              className="rounded-lg bg-[#0B0E13] border border-dashed border-[#334155] p-3 space-y-2.5 focus:border-emerald-500 outline-none"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-slate-200">{title}</span>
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
                    className="h-7 px-2 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-[11px] text-slate-200 flex items-center gap-1"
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
                      className="h-7 px-2 rounded bg-[#161C26] hover:bg-red-950/50 border border-[#242E3F] text-[11px] text-slate-400 hover:text-red-300"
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
                  className="w-full aspect-[16/9] object-cover rounded border border-[#242E3F]"
                />
              ) : (
                <div className="w-full aspect-[16/9] rounded bg-[#10141B] flex items-center justify-center text-center p-4 text-[11px] text-slate-500">
                  Drop an image here, click and press Ctrl+V to paste, or click Choose.
                </div>
              )}
            </div>
          ))}
        </div>

        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="block text-xs text-slate-400">Procedural Cover Accent Color</span>
            {renderLockChip('accentColor')}
          </div>
          <div className="flex items-center gap-2">
            {ACCENT_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAccentColor(c)}
                aria-label={`Select accent ${c}`}
                className={`w-6 h-6 rounded-md border-2 transition-transform ${
                  accentColor === c ? 'border-white scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleHide()}
            className="h-9 px-3 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-300 flex items-center gap-1.5"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            Hide from Library
          </button>

          <button
            type="button"
            onClick={() => void handleDelete()}
            className="h-9 px-3 rounded-md bg-red-950/40 hover:bg-red-950/70 border border-red-500/40 text-xs text-red-300 flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Remove Project
          </button>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="h-9 px-5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs flex items-center gap-1.5 disabled:opacity-60"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </div>
    </form>
  );
};
