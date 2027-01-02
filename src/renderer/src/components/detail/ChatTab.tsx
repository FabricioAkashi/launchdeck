import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowDown,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  HelpCircle,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X
} from 'lucide-react';
import type {
  AgentConversation,
  AgentEffortLevel,
  AgentMessage,
  AgentToolEvent,
  Project
} from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { formatRelativeDate } from '../../utils/format';

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatTokenCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

const CodeBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-2.5 rounded-[10px] bg-[#111113] border border-white/[0.06] overflow-hidden">
      <div className="h-7 px-3 bg-[#151519] border-b border-white/[0.055] flex items-center justify-between gap-2">
        <span className="font-mono text-[10.5px] text-[#9297A3] lowercase">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="h-5 px-1.5 rounded-[5px] hover:bg-[#25252C] text-[10.5px] text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1 transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
              <span className="text-[#3FB984]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="!m-0 !border-0 !rounded-none !bg-transparent p-3 overflow-x-auto text-[12px] leading-5 font-mono text-[#EAECEF]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const ToolStepsBlock: React.FC<{ events: AgentToolEvent[]; isStreaming: boolean }> = ({
  events,
  isStreaming
}) => {
  const [expanded, setExpanded] = useState(false);
  if (events.length === 0) return null;

  const latest = events[events.length - 1];
  const runningStep = isStreaming && latest?.status === 'running' ? latest : null;

  return (
    <div className="mb-2.5 rounded-[9px] bg-[#151519] border border-white/[0.055] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {runningStep ? (
            <Loader2 className="w-3 h-3 text-[#E07A38] animate-spin shrink-0" aria-hidden="true" />
          ) : (
            <Wrench className="w-3 h-3 text-[#9297A3] shrink-0" aria-hidden="true" />
          )}
          <span className="text-[11px] font-medium text-[#C8CCD6] truncate">
            {runningStep
              ? `${runningStep.label}${runningStep.detail ? ` · ${runningStep.detail}` : ''}`
              : `${events.length} tool ${events.length === 1 ? 'step' : 'steps'}`}
          </span>
        </div>
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#646975] shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[#646975] shrink-0" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <ul className="border-t border-white/[0.05] px-2.5 py-1.5 space-y-1 max-h-44 overflow-y-auto">
          {events.map((ev) => (
            <li key={ev.id} className="flex items-start gap-2 text-[11px] leading-4">
              <span
                className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                  ev.status === 'error'
                    ? 'bg-[#E05252]'
                    : ev.status === 'running'
                      ? 'bg-[#E07A38] animate-pulse'
                      : ev.status === 'skipped'
                        ? 'bg-[#646975]'
                        : 'bg-[#3FB984]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <span className="text-[#EAECEF] font-medium">{ev.label}</span>
                {ev.detail && (
                  <span className="ml-1.5 font-mono text-[10.5px] text-[#9297A3] break-all">
                    {ev.detail}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const MessageBubble: React.FC<{ message: AgentMessage }> = ({ message }) => {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const isStreaming = message.status === 'streaming';

  const handleCopy = async () => {
    if (!message.content) return;
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (isUser) {
    return (
      <div className="flex justify-end group">
        <div className="max-w-[82%] min-w-[72px] rounded-[14px] rounded-br-[4px] bg-[#29221D] border border-[#E07A38]/22 px-3.5 py-2.5">
          <div className="text-[13px] leading-relaxed text-[#EAECEF] whitespace-pre-wrap break-words">
            {message.content}
          </div>
          <div className="mt-1.5 flex items-center justify-end gap-2 text-[10px] font-mono text-[#9297A3]">
            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy message"
              aria-label="Copy message"
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[#EAECEF] transition-opacity"
            >
              {copied ? (
                <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
            <span>{formatShortTime(message.createdAt)}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start group">
      <div className="max-w-[min(740px,94%)] min-w-[140px] rounded-[14px] rounded-bl-[4px] bg-[#202026] border border-white/[0.06] px-4 py-3">
        <ToolStepsBlock events={message.toolEvents} isStreaming={isStreaming} />

        {message.content ? (
          <div className="ld-markdown text-[13px]">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                pre({ children }) {
                  return <>{children}</>;
                },
                code({ className, children, ...props }) {
                  const match = /language-([\w-]+)/.exec(className || '');
                  const raw = String(children).replace(/\n$/, '');
                  const isBlock = Boolean(match) || raw.includes('\n');
                  if (isBlock) {
                    return <CodeBlock language={match?.[1]} code={raw} />;
                  }
                  return (
                    <code className={className} {...props}>
                      {children}
                    </code>
                  );
                },
                a({ href, children, ...props }) {
                  return (
                    <a
                      {...props}
                      href={href}
                      onClick={(e) => {
                        if (href && /^https?:\/\//i.test(href)) {
                          e.preventDefault();
                          void window.launchdeck.openUrl(href);
                        }
                      }}
                    >
                      {children}
                    </a>
                  );
                }
              }}
            >
              {message.content}
            </ReactMarkdown>
            {isStreaming && (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-[#E07A38] animate-pulse rounded-[1px]"
              />
            )}
          </div>
        ) : isStreaming ? (
          <div className="flex items-center gap-2 py-0.5 text-xs text-[#9297A3]">
            <Loader2 className="w-3.5 h-3.5 text-[#E07A38] animate-spin" aria-hidden="true" />
            <span>Thinking...</span>
          </div>
        ) : (
          <p className="text-xs italic text-[#646975]">
            {message.status === 'aborted'
              ? 'Response stopped before output arrived.'
              : message.status === 'error'
                ? 'Agent returned an error.'
                : 'Empty response.'}
          </p>
        )}

        <div className="mt-2 pt-1.5 border-t border-white/[0.04] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#646975]">
          <div className="flex items-center gap-2">
            <span>{formatShortTime(message.createdAt)}</span>
            {message.status === 'aborted' && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#2E261A] text-[#E5A93B] font-sans text-[10px]">
                Stopped
              </span>
            )}
            {message.status === 'error' && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#2A191B] text-[#F9B4B4] font-sans text-[10px]">
                Error
              </span>
            )}
            {message.usage && (
              <span>
                {formatTokenCompact(message.usage.inputTokens)} in ·{' '}
                {formatTokenCompact(message.usage.outputTokens)} out
              </span>
            )}
          </div>

          {message.content && !isStreaming && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy response"
              aria-label="Copy response"
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[#EAECEF] inline-flex items-center gap-1 transition-opacity"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
                  <span className="text-[#3FB984]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const STARTER_PROMPTS = [
  'Give me a concise tour of this project’s architecture and key entry points.',
  'Review recent changes for bugs, edge cases, or missing error handling.',
  'Suggest the 3 highest-impact improvements we can build next.'
];

export const ChatTab: React.FC<{ project: Project }> = ({ project }) => {
  const {
    settings,
    agentAvailable,
    agentModels,
    agentUsage,
    liveAgentStates,
    conversationsByProject,
    selectedConversationByProject,
    messagesByConversation,
    loadProjectConversations,
    selectConversation,
    loadConversationMessages,
    upsertConversation,
    removeConversation,
    pendingPromptDraft,
    setPendingPromptDraft,
    setSettingsModalOpen,
    openGuide,
    pushToast
  } = useLauncherStore();

  const [draft, setDraft] = useState('');
  const [selectedModel, setSelectedModel] = useState(settings.liveAgent.defaultModel);
  const [selectedEffort, setSelectedEffort] = useState<AgentEffortLevel>(
    settings.liveAgent.defaultEffort
  );
  const [preferSingleAgentHint, setPreferSingleAgentHint] = useState(
    settings.liveAgent.preferSingleAgentHint
  );
  const [sending, setSending] = useState(false);
  const [quotaNeedsConfirm, setQuotaNeedsConfirm] = useState(false);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedSessionId, setCopiedSessionId] = useState(false);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  const feedRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const isNearBottomRef = useRef(true);

  const conversations: AgentConversation[] = conversationsByProject[project.id] ?? [];
  const selectedConversationId = selectedConversationByProject[project.id] ?? null;
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId]
  );
  const messages: AgentMessage[] = selectedConversationId
    ? messagesByConversation[selectedConversationId] ?? []
    : [];

  const liveState = liveAgentStates[project.id];
  const isWorkerOnThisThread = Boolean(
    liveState?.sessionActive && activeConversation && liveState.threadId === activeConversation.id
  );
  const isThisThreadStreaming = Boolean(
    isWorkerOnThisThread && (liveState?.status === 'starting' || liveState?.status === 'streaming')
  );
  const isAnyThreadStreaming = Boolean(
    liveState?.sessionActive && (liveState.status === 'starting' || liveState.status === 'streaming')
  );

  const lowestQuota =
    agentUsage?.supported && agentUsage.buckets.length
      ? Math.min(...agentUsage.buckets.map((b) => b.remainingPercent))
      : 100;

  // Load project conversations on mount / project switch
  useEffect(() => {
    void loadProjectConversations(project.id);
  }, [project.id, loadProjectConversations]);

  // Ensure messages are loaded when selectedConversationId changes
  useEffect(() => {
    if (selectedConversationId && !messagesByConversation[selectedConversationId]) {
      void loadConversationMessages(selectedConversationId);
    }
  }, [selectedConversationId, messagesByConversation, loadConversationMessages]);

  // Sync default composer preferences from settings
  useEffect(() => {
    setSelectedModel(settings.liveAgent.defaultModel);
    setSelectedEffort(settings.liveAgent.defaultEffort);
    setPreferSingleAgentHint(settings.liveAgent.preferSingleAgentHint);
  }, [
    settings.liveAgent.defaultModel,
    settings.liveAgent.defaultEffort,
    settings.liveAgent.preferSingleAgentHint
  ]);

  // Consume external prompt drafts (e.g. "Send Error to Agent" from LogsTab)
  useEffect(() => {
    if (pendingPromptDraft && pendingPromptDraft.projectId === project.id) {
      setDraft(pendingPromptDraft.text);
      setPendingPromptDraft(null);
      requestAnimationFrame(() => {
        composerRef.current?.focus();
      });
    }
  }, [pendingPromptDraft, project.id, setPendingPromptDraft]);

  // Auto-size textarea
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  // Smart auto-scroll to bottom on new messages or streaming growth
  const lastMsg = messages[messages.length - 1];
  const scrollSignal = `${selectedConversationId}:${messages.length}:${lastMsg?.content.length ?? 0}:${lastMsg?.toolEvents.length ?? 0}`;
  useEffect(() => {
    const el = feedRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJumpToBottom(false);
    } else if (isThisThreadStreaming) {
      setShowJumpToBottom(true);
    }
  }, [scrollSignal, isThisThreadStreaming]);

  // Reset scroll tracking on thread change
  useEffect(() => {
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
    const el = feedRef.current;
    if (el) {
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
      });
    }
  }, [selectedConversationId]);

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 96;
    isNearBottomRef.current = near;
    if (near) setShowJumpToBottom(false);
  };

  const scrollToBottom = () => {
    const el = feedRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setShowJumpToBottom(false);
  };

  const handleNewChat = async () => {
    try {
      const created = await window.launchdeck.createAgentConversation({
        projectId: project.id,
        title: 'New Chat',
        model: selectedModel || settings.liveAgent.defaultModel
      });
      upsertConversation(created);
      await selectConversation(project.id, created.id);
      requestAnimationFrame(() => composerRef.current?.focus());
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const beginRename = (conv: AgentConversation) => {
    setEditingThreadId(conv.id);
    setEditingTitle(conv.title);
    setConfirmDeleteId(null);
  };

  const commitRename = async () => {
    if (!editingThreadId) return;
    const trimmed = editingTitle.trim();
    const targetId = editingThreadId;
    setEditingThreadId(null);
    if (!trimmed) return;
    try {
      const updated = await window.launchdeck.updateAgentConversation(targetId, { title: trimmed });
      upsertConversation(updated);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      await window.launchdeck.deleteAgentConversation(convId);
      removeConversation(project.id, convId);
      setConfirmDeleteId(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleSend = async (promptOverride?: string, quotaConfirmed = false) => {
    const text = (promptOverride ?? draft).trim();
    if (!text || sending || isAnyThreadStreaming) return;
    if (!agentAvailable) {
      pushToast('Antigravity CLI (agy) is not configured. Check Agent Settings.', 'error');
      return;
    }
    if (
      !quotaConfirmed &&
      agentUsage?.supported &&
      agentUsage.buckets.length > 0 &&
      lowestQuota < settings.liveAgent.quotaWarnThreshold
    ) {
      setQuotaNeedsConfirm(true);
      return;
    }

    setSending(true);
    setQuotaNeedsConfirm(false);
    isNearBottomRef.current = true;
    const previousDraft = draft;
    if (!promptOverride) setDraft('');

    try {
      let targetConversationId = selectedConversationId;
      if (!targetConversationId) {
        const created = await window.launchdeck.createAgentConversation({
          projectId: project.id,
          title: 'New Chat',
          model: selectedModel || settings.liveAgent.defaultModel
        });
        upsertConversation(created);
        await selectConversation(project.id, created.id);
        targetConversationId = created.id;
      }

      await window.launchdeck.sendLiveAgentPrompt({
        projectId: project.id,
        conversationId: targetConversationId,
        prompt: text,
        model: selectedModel || undefined,
        effort: selectedEffort,
        preferSingleAgentHint
      });
    } catch (err) {
      if (!promptOverride) setDraft(previousDraft);
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleStop = async () => {
    try {
      await window.launchdeck.stopLiveAgent(project.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleEndSession = async () => {
    try {
      await window.launchdeck.endLiveAgentSession(project.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCopySessionId = async () => {
    const id = activeConversation?.agyConversationId ?? liveState?.conversationId;
    if (!id) return;
    await navigator.clipboard.writeText(id);
    setCopiedSessionId(true);
    setTimeout(() => setCopiedSessionId(false), 1500);
  };

  const activeModelLabel = useMemo(() => {
    const modelId = (isWorkerOnThisThread ? liveState?.model : activeConversation?.model) || '';
    if (!modelId) return 'Default model';
    return agentModels.find((m) => m.id === modelId)?.label ?? modelId;
  }, [isWorkerOnThisThread, liveState?.model, activeConversation?.model, agentModels]);

  return (
    <div className="h-full flex min-h-0 overflow-hidden">
      {/* Left Column: Thread List */}
      <aside
        aria-label="Conversations"
        className="w-[228px] shrink-0 border-r border-white/[0.055] bg-[#151519]/75 flex flex-col min-h-0"
      >
        <div className="p-2.5 border-b border-white/[0.05] shrink-0">
          <button
            type="button"
            disabled={isAnyThreadStreaming}
            onClick={() => void handleNewChat()}
            className="ld-press w-full h-8 px-3 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-45"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-1 min-h-0">
          {conversations.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <Bot className="w-5 h-5 text-[#646975] mx-auto mb-2" aria-hidden="true" />
              <p className="text-xs font-medium text-[#9297A3]">No threads yet</p>
              <p className="mt-1 text-[11px] text-[#646975]">
                Send a message to start a persistent chat for {project.name}.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const selected = conv.id === selectedConversationId;
              const isWarmHere = liveState?.sessionActive && liveState.threadId === conv.id;
              const isStreamingHere =
                isWarmHere &&
                (liveState?.status === 'starting' || liveState?.status === 'streaming');
              const isEditingThis = editingThreadId === conv.id;
              const isDeletingThis = confirmDeleteId === conv.id;

              return (
                <div
                  key={conv.id}
                  className={`group relative rounded-[9px] transition-colors ${
                    selected
                      ? 'bg-[#25252C] text-[#EAECEF]'
                      : 'text-[#9297A3] hover:bg-[#202026] hover:text-[#EAECEF]'
                  }`}
                >
                  {isEditingThis ? (
                    <div className="p-2 flex items-center gap-1">
                      <input
                        type="text"
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={() => void commitRename()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void commitRename();
                          } else if (e.key === 'Escape') {
                            setEditingThreadId(null);
                          }
                        }}
                        aria-label="Conversation title"
                        className="w-full h-7 px-2 rounded-[6px] bg-[#111113] text-xs text-[#EAECEF]"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        void selectConversation(project.id, conv.id);
                      }}
                      onDoubleClick={() => beginRename(conv)}
                      className="w-full px-2.5 py-2 text-left block"
                    >
                      <div className="flex items-center justify-between gap-1.5 pr-10">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isStreamingHere
                                ? 'bg-[#3FB984] animate-pulse'
                                : isWarmHere
                                  ? 'bg-[#A78BFA]'
                                  : conv.agyConversationId
                                    ? 'bg-[#646975]'
                                    : 'bg-white/15'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-medium text-[#EAECEF] truncate">
                            {conv.title}
                          </span>
                        </div>
                      </div>
                      <div className="mt-0.5 pl-3 text-[11px] text-[#9297A3] truncate">
                        {conv.lastMessagePreview || 'Empty thread'}
                      </div>
                      <div className="mt-1 pl-3 flex items-center justify-between text-[10px] font-mono text-[#646975]">
                        <span>{formatRelativeDate(conv.updatedAt)}</span>
                        {typeof conv.messageCount === 'number' && conv.messageCount > 0 && (
                          <span>{conv.messageCount} msg</span>
                        )}
                      </div>
                    </button>
                  )}

                  {!isEditingThis && (
                    <div
                      className={`absolute top-1.5 right-1.5 flex items-center gap-0.5 transition-opacity ${
                        isDeletingThis
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      {isDeletingThis ? (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteConversation(conv.id);
                            }}
                            title="Confirm delete"
                            aria-label="Confirm delete conversation"
                            className="h-6 px-1.5 rounded-[6px] bg-[#E05252] text-white text-[10px] font-medium"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(null);
                            }}
                            title="Cancel delete"
                            aria-label="Cancel delete"
                            className="h-6 w-6 rounded-[6px] bg-[#19191D] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              beginRename(conv);
                            }}
                            title="Rename thread"
                            aria-label={`Rename ${conv.title}`}
                            className="h-6 w-6 rounded-[6px] bg-[#19191D]/90 hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(conv.id);
                            }}
                            title="Delete thread"
                            aria-label={`Delete ${conv.title}`}
                            className="h-6 w-6 rounded-[6px] bg-[#19191D]/90 hover:bg-[#E05252]/20 text-[#9297A3] hover:text-[#E05252] flex items-center justify-center"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Column: Active Thread */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-[#19191D]">
        {/* Thread Header (strictly single-row so controls never wrap) */}
        <div className="shrink-0 h-11 px-4 border-b border-white/[0.055] flex flex-nowrap items-center justify-between gap-2 overflow-hidden">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {activeConversation ? (
              <>
                <button
                  type="button"
                  onClick={() => beginRename(activeConversation)}
                  title={`Rename: ${activeConversation.title}`}
                  className="text-sm font-semibold text-[#EAECEF] hover:text-[#EA8949] truncate min-w-0 text-left transition-colors"
                >
                  {activeConversation.title}
                </button>

                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
                    isThisThreadStreaming
                      ? 'bg-[#192C25] text-[#3FB984]'
                      : isWorkerOnThisThread
                        ? 'bg-[#251F33] text-[#C4B5FD]'
                        : activeConversation.agyConversationId
                          ? 'bg-[#25252C] text-[#9297A3]'
                          : 'bg-[#202026] text-[#646975]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isThisThreadStreaming
                        ? 'bg-[#3FB984] animate-pulse'
                        : isWorkerOnThisThread
                          ? 'bg-[#A78BFA]'
                          : activeConversation.agyConversationId
                            ? 'bg-[#9297A3]'
                            : 'bg-[#646975]'
                    }`}
                    aria-hidden="true"
                  />
                  {isThisThreadStreaming
                    ? 'Streaming'
                    : isWorkerOnThisThread
                      ? 'Warm'
                      : activeConversation.agyConversationId
                        ? 'Resumable'
                        : 'New'}
                </span>

                <span className="hidden 2xl:inline text-[11px] text-[#646975] truncate max-w-[140px] shrink-0">
                  {activeModelLabel}
                </span>

                {isWorkerOnThisThread && liveState && (
                  <span className="hidden 2xl:inline font-mono text-[10.5px] text-[#646975] shrink-0">
                    Turn {liveState.turnCount}/{liveState.maxTurns}
                  </span>
                )}
              </>
            ) : (
              <span className="text-sm font-semibold text-[#EAECEF] truncate">
                New Conversation
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(activeConversation?.agyConversationId ||
              (isWorkerOnThisThread && liveState?.conversationId)) && (
              <button
                type="button"
                onClick={() => void handleCopySessionId()}
                title="Copy Antigravity conversation ID"
                className="h-7 px-2 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1 transition-colors"
              >
                {copiedSessionId ? (
                  <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
                <span className="hidden sm:inline font-mono text-[10.5px]">ID</span>
              </button>
            )}

            {isThisThreadStreaming ? (
              <button
                type="button"
                onClick={() => void handleStop()}
                className="h-7 px-2.5 rounded-[7px] bg-[#2A191B] hover:bg-[#3A2024] text-[#F9B4B4] text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                Stop
              </button>
            ) : isWorkerOnThisThread ? (
              <button
                type="button"
                onClick={() => void handleEndSession()}
                className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[#EAECEF] text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                End Session
              </button>
            ) : null}
          </div>
        </div>

        {/* Message Feed */}
        <div className="relative flex-1 min-h-0">
          <div
            ref={feedRef}
            onScroll={handleFeedScroll}
            className="h-full overflow-y-auto px-4 py-4 space-y-3.5"
          >
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
                <div className="w-10 h-10 rounded-[12px] bg-[#25252C] flex items-center justify-center text-[#E07A38] mb-3">
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-semibold text-[#EAECEF]">
                  Chat with Antigravity in {project.name}
                </h3>
                <p className="mt-1 text-xs text-[#9297A3] leading-relaxed">
                  Conversations stay saved to this project and resume with full CLI context whenever
                  you come back.
                </p>

                {!agentAvailable ? (
                  <div className="mt-4 rounded-[10px] bg-[#202026] border border-white/[0.06] p-3 text-left space-y-2 w-full">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#E5A93B]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Antigravity CLI (agy) not detected
                    </div>
                    <p className="text-[11px] text-[#9297A3]">
                      Install the Antigravity CLI or point Launchdeck to your executable path in
                      Settings to start live threads.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSettingsModalOpen(true, 'agent')}
                      className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF] inline-flex items-center gap-1.5"
                    >
                      <Settings className="w-3 h-3" aria-hidden="true" />
                      Open Agent Settings
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 w-full space-y-1.5">
                    {STARTER_PROMPTS.map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => void handleSend(starter)}
                        disabled={sending || isAnyThreadStreaming}
                        className="w-full px-3 py-2 rounded-[10px] bg-[#202026] hover:bg-[#25252C] border border-white/[0.05] text-left text-xs text-[#C8CCD6] hover:text-[#EAECEF] transition-colors disabled:opacity-45"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => openGuide('chat')}
                  className="mt-4 inline-flex items-center gap-1 text-[11px] text-[#9297A3] hover:text-[#EA8949] transition-colors"
                >
                  <HelpCircle className="w-3 h-3" aria-hidden="true" />
                  How Live Chat, context resume & quota work
                </button>
              </div>
            ) : (
              messages.map((msg) => <MessageBubble key={msg.id} message={msg} />)
            )}
          </div>

          {showJumpToBottom && (
            <button
              type="button"
              onClick={scrollToBottom}
              className="ld-enter-popover absolute bottom-3 left-1/2 -translate-x-1/2 h-7 px-3 rounded-full bg-[#25252C] hover:bg-[#2E2E37] border border-white/[0.08] shadow-lg text-[11px] text-[#EAECEF] inline-flex items-center gap-1.5"
            >
              <ArrowDown className="w-3 h-3 text-[#E07A38]" aria-hidden="true" />
              Latest output
            </button>
          )}
        </div>

        {/* Pinned Two-Row Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="shrink-0 p-3 pt-2.5 border-t border-white/[0.055] bg-[#19191D]"
        >
          {isAnyThreadStreaming && !isThisThreadStreaming && (
            <div className="mb-2 px-2.5 py-1.5 rounded-[8px] bg-[#202026] text-[11px] text-[#9297A3] flex items-center justify-between gap-2">
              <span className="truncate">
                Another thread in {project.name} is currently streaming.
              </span>
              {liveState?.threadId && (
                <button
                  type="button"
                  onClick={() => void selectConversation(project.id, liveState.threadId)}
                  className="text-[#EA8949] hover:underline shrink-0"
                >
                  Jump to active thread
                </button>
              )}
            </div>
          )}

          <div className="rounded-[12px] bg-[#25252C] border border-white/[0.055] focus-within:border-[#E07A38]/45 transition-colors p-2.5 flex flex-col gap-2">
            <textarea
              ref={composerRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setQuotaNeedsConfirm(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                agentAvailable
                  ? `Message Antigravity about ${project.name}... (Enter to send, Shift+Enter for newline)`
                  : 'Configure Antigravity CLI in Settings to chat...'
              }
              aria-label={`Message Antigravity about ${project.name}`}
              disabled={!agentAvailable}
              className="w-full min-w-0 bg-transparent text-[13px] text-[#EAECEF] placeholder:text-[#646975] outline-none resize-none leading-5 py-0.5 max-h-[160px] overflow-y-auto disabled:opacity-50"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  aria-label="Agent model"
                  disabled={!agentAvailable}
                  className="h-7 max-w-[150px] px-2 rounded-[8px] bg-[#19191D] text-[11px] text-[#9297A3] hover:text-[#EAECEF] disabled:opacity-45"
                >
                  <option value="">Default model</option>
                  {agentModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedEffort}
                  onChange={(e) => setSelectedEffort(e.target.value as AgentEffortLevel)}
                  aria-label="Agent effort"
                  disabled={!agentAvailable}
                  className="h-7 px-2 rounded-[8px] bg-[#19191D] text-[11px] text-[#9297A3] hover:text-[#EAECEF] disabled:opacity-45"
                >
                  <option value="low">Low</option>
                  <option value="medium">Med</option>
                  <option value="high">High</option>
                </select>

                <label
                  title="Adds a prompt preference asking the agent not to spawn subagents"
                  className="inline-flex items-center gap-1 text-[10.5px] text-[#9297A3] pl-1 select-none"
                >
                  <input
                    type="checkbox"
                    checked={preferSingleAgentHint}
                    onChange={(e) => setPreferSingleAgentHint(e.target.checked)}
                    disabled={!agentAvailable}
                    className="accent-[#E07A38]"
                  />
                  Single agent hint
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                {isThisThreadStreaming ? (
                  <button
                    type="button"
                    onClick={() => void handleStop()}
                    className="ld-press h-7 px-3 rounded-[8px] bg-[#E05252] hover:bg-[#EA6262] text-white font-semibold text-xs inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!agentAvailable || sending || isAnyThreadStreaming || !draft.trim()}
                    className="ld-press h-7 px-3.5 rounded-[8px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Send className="w-3 h-3" aria-hidden="true" />
                    Send
                  </button>
                )}
              </div>
            </div>
          </div>

          {quotaNeedsConfirm && agentUsage?.supported && (
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#E5A93B]">
              <span>Only {Math.round(lowestQuota)}% quota remaining — Send anyway?</span>
              <button
                type="button"
                onClick={() => void handleSend(undefined, true)}
                className="underline underline-offset-2 font-medium"
              >
                Send anyway
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
};
