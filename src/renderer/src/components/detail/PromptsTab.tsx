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
    mode: 'cli_terminal',
    label: 'Open Terminal (agy)',
    desc: 'Launches Windows Terminal with interactive agy session'
  },
  {
    mode: 'cli_headless',
    label: 'Run Headless (agy -p)',
    desc: 'Executes non-interactively and streams output to Logs'
  },
  {
    mode: 'live',
    label: 'Live Agent Session',
    desc: 'Streams a persistent Antigravity CLI session into Launchdeck'
  }
];

function renderDispatchBadge(entry: PromptEntry) {
  if (entry.source !== 'agent' && entry.dispatchStatus === 'draft') {
    return <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#2E261A] text-[#E5A93B]">Draft</span>;
  }
  if (entry.dispatchStatus === 'sent') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#1D2833] text-[#7CC4FA]">
        Sent
      </span>
    );
  }
  if (entry.dispatchStatus === 'done') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#192C25] text-[#3FB984]">
        Done
      </span>
    );
  }
  return null;
}

function renderSourceBadge(entry: PromptEntry) {
  if (entry.source === 'agent') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#272235] text-[#C4B5FD]">
        Agent Log
      </span>
    );
  }
  if (entry.source === 'repo_file') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#25252C] text-[#9297A3]">
        <FileCode2 className="w-2.5 h-2.5" aria-hidden="true" />
        Repo Spec
      </span>
    );
  }
  return null;
}

