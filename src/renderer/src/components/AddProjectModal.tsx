import React, { useEffect, useState } from 'react';
import { FolderOpen, Gamepad2, Globe, HelpCircle, Loader2, Terminal, X } from 'lucide-react';
import type { DetectedProjectConfig, PlayCommand, ProjectKind, ProjectStatus, ProjectSuggestion } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';

export const AddProjectModal: React.FC = () => {
  const { addModalOpen, setAddModalOpen, openGuide, refreshProjects, refreshSuggestionCount, selectProject, pushToast } =
    useLauncherStore();

  const [mode, setMode] = useState<ProjectKind>('code');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('wip');
  const [rootPath, setRootPath] = useState('');
  const [executablePath, setExecutablePath] = useState('');
  const [url, setUrl] = useState('');
  const [command, setCommand] = useState('');
  const [detected, setDetected] = useState<DetectedProjectConfig | null>(null);
  const [ogImageUrl, setOgImageUrl] = useState<string | null>(null);
  const [aiTool, setAiTool] = useState('');
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [suggestions, setSuggestions] = useState<ProjectSuggestion[]>([]);
  const [showDismissed, setShowDismissed] = useState(false);

  const reset = () => {
    setMode('code');
    setName('');
    setDescription('');
    setStatus('wip');
    setRootPath('');
    setExecutablePath('');
    setUrl('');
    setCommand('');
    setDetected(null);
    setOgImageUrl(null);
    setAiTool('');
  };

  useEffect(() => {
    if (!addModalOpen) return;
    void window.launchdeck.getProjectSuggestions(true).then((items) => { setSuggestions(items); void refreshSuggestionCount(); });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addModalOpen, setAddModalOpen]);

  const handleAddSuggestion = async (suggestion: ProjectSuggestion) => {
    try {
      const project = await window.launchdeck.addProjectSuggestion(suggestion.rootPath);
      await refreshProjects();
      await refreshSuggestionCount();
      selectProject(project.id);
      setAddModalOpen(false);
      pushToast(`Added "${project.name}" to Launchdeck.`, 'success');
    } catch (err) { pushToast(err instanceof Error ? err.message : String(err), 'error'); }
  };

  const handleDismissSuggestion = async (suggestion: ProjectSuggestion, dismissed: boolean) => {
    await window.launchdeck.dismissProjectSuggestion(suggestion.rootPath, dismissed);
    setSuggestions((prev) => prev.map((item) => item.rootPath === suggestion.rootPath ? { ...item, dismissed } : item));
    await refreshSuggestionCount();
  };

  if (!addModalOpen) return null;

  const handlePickFolder = async () => {
    const picked = await window.launchdeck.pickFolder();
    if (!picked) return;
    setRootPath(picked);
    try {
      const info = await window.launchdeck.detectFolder(picked);
      setDetected(info);
      setName(info.name);
      setDescription(info.description);
      if (info.aiTools.length > 0 && !aiTool.trim()) {
        setAiTool(info.aiTools[0]);
      }
      if (info.kind === 'executable' && info.executablePath) {
        setMode('executable');
        setExecutablePath(info.executablePath);
      } else {
        setMode('code');
        setCommand(info.playCommands[0]?.command ?? '');
      }
    } catch {
      // Fallback gracefully
    }
  };

  const handlePickExe = async () => {
    const picked = await window.launchdeck.pickExecutable();
    if (!picked) return;
    setExecutablePath(picked);
    if (!name.trim()) {
      const base = picked.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? 'App';
      setName(base);
    }
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    const dropped = event.dataTransfer.files[0] as (File & { path?: string }) | undefined;
    const fullPath = dropped?.path;
    if (!fullPath) return;
    event.preventDefault();
    try {
      if (/\.exe$/i.test(fullPath)) {
        const base = fullPath.split(/[\\/]/).pop()?.replace(/\.exe$/i, '') || 'App';
        const project = await window.launchdeck.createProject({ name: base, kind: 'executable', executablePath: fullPath });
        await refreshProjects();
        selectProject(project.id);
      } else {
        const project = await window.launchdeck.addProjectSuggestion(fullPath);
        await refreshProjects();
        await refreshSuggestionCount();
        selectProject(project.id);
      }
      setAddModalOpen(false);
      pushToast('Added dropped project to Launchdeck.', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/\.exe$/i.test(fullPath)) {
        setMode('executable'); setExecutablePath(fullPath); setName(fullPath.split(/[\\/]/).pop()?.replace(/\.exe$/i, '') || 'App');
      } else {
        setMode('code'); setRootPath(fullPath);
        try { const info = await window.launchdeck.detectFolder(fullPath); setDetected(info); setName(info.name); setDescription(info.description); setCommand(info.playCommands[0]?.command ?? ''); } catch { /* retain dropped path */ }
      }
      pushToast(message, 'error');
    }
  };

  const handleFetchUrlMeta = async () => {
    if (!url.trim()) return;
    setFetchingMeta(true);
    try {
      const meta = await window.launchdeck.fetchUrlMetadata(url.trim());
      if (meta.title && !name.trim()) setName(meta.title);
      if (meta.description && !description.trim()) setDescription(meta.description);
      if (meta.ogImageUrl) setOgImageUrl(meta.ogImageUrl);
    } finally {
      setFetchingMeta(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      pushToast('Please enter a project name.', 'error');
      return;
    }
    if (mode === 'url' && !url.trim()) {
      pushToast('Please enter a hosted URL.', 'error');
      return;
    }
    if (mode === 'executable' && !executablePath.trim()) {
      pushToast('Please select an executable file.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const playCommands: PlayCommand[] =
        mode === 'code'
          ? detected && detected.playCommands.length > 1 && command === detected.playCommands[0]?.command
            ? detected.playCommands
            : command.trim()
              ? [
                  {
                    id: crypto.randomUUID(),
                    label: 'Dev Server',
                    command: command.trim(),
                    autoOpenUrl: true
                  }
                ]
              : []
          : [];

      const created = await window.launchdeck.createProject({
        name: name.trim(),
        kind: mode,
        status,
        description: description.trim(),
        rootPath: rootPath.trim() || null,
        executablePath: mode === 'executable' ? executablePath.trim() : null,
        url: url.trim() || null,
        playCommands,
        secondaryActions: detected?.secondaryActions ?? [],
        techStack: detected?.techStack ?? [],
        aiTools: aiTool.trim() ? [aiTool.trim()] : detected?.aiTools ?? [],
        coverImage: detected?.detectedCoverPath ?? null,
        accentColor: detected?.accentColor
      });

      if (mode === 'url' && ogImageUrl) {
        try {
          await window.launchdeck.saveImageFromUrl(created.id, 'cover', ogImageUrl);
        } catch {
          // Non-fatal
        }
      }

      await refreshProjects();
      selectProject(created.id);
      reset();
      setAddModalOpen(false);
      pushToast(`Added "${created.name}" to Launchdeck.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="ld-enter-backdrop fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-project-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAddModalOpen(false);
      }}
    >
      <div
        className="ld-enter-modal w-full max-w-xl rounded-[16px] bg-[#19191D] border border-white/[0.06] shadow-2xl overflow-hidden"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => void handleDrop(event)}
      >
        <div className="px-5 py-4 border-b border-white/[0.055] flex items-center justify-between">
          <h2 id="add-project-title" className="text-base font-semibold text-[#EAECEF]">
            Add Project
          </h2>
          <button
            type="button"
            onClick={() => setAddModalOpen(false)}
            aria-label="Close modal"
            className="text-[#9297A3] hover:text-[#EAECEF] p-1 rounded-[8px] hover:bg-[#25252C]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <section className="rounded-[12px] bg-[#202026] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-[#EAECEF]">Suggested Projects</h3>
                <button
                  type="button"
                  onClick={() => {
                    setAddModalOpen(false);
                    openGuide('discovery');
                  }}
                  className="inline-flex items-center gap-1 text-[10.5px] text-[#EA8949] hover:underline"
                >
                  <HelpCircle className="w-3 h-3" aria-hidden="true" />
                  How discovery works
                </button>
              </div>
              <button type="button" onClick={() => setShowDismissed((v) => !v)} className="text-[10px] text-[#9297A3] hover:text-[#EAECEF]">
                {showDismissed ? 'Hide dismissed' : `Show dismissed (${suggestions.filter((s) => s.dismissed).length})`}
              </button>
            </div>
            {suggestions.filter((s) => showDismissed || !s.dismissed).length === 0 ? (
              <p className="text-[11px] text-[#777C88]">No new project folders found. Watched folders and Antigravity workspaces appear here.</p>
            ) : suggestions.filter((s) => showDismissed || !s.dismissed).slice(0, 5).map((suggestion) => (
              <div key={suggestion.rootPath} className="flex items-center gap-2 rounded-[9px] bg-[#19191D] px-2.5 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-[#EAECEF] truncate">{suggestion.name}</div>
                  <div className="text-[10px] text-[#777C88] truncate" title={suggestion.rootPath}>{suggestion.rootPath}</div>
                </div>
                {suggestion.dismissed ? (
                  <button type="button" onClick={() => void handleDismissSuggestion(suggestion, false)} className="text-[10px] text-[#E07A38]">Restore</button>
                ) : <>
                  <button type="button" onClick={() => void handleDismissSuggestion(suggestion, true)} className="text-[10px] text-[#9297A3]">Dismiss</button>
                  <button type="button" onClick={() => void handleAddSuggestion(suggestion)} className="h-7 px-2 rounded-[7px] bg-[#E07A38] text-[#111113] text-[10px] font-semibold">+ Add</button>
                </>}
              </div>
            ))}
          </section>

          {/* Kind Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[12px] bg-[#111113]">
            {(
              [
                ['code', 'Local Folder', Terminal],
                ['executable', 'Binary / Game', Gamepad2],
                ['url', 'Hosted URL', Globe]
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={`h-9 rounded-[9px] text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                  mode === k
                    ? 'bg-[#25252C] text-[#EAECEF]'
                    : 'text-[#9297A3] hover:text-[#EAECEF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {mode === 'code' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="add-folder" className="block text-xs text-[#9297A3] mb-1">
                  Project Folder
                </label>
                <div className="flex gap-2">
                  <input
                    id="add-folder"
                    type="text"
                    value={rootPath}
                    onChange={(e) => setRootPath(e.target.value)}
                    placeholder="Select a project folder to auto-detect..."
                    className="flex-1 h-9 px-3 rounded-[10px] bg-[#25252C] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickFolder()}
                    className="h-9 px-3 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    Browse
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="add-cmd" className="block text-xs text-[#9297A3] mb-1">
                  Primary Run Command
                </label>
                <input
                  id="add-cmd"
                  type="text"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="pnpm dev, npm run dev, python main.py..."
                  className="w-full h-9 px-3 rounded-[10px] bg-[#25252C] font-mono text-xs text-[#EA8949] placeholder:text-[#646975]"
                />
                {detected && detected.playCommands.length > 1 && (
                  <p className="mt-1 text-[11px] text-[#3FB984]">
                    Auto-detected {detected.playCommands.length} concurrent processes (
                    {detected.playCommands.map((c) => c.label).join(' + ')}).
                  </p>
                )}
              </div>
            </div>
          )}

          {mode === 'executable' && (
            <div>
              <label htmlFor="add-exe" className="block text-xs text-[#9297A3] mb-1">
                Executable File (.exe)
              </label>
              <div className="flex gap-2">
                <input
                  id="add-exe"
                  type="text"
                  value={executablePath}
                  onChange={(e) => setExecutablePath(e.target.value)}
                  placeholder="C:\path\to\my-game.exe"
                  className="flex-1 h-9 px-3 rounded-[10px] bg-[#25252C] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
                />
                <button
                  type="button"
                  onClick={() => void handlePickExe()}
                  className="h-9 px-3 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF]"
                >
                  Browse
                </button>
              </div>
            </div>
          )}

          {mode === 'url' && (
            <div>
              <label htmlFor="add-url" className="block text-xs text-[#9297A3] mb-1">
                Hosted App URL
              </label>
              <div className="flex gap-2">
                <input
                  id="add-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://my-project.vercel.app"
                  className="flex-1 h-9 px-3 rounded-[10px] bg-[#25252C] font-mono text-xs text-[#EAECEF] placeholder:text-[#646975]"
                />
                <button
                  type="button"
                  onClick={() => void handleFetchUrlMeta()}
                  disabled={fetchingMeta || !url.trim()}
                  className="h-9 px-3 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5 disabled:opacity-50"
                >
                  {fetchingMeta && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Fetch Info
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="add-name" className="block text-xs text-[#9297A3] mb-1">
                Project Name
              </label>
              <input
                id="add-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My AI Project"
                className="w-full h-9 px-3 rounded-[10px] bg-[#25252C] text-sm text-[#EAECEF] placeholder:text-[#646975]"
              />
            </div>

            <div>
              <label htmlFor="add-status" className="block text-xs text-[#9297A3] mb-1">
                Status
              </label>
              <select
                id="add-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full h-9 px-3 rounded-[10px] bg-[#25252C] text-sm text-[#EAECEF]"
              >
                <option value="idea" className="bg-[#19191D]">
                  Idea
                </option>
                <option value="prototype" className="bg-[#19191D]">
                  Prototype
                </option>
                <option value="wip" className="bg-[#19191D]">
                  WIP
                </option>
                <option value="shipped" className="bg-[#19191D]">
                  Shipped
                </option>
                <option value="archived" className="bg-[#19191D]">
                  Archived
                </option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="add-ai" className="block text-xs text-[#9297A3] mb-1">
              Built With AI Tool (optional)
            </label>
            <input
              id="add-ai"
              type="text"
              value={aiTool}
              onChange={(e) => setAiTool(e.target.value)}
              placeholder="e.g. Antigravity, Claude Code, Cursor, Lovable"
              className="w-full h-9 px-3 rounded-[10px] bg-[#25252C] text-xs text-[#EAECEF] placeholder:text-[#646975]"
            />
          </div>

          <div>
            <label htmlFor="add-desc" className="block text-xs text-[#9297A3] mb-1">
              Short Description (optional)
            </label>
            <input
              id="add-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="One-line summary of what this project does"
              className="w-full h-9 px-3 rounded-[10px] bg-[#25252C] text-xs text-[#EAECEF] placeholder:text-[#646975]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.055]">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="h-9 px-4 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#9297A3] hover:text-[#EAECEF]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-5 rounded-[10px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs disabled:opacity-60"
            >
              {submitting ? 'Adding...' : 'Add to Library'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
