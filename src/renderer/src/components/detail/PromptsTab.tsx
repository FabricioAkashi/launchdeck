import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileCode2,
  FileText,
  Pencil,
  Plus,
  Send,
  Trash2
} from 'lucide-react';
import type { AgentDispatchMode, Project, PromptEntry, PromptEntryType } from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { formatRelativeDate, PROMPT_TYPE_META } from '../../utils/format';

const ENTRY_TYPES: PromptEntryType[] = ['prompt', 'spec', 'chat_link', 'idea'];

const DISPATCH_OPTIONS: Array<{ mode: AgentDispatchMode; label: string; desc: string }> = [
  {
    mode: 'clipboard_focus',
    label: 'Copy & Focus Antigravity',
    desc: 'Copies Markdown prompt and opens project in Antigravity'
  },
  {
    mode: 'mcp_queue',
    label: 'Queue for MCP Pickup',
    desc: 'Marks prompt queued for launchdeck_get_pending_prompts'
  },
  {
    mode: 'cli_terminal',
    label: 'Open Terminal (agy)',
    desc: 'Launches Windows Terminal with interactive agy session'
  },
  {
    mode: 'cli_headless',
    label: 'Run Headless (agy -p)',
    desc: 'Executes non-interactively and streams output to Logs'
  }
];

function renderDispatchBadge(entry: PromptEntry) {
  if (entry.dispatchStatus === 'queued') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border bg-amber-950/70 text-amber-300 border-amber-700/70">
        Queued
      </span>
    );
  }
  if (entry.dispatchStatus === 'sent') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border bg-sky-950/70 text-sky-300 border-sky-700/70">
        Sent
      </span>
    );
  }
  if (entry.dispatchStatus === 'done') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border bg-emerald-950/70 text-emerald-300 border-emerald-700/70">
        Done
      </span>
    );
  }
  return null;
}

function renderSourceBadge(entry: PromptEntry) {
  if (entry.source === 'agent') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono border bg-violet-950/70 text-violet-300 border-violet-700/60">
        Agent Log
      </span>
    );
  }
  if (entry.source === 'repo_file') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border bg-[#161C26] text-slate-300 border-[#334155]">
        <FileCode2 className="w-2.5 h-2.5" aria-hidden="true" />
        Repo Spec
      </span>
    );
  }
  return null;
}