export const PromptsTab: React.FC<{ project: Project }> = ({ project }) => {
  const { settings, agentAvailable, agentUsage, setActiveDetailTab, pushToast } = useLauncherStore();
  const [entries, setEntries] = useState<PromptEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | PromptEntryType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dispatchMenuOpen, setDispatchMenuOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [confirmBatchQuota, setConfirmBatchQuota] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const [draftType, setDraftType] = useState<PromptEntryType>('prompt');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftChatUrl, setDraftChatUrl] = useState('');
  const batchRemaining = agentUsage?.supported && agentUsage.buckets.length
    ? Math.round(Math.min(...agentUsage.buckets.map((bucket) => bucket.remainingPercent)))
    : 100;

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
  const draftEntries = useMemo(
    () => entries.filter((entry) => entry.source === 'user' && entry.dispatchStatus === 'draft'),
    [entries]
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

  const handleCopyAllDrafts = async () => {
    const drafts = draftEntries;
    if (drafts.length === 0) return;
    await navigator.clipboard.writeText(drafts.map((entry) => `# ${entry.title}\n\n${entry.content}`).join('\n\n---\n\n'));
    pushToast(`Copied ${drafts.length} draft${drafts.length === 1 ? '' : 's'}.`, 'success');
  };

  const handleRunDrafts = async (quotaConfirmed = false) => {
    const remaining = agentUsage?.supported && agentUsage.buckets.length
      ? Math.min(...agentUsage.buckets.map((bucket) => bucket.remainingPercent))
      : 100;
    if (!quotaConfirmed && agentUsage?.supported && agentUsage.buckets.length && remaining < settings.liveAgent.quotaWarnThreshold) {
      setConfirmBatchQuota(true);
      return;
    }
    setDispatching(true);
    try {
      const result = await window.launchdeck.runPromptDraftsBatch({
        projectId: project.id,
        model: settings.liveAgent.defaultModel || undefined,
        effort: settings.liveAgent.defaultEffort,
        preferSingleAgentHint: settings.liveAgent.preferSingleAgentHint
      });
      await loadEntries();
      setConfirmBatchQuota(false);
      pushToast(`Completed ${result.sentCount} draft${result.sentCount === 1 ? '' : 's'} in one live turn.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setDispatching(false);
    }
  };

  const toggleDone = async (entry: PromptEntry) => {
    const updated = await window.launchdeck.updatePrompt(entry.id, { dispatchStatus: entry.dispatchStatus === 'done' ? 'draft' : 'done' });
    setEntries((prev) => prev.map((item) => item.id === updated.id ? updated : item));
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
    <div className="space-y-3.5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`h-7 px-2.5 rounded-[8px] text-xs transition-colors ${
              typeFilter === 'all'
                ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
            }`}
          >
            All ({entries.length})
          </button>
          {ENTRY_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`h-7 px-2.5 rounded-[8px] text-xs transition-colors ${
                typeFilter === t
                  ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                  : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
              }`}
            >
              {PROMPT_TYPE_META[t].label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {confirmBatchQuota && <span className="text-[10px] text-[#E5A93B]">Only {batchRemaining}% quota remaining — Send anyway?</span>}
          {agentAvailable && draftEntries.length > 0 && <button type="button" disabled={dispatching} onClick={() => void handleRunDrafts(confirmBatchQuota)} className="h-8 px-2.5 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-xs text-[#111113] font-semibold disabled:opacity-50">{dispatching ? 'Running…' : confirmBatchQuota ? 'Send anyway' : `Run Drafts (${draftEntries.length})`}</button>}
          {draftEntries.length > 0 && <button type="button" onClick={() => void handleCopyAllDrafts()} className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" aria-hidden="true" />Copy All Drafts</button>}
          <button type="button" onClick={startNew} className="h-8 px-3 rounded-[10px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 transition-colors"><Plus className="w-3.5 h-3.5" aria-hidden="true" />New Entry</button>
        </div>
      </div>

      {/* Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-[420px]">
        {/* Left List */}
        <div className="lg:col-span-4 rounded-[12px] bg-[#202026] overflow-hidden flex flex-col p-1.5">
          {loading ? (
            <div className="p-2 space-y-2">
              <div className="h-14 rounded-[10px] bg-[#25252C] animate-pulse" />
              <div className="h-14 rounded-[10px] bg-[#25252C] animate-pulse" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <FileText className="w-6 h-6 text-[#646975] mb-2" aria-hidden="true" />
              <p className="text-xs text-[#EAECEF] font-medium">No saved prompts or notes yet</p>
              <p className="mt-1 text-[11px] text-[#646975]">
                Store reusable system prompts, specs, ideas, or agent session logs.
              </p>
            </div>
          ) : (
            <ul className="space-y-1 overflow-y-auto max-h-[500px]">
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
                      className={`w-full p-2.5 rounded-[10px] text-left transition-colors ${
                        active ? 'bg-[#2E2E37]' : 'hover:bg-[#25252C]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          {renderDispatchBadge(entry)}
                          {renderSourceBadge(entry)}
                        </div>
                        <span className="text-[10px] font-mono text-[#646975]">
                          {formatRelativeDate(entry.updatedAt)}
                        </span>
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-[#EAECEF] truncate">
                        {entry.title}
                      </div>
                      {entry.content && (
                        <div className="mt-0.5 text-[11px] text-[#9297A3] line-clamp-2">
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
        <div className="lg:col-span-8 rounded-[12px] bg-[#202026] p-5 flex flex-col">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-3.5 flex-1 flex flex-col">
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as PromptEntryType)}
                  aria-label="Entry type"
                  className="h-9 px-2.5 rounded-[10px] bg-[#111113] text-xs text-[#EAECEF]"
                >
                  {ENTRY_TYPES.map((t) => (
                    <option key={t} value={t} className="bg-[#19191D]">
                      {PROMPT_TYPE_META[t].label}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Entry title..."
                  required
                  className="flex-1 min-w-[200px] h-9 px-3 rounded-[10px] bg-[#111113] text-sm text-[#EAECEF] placeholder:text-[#646975]"
                />
              </div>

              <div>
                <label htmlFor="prompt-chat-url" className="block text-[11px] text-[#9297A3] mb-1">
                  AI Chat / Thread URL (optional)
                </label>
                <input
                  id="prompt-chat-url"
                  type="url"
                  value={draftChatUrl}
                  onChange={(e) => setDraftChatUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-8 px-3 rounded-[10px] bg-[#111113] text-xs font-mono text-[#EAECEF] placeholder:text-[#646975]"
                />
              </div>

              <div className="flex-1 flex flex-col">
                <label htmlFor="prompt-md-body" className="block text-[11px] text-[#9297A3] mb-1">
                  Content (Markdown supported)
                </label>
                <textarea
                  id="prompt-md-body"
                  rows={11}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="Paste your prompt, technical spec, or session notes..."
                  className="flex-1 w-full rounded-[10px] bg-[#111113] p-3 font-mono text-xs text-[#EAECEF] placeholder:text-[#646975] resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="h-8 px-3 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#9297A3] hover:text-[#EAECEF]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded-[8px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs"
                >
                  Save Entry
                </button>
              </div>
            </form>
          ) : selectedEntry ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.055]">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        PROMPT_TYPE_META[selectedEntry.type].badgeClass
                      }`}
                    >
                      {PROMPT_TYPE_META[selectedEntry.type].label}
                    </span>
                    {renderDispatchBadge(selectedEntry)}
                    {renderSourceBadge(selectedEntry)}
                    <span className="text-[11px] font-mono text-[#646975]">
                      Updated {formatRelativeDate(selectedEntry.updatedAt)}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-[#EAECEF]">
                    {selectedEntry.title}
                  </h3>
                  {selectedEntry.sourceFilePath && (
                    <div className="mt-0.5 text-[11px] font-mono text-[#646975] break-all">
                      {selectedEntry.sourceFilePath}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedEntry.source !== 'agent' && <div className="relative inline-flex" ref={menuRef}>
                    <button
                      type="button"
                      disabled={dispatching || (settings.defaultDispatchMode === 'live' && !agentAvailable)}
                      title={settings.defaultDispatchMode === 'live' && !agentAvailable ? 'Live agent CLI unavailable. Choose Terminal or Headless from the mode menu.' : undefined}
                      onClick={() => void handleDispatch(selectedEntry, settings.defaultDispatchMode)}
                      className="h-8 px-3 rounded-l-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 disabled:opacity-60"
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
                      className="h-8 px-2 rounded-r-[9px] bg-[#CF6D2E] hover:bg-[#E07A38] text-[#111113] border-l border-black/20 flex items-center justify-center"
                    >
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    {dispatchMenuOpen && (
                      <div className="ld-enter-popover absolute right-0 top-full mt-1.5 w-72 rounded-[12px] bg-[#25252C] border border-white/[0.06] shadow-2xl py-1 z-30">
                        {DISPATCH_OPTIONS.filter((opt) => opt.mode !== 'live' || agentAvailable).map((opt) => (
                          <button
                            key={opt.mode}
                            type="button"
                            onClick={() => void handleDispatch(selectedEntry, opt.mode)}
                            className="w-full px-3 py-2 text-left hover:bg-[#2E2E37] transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-[#EAECEF]">{opt.label}</span>
                              {settings.defaultDispatchMode === opt.mode && (
                                <span className="text-[10px] font-mono text-[#E07A38]">default</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#9297A3] mt-0.5">{opt.desc}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>}

                  <button
                    type="button"
                    onClick={() => void handleCopy(selectedEntry)}
                    className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"
                  >
                    {copiedId === selectedEntry.id ? (
                      <Check className="w-3.5 h-3.5 text-[#3FB984]" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Copy
                  </button>

                  {selectedEntry.source !== 'agent' && <button type="button" onClick={() => void toggleDone(selectedEntry)} className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF]">{selectedEntry.dispatchStatus === 'done' ? 'Reopen Draft' : 'Mark Done'}</button>}

                  <button
                    type="button"
                    onClick={() => startEdit(selectedEntry)}
                    className="h-8 px-2.5 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(selectedEntry.id)}
                    aria-label="Delete entry"
                    className="h-8 w-8 rounded-[9px] bg-[#25252C] hover:bg-[#E05252]/20 text-[#9297A3] hover:text-[#E05252] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {selectedEntry.chatUrl && (
                <button
                  type="button"
                  onClick={() => void window.launchdeck.openUrl(selectedEntry.chatUrl!)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#111113] hover:bg-[#25252C] text-xs font-mono text-[#EA8949]"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  {selectedEntry.chatUrl}
                </button>
              )}

              <div className="ld-markdown text-sm">
                {selectedEntry.content ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{selectedEntry.content}</ReactMarkdown>
                ) : (
                  <p className="text-xs text-[#646975]">No Markdown notes written for this entry.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
              <p className="text-sm text-[#9297A3]">Select an entry or create a new one.</p>
              <button
                type="button"
                onClick={startNew}
                className="mt-3 h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] inline-flex items-center gap-1.5"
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
