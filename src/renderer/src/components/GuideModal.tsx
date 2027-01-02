import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  FolderSearch,
  MessageSquare,
  MonitorPlay,
  Radio,
  RotateCcw,
  Settings,
  X
} from 'lucide-react';
import type { AgentSyncEvent, GuideModuleId } from '@shared/types';
import { GUIDE_MODULES } from '../content/guide/modules';
import { useLauncherStore } from '../store/useLauncherStore';
import { formatRelativeDate } from '../utils/format';

const MODULE_ICONS: Record<GuideModuleId, React.ComponentType<{ className?: string }>> = {
  discovery: FolderSearch,
  manifests: FileCode2,
  mcp: Radio,
  chat: MessageSquare,
  preview: MonitorPlay
};

const GuideCodeBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 rounded-[10px] bg-[#111113] border border-white/[0.06] overflow-hidden">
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

export const GuideModal: React.FC = () => {
  const {
    guideModalOpen,
    guideActiveModule,
    closeGuide,
    setGuideActiveModule,
    settings,
    mcpStatus,
    setSettingsModalOpen,
    refreshToolsAndSettings,
    pushToast
  } = useLauncherStore();

  const [revealToken, setRevealToken] = useState(false);
  const [mcpSnippetJson, setMcpSnippetJson] = useState('');
  const [lastSyncEvent, setLastSyncEvent] = useState<AgentSyncEvent | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!guideModalOpen) return;
    void (async () => {
      try {
        const [snippets, events] = await Promise.all([
          window.launchdeck.getMcpClientSnippet(),
          window.launchdeck.listAgentSyncEvents(1)
        ]);
        setMcpSnippetJson(snippets.mcpConfigJson);
        setLastSyncEvent(events[0] ?? null);
      } catch {
        // Ignore transient fetch issues
      }
    })();
  }, [guideModalOpen, settings.mcpConfig.port, settings.mcpConfig.token]);

  useEffect(() => {
    if (!guideModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeGuide();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        const idx = GUIDE_MODULES.findIndex((m) => m.id === guideActiveModule);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = (idx + delta + GUIDE_MODULES.length) % GUIDE_MODULES.length;
        setGuideActiveModule(GUIDE_MODULES[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [guideModalOpen, guideActiveModule, closeGuide, setGuideActiveModule]);

  if (!guideModalOpen) return null;

  const activeModule =
    GUIDE_MODULES.find((m) => m.id === guideActiveModule) ?? GUIDE_MODULES[0];

  const mcpUrl = mcpStatus?.url || `http://127.0.0.1:${settings.mcpConfig.port}/mcp`;
  const token = settings.mcpConfig.token;
  const maskedToken = token ? `${token.slice(0, 8)}••••••••••••••••••••••••` : '';
  const displayToken = revealToken ? token : maskedToken;
  const agyMcpCommandRaw = `agy mcp add --transport http --header "Authorization: Bearer ${token}" launchdeck ${mcpUrl}`;
  const agyMcpCommandDisplay = `agy mcp add --transport http --header "Authorization: Bearer ${displayToken}" launchdeck ${mcpUrl}`;
  const mcpJsonDisplay =
    revealToken || !token ? mcpSnippetJson : mcpSnippetJson.split(token).join(maskedToken);

  const handleCopy = async (key: string, text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    pushToast(`Copied ${label} to clipboard.`, 'success');
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleReopenChecklist = async () => {
    await window.launchdeck.updateSettings({ onboardingDismissed: false });
    await refreshToolsAndSettings();
    pushToast('Getting Started checklist restored on Home.', 'info');
  };

  return (
    <div
      className="ld-enter-backdrop app-no-drag fixed inset-x-0 top-11 bottom-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeGuide();
      }}
    >
      <div className="ld-enter-modal w-full max-w-[940px] h-[min(84vh,720px)] rounded-[16px] bg-[#19191D] border border-white/[0.06] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.055] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-[8px] bg-[#E07A38]/15 text-[#E07A38] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="guide-modal-title" className="text-sm font-semibold text-[#EAECEF]">
                Launchdeck Guide
              </h2>
              <p className="text-[11px] text-[#646975] truncate">
                Use ↑ / ↓ arrows to browse chapters · Esc to close
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeGuide}
            aria-label="Close guide"
            className="text-[#9297A3] hover:text-[#EAECEF] p-1.5 rounded-[8px] hover:bg-[#25252C]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Two-Column Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Chapter Rail */}
          <nav
            aria-label="Guide chapters"
            className="w-[228px] shrink-0 border-r border-white/[0.055] bg-[#151519]/70 p-3 flex flex-col justify-between gap-3 overflow-y-auto"
          >
            <ul className="space-y-1">
              {GUIDE_MODULES.map((mod) => {
                const Icon = MODULE_ICONS[mod.id];
                const active = mod.id === activeModule.id;
                return (
                  <li key={mod.id}>
                    <button
                      type="button"
                      onClick={() => setGuideActiveModule(mod.id)}
                      className={`w-full px-2.5 py-2 rounded-[10px] text-left flex items-center gap-2.5 transition-colors ${
                        active
                          ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                          : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-[#E07A38]' : 'text-[#646975]'
                        }`}
                      />
                      <span className="text-xs truncate">
                        <span className="font-mono text-[10.5px] text-[#646975] mr-1.5">
                          0{mod.number}
                        </span>
                        {mod.shortTitle}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {settings.onboardingDismissed && (
              <div className="pt-2.5 border-t border-white/[0.055]">
                <button
                  type="button"
                  onClick={() => void handleReopenChecklist()}
                  className="w-full h-8 px-2.5 rounded-[9px] bg-[#202026] hover:bg-[#25252C] text-[11px] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Show Setup Checklist
                </button>
              </div>
            )}
          </nav>

          {/* Right Scrollable Content Pane */}
          <div className="flex-1 min-w-0 overflow-y-auto px-7 py-6">
            <div key={activeModule.id} className="ld-enter-tab max-w-2xl space-y-5">
              <header className="pb-4 border-b border-white/[0.055]">
                <div className="text-[11px] font-mono text-[#E07A38]">
                  Module {activeModule.number} of {GUIDE_MODULES.length}
                </div>
                <h3 className="mt-1 text-lg font-semibold text-[#EAECEF] tracking-tight">
                  {activeModule.title}
                </h3>
                <p className="mt-1 text-xs text-[#9297A3]">{activeModule.subtitle}</p>
              </header>

              <div className="ld-markdown text-[13.5px]">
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
                        return <GuideCodeBlock language={match?.[1]} code={raw} />;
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
                  {activeModule.markdown}
                </ReactMarkdown>
              </div>

              {/* Module 3 Live MCP Status & 1-Click Setup Panel */}
              {activeModule.id === 'mcp' && (
                <div className="rounded-[12px] bg-[#202026] border border-white/[0.06] p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono ${
                          mcpStatus?.running
                            ? 'bg-[#192C25] text-[#3FB984]'
                            : 'bg-[#25252C] text-[#9297A3]'
                        }`}
                      >
                        <Radio className="w-3 h-3" aria-hidden="true" />
                        {mcpStatus?.running
                          ? `Running on 127.0.0.1:${mcpStatus.port}`
                          : 'MCP Server Stopped'}
                      </span>
                      <span className="text-[11px] text-[#646975] font-mono">
                        {lastSyncEvent
                          ? `Last sync ${formatRelativeDate(lastSyncEvent.createdAt)}`
                          : 'No sync events yet'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRevealToken((v) => !v)}
                        className="h-7 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1.5"
                      >
                        {revealToken ? (
                          <>
                            <EyeOff className="w-3 h-3" aria-hidden="true" />
                            Mask Token
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            Reveal Token
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeGuide();
                          setSettingsModalOpen(true, 'mcp');
                        }}
                        className="h-7 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF] inline-flex items-center gap-1.5"
                      >
                        <Settings className="w-3 h-3" aria-hidden="true" />
                        MCP Settings
                      </button>
                    </div>
                  </div>

                  {/* CLI Snippet */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[#EAECEF]">
                        Option A — Register with agy CLI
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy('cli', agyMcpCommandRaw, 'agy mcp command')
                        }
                        className="h-6 px-2 rounded-[6px] bg-[#E07A38]/16 hover:bg-[#E07A38]/25 text-[11px] text-[#EA8949] font-medium inline-flex items-center gap-1"
                      >
                        {copiedKey === 'cli' ? (
                          <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3" aria-hidden="true" />
                        )}
                        Copy Command
                      </button>
                    </div>
                    <pre className="rounded-[9px] bg-[#111113] border border-white/[0.05] p-2.5 overflow-x-auto font-mono text-[11.5px] text-[#C8CCD6]">
                      <code>{agyMcpCommandDisplay}</code>
                    </pre>
                  </div>

                  {/* mcp_config.json Snippet */}
                  {mcpSnippetJson && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[#EAECEF]">
                          Option B — Paste into mcp_config.json
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy('json', mcpSnippetJson, 'mcp_config.json snippet')
                          }
                          className="h-6 px-2 rounded-[6px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF] inline-flex items-center gap-1"
                        >
                          {copiedKey === 'json' ? (
                            <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          )}
                          Copy JSON
                        </button>
                      </div>
                      <pre className="rounded-[9px] bg-[#111113] border border-white/[0.05] p-2.5 overflow-x-auto font-mono text-[11.5px] text-[#C8CCD6]">
                        <code>{mcpJsonDisplay}</code>
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* Footer Chapter Navigation */}
              <div className="pt-4 border-t border-white/[0.055] flex items-center justify-between gap-2">
                {activeModule.number > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setGuideActiveModule(GUIDE_MODULES[activeModule.number - 2].id)
                    }
                    className="h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF]"
                  >
                    ← {GUIDE_MODULES[activeModule.number - 2].shortTitle}
                  </button>
                ) : (
                  <span />
                )}

                {activeModule.number < GUIDE_MODULES.length ? (
                  <button
                    type="button"
                    onClick={() =>
                      setGuideActiveModule(GUIDE_MODULES[activeModule.number].id)
                    }
                    className="h-8 px-3 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs"
                  >
                    {GUIDE_MODULES[activeModule.number].shortTitle} →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={closeGuide}
                    className="h-8 px-3.5 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs"
                  >
                    Done
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