export const PromptsTab: React.FC<{ project: Project }> = ({ project }) => {
  const { settings, setActiveDetailTab, pushToast } = useLauncherStore();
  const [entries, setEntries] = useState<PromptEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | PromptEntryType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dispatchMenuOpen, setDispatchMenuOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Draft form state
  const [draftType, setDraftType] = useState<PromptEntryType>('prompt');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftChatUrl, setDraftChatUrl] = useState('');

  const loadEntries = async () => {
    setLoading(true);
    try {
      const list = await window.launchdeck.listPrompts(project.id);
      setEntries(list);
      if (list.length > 0 && !list.some((e) => e.id === selectedId)) {
        setSelectedId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedId(null);
    setEditing(false);
    void loadEntries();
  }, [project.id]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDispatchMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const filtered = useMemo(
    () => (typeFilter === 'all' ? entries : entries.filter((e) => e.type === typeFilter)),
    [entries, typeFilter]
  );

  const selectedEntry = useMemo(
    () => entries.find((e) => e.id === selectedId) ?? null,
    [entries, selectedId]
  );

  const startNew = () => {
    setSelectedId(null);
    setDraftType('prompt');
    setDraftTitle('');
    setDraftContent('');
    setDraftChatUrl('');
    setEditing(true);
  };

  const startEdit = (entry: PromptEntry) => {
    setSelectedId(entry.id);
    setDraftType(entry.type);
    setDraftTitle(entry.title);
    setDraftContent(entry.content);
    setDraftChatUrl(entry.chatUrl ?? '');
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) {
      pushToast('Please enter a title for this entry.', 'error');
      return;
    }
    if (selectedId && selectedEntry) {
      const updated = await window.launchdeck.updatePrompt(selectedId, {
        type: draftType,
        title: draftTitle.trim(),
        content: draftContent,
        chatUrl: draftChatUrl.trim() || null
      });
      setEntries((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setEditing(false);
      pushToast('Saved vault entry.', 'success');
    } else {
      const created = await window.launchdeck.createPrompt({
        projectId: project.id,
        type: draftType,
        title: draftTitle.trim(),
        content: draftContent,
        chatUrl: draftChatUrl.trim() || null
      });
      setEntries((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setEditing(false);
      pushToast('Added to Prompts & Notes vault.', 'success');
    }
  };

  const handleDelete = async (id: string) => {
    await window.launchdeck.deletePrompt(id);
    const remaining = entries.filter((item) => item.id !== id);
    setEntries(remaining);
    setSelectedId(remaining[0]?.id ?? null);
    setEditing(false);
    pushToast('Deleted entry.', 'info');
  };

  const handleCopy = async (entry: PromptEntry) => {
    const text = entry.content || entry.chatUrl || entry.title;
    await navigator.clipboard.writeText(text);
    setCopiedId(entry.id);
    pushToast('Copied to clipboard.', 'success');
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleDispatch = async (entry: PromptEntry, mode: AgentDispatchMode) => {
    setDispatchMenuOpen(false);
    setDispatching(true);
    try {
      const result = await window.launchdeck.dispatchPrompt(project.id, entry.id, mode, 'antigravity');
      setEntries((prev) => prev.map((item) => (item.id === result.prompt.id ? result.prompt : item)));
      pushToast(result.message, 'success');
      if (mode === 'cli_headless') {
        setActiveDetailTab('logs');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setDispatching(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`h-7 px-2.5 rounded text-xs border ${
              typeFilter === 'all'
                ? 'bg-[#1C2431] text-slate-100 border-[#334155] font-medium'
                : 'bg-[#10141B] text-slate-400 border-[#242E3F] hover:text-slate-200'
            }`}
          >
            All ({entries.length})
          </button>
          {ENTRY_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`h-7 px-2.5 rounded text-xs border ${
                typeFilter === t
                  ? 'bg-[#1C2431] text-slate-100 border-[#334155] font-medium'
                  : 'bg-[#10141B] text-slate-400 border-[#242E3F] hover:text-slate-200'
              }`}
            >
              {PROMPT_TYPE_META[t].label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={startNew}
          className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          New Entry
        </button>
      </div>

      {/* Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[420px]">
        {/* Left List */}
        <div className="lg:col-span-4 rounded-lg bg-[#10141B] border border-[#242E3F] overflow-hidden flex flex-col">
          {loading ? (
            <div className="p-4 space-y-2">
              <div className="h-14 rounded bg-[#161C26] animate-pulse" />
              <div className="h-14 rounded bg-[#161C26] animate-pulse" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <FileText className="w-6 h-6 text-slate-600 mb-2" aria-hidden="true" />
              <p className="text-xs text-slate-300 font-medium">No saved prompts or notes yet</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Store reusable system prompts, specs, feature ideas, or agent session logs.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#242E3F] overflow-y-auto max-h-[500px]">
              {filtered.map((entry) => {
                const active = selectedId === entry.id && !editing;
                const meta = PROMPT_TYPE_META[entry.type];
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(entry.id);
                        setEditing(false);
                      }}
                      className={`w-full p-3 text-left transition-colors ${
                        active ? 'bg-[#1C2431]' : 'hover:bg-[#161C26]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          {renderDispatchBadge(entry)}
                          {renderSourceBadge(entry)}
                        </div>
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatRelativeDate(entry.updatedAt)}
                        </span>
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-slate-100 truncate">
                        {entry.title}
                      </div>
                      {entry.content && (
                        <div className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">
                          {entry.content}
                        </div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right Viewer / Editor */}
        <div className="lg:col-span-8 rounded-lg bg-[#10141B] border border-[#242E3F] p-5 flex flex-col">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-4 flex-1 flex flex-col">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as PromptEntryType)}
                  aria-label="Entry type"
                  className="h-9 px-2.5 rounded bg-[#0B0E13] border border-[#242E3F] text-xs text-slate-100 outline-none focus:border-emerald-500"
                >
                  {ENTRY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {PROMPT_TYPE_META[t].label}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Entry title (e.g. Initial architecture prompt, v2 refactor spec)"
                  required
                  className="flex-1 min-w-[200px] h-9 px-3 rounded bg-[#0B0E13] border border-[#242E3F] text-sm text-slate-100 placeholder:text-slate-600 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label htmlFor="prompt-chat-url" className="block text-[11px] text-slate-400 mb-1">
                  AI Chat / Thread URL (optional)
                </label>
                <input
                  id="prompt-chat-url"
                  type="url"
                  value={draftChatUrl}
                  onChange={(e) => setDraftChatUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-8 px-3 rounded bg-[#0B0E13] border border-[#242E3F] text-xs font-mono text-slate-200 placeholder:text-slate-600 outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex-1 flex flex-col">
                <label htmlFor="prompt-md-body" className="block text-[11px] text-slate-400 mb-1">
                  Content (Markdown supported)
                </label>
                <textarea
                  id="prompt-md-body"
                  rows={11}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="Paste your prompt, technical spec, or session notes in Markdown..."
                  className="flex-1 w-full rounded bg-[#0B0E13] border border-[#242E3F] p-3 font-mono text-xs text-slate-200 placeholder:text-slate-600 outline-none focus:border-emerald-500 resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="h-8 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs"
                >
                  Save Entry
                </button>
              </div>
            </form>
          ) : selectedEntry ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#242E3F]">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                        PROMPT_TYPE_META[selectedEntry.type].badgeClass
                      }`}
                    >
                      {PROMPT_TYPE_META[selectedEntry.type].label}
                    </span>
                    {renderDispatchBadge(selectedEntry)}
                    {renderSourceBadge(selectedEntry)}
                    <span className="text-[11px] font-mono text-slate-500">
                      Updated {formatRelativeDate(selectedEntry.updatedAt)}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-slate-100">
                    {selectedEntry.title}
                  </h3>
                  {selectedEntry.sourceFilePath && (
                    <div className="mt-0.5 text-[11px] font-mono text-slate-500 break-all">
                      {selectedEntry.sourceFilePath}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Send to Agent split button */}
                  <div className="relative inline-flex" ref={menuRef}>
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={() => void handleDispatch(selectedEntry, settings.defaultDispatchMode)}
                      className="h-8 px-3 rounded-l bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-xs flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      Send to Agent
                    </button>
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={() => setDispatchMenuOpen((v) => !v)}
                      aria-label="Choose agent dispatch mode"
                      aria-expanded={dispatchMenuOpen}
                      className="h-8 px-2 rounded-r bg-emerald-600 hover:bg-emerald-500 text-[#04130D] border-l border-emerald-950/30 flex items-center justify-center"
                    >
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    {dispatchMenuOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-72 rounded-md bg-[#161C26] border border-[#334155] shadow-xl py-1 z-30">
                        {DISPATCH_OPTIONS.map((opt) => (
                          <button
                            key={opt.mode}
                            type="button"
                            onClick={() => void handleDispatch(selectedEntry, opt.mode)}
                            className="w-full px-3 py-2 text-left hover:bg-[#1C2431] transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-slate-100">{opt.label}</span>
                              {settings.defaultDispatchMode === opt.mode && (
                                <span className="text-[10px] font-mono text-emerald-400">default</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopy(selectedEntry)}
                    className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5"
                  >
                    {copiedId === selectedEntry.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Copy
                  </button>

                  <button
                    type="button"
                    onClick={() => startEdit(selectedEntry)}
                    className="h-8 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(selectedEntry.id)}
                    aria-label="Delete entry"
                    className="h-8 w-8 rounded bg-[#161C26] hover:bg-red-950/60 border border-[#242E3F] hover:border-red-500/40 text-slate-400 hover:text-red-400 flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {selectedEntry.chatUrl && (
                <button
                  type="button"
                  onClick={() => void window.launchdeck.openUrl(selectedEntry.chatUrl!)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0B0E13] border border-[#242E3F] hover:border-sky-500/50 text-xs font-mono text-sky-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  {selectedEntry.chatUrl}
                </button>
              )}

              <div className="ld-markdown text-sm">
                {selectedEntry.content ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{selectedEntry.content}</ReactMarkdown>
                ) : (
                  <p className="text-xs text-slate-500">No Markdown notes written for this entry.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
              <p className="text-sm text-slate-300">Select an entry or create a new one.</p>
              <button
                type="button"
                onClick={startNew}
                className="mt-3 h-8 px-3 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Create First Entry
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
