import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bug, Copy, ExternalLink, Search, Trash2, Zap } from 'lucide-react';
import type { Project } from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { AnsiLine } from '../../utils/ansi';

const ERROR_LOG_PATTERN =
  /(?:Error:|TypeError:|SyntaxError:|ReferenceError:|Failed to compile|TS\d{4}:|Exited with code [1-9])/i;

export const LogsTab: React.FC<{ project: Project }> = ({ project }) => {
  const {
    logsByProject,
    runningStates,
    clearProjectLogs,
    restartProject,
    setPendingPromptDraft,
    setActiveDetailTab,
    pushToast
  } = useLauncherStore();

  const [selectedCommandId, setSelectedCommandId] = useState<string>('all');
  const [filterText, setFilterText] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [freeingPort, setFreeingPort] = useState(false);
  const [extractingError, setExtractingError] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const logs = logsByProject[project.id] ?? [];
  const running = runningStates[project.id];

  const hasDetectedError = useMemo(() => {
    if (running?.processes.some((p) => p.status === 'error' || (p.exitCode !== null && p.exitCode !== 0))) {
      return true;
    }
    const recent = logs.slice(-80);
    return recent.some((entry) => ERROR_LOG_PATTERN.test(entry.text));
  }, [running, logs]);

  const commandTabs = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of logs) {
      if (!map.has(entry.commandId)) {
        map.set(entry.commandId, entry.label);
      }
    }
    return Array.from(map.entries());
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return logs.filter((entry) => {
      if (selectedCommandId !== 'all' && entry.commandId !== selectedCommandId) return false;
      if (q && !entry.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, selectedCommandId, filterText]);

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [filteredLogs.length, autoScroll]);

  const handleCopyLogs = async () => {
    const plain = filteredLogs.map((l) => `[${l.label}] ${l.text}`).join('\n');
    await navigator.clipboard.writeText(plain);
    pushToast('Copied logs to clipboard.', 'success');
  };

  const handleSendErrorToAgent = async () => {
    setExtractingError(true);
    try {
      const markdown = await window.launchdeck.extractErrorTail(project.id, 40);
      if (!markdown) {
        pushToast('No log lines available to send.', 'info');
        return;
      }
      setPendingPromptDraft({ projectId: project.id, text: markdown });
      setActiveDetailTab('chat');
      pushToast('Loaded error diagnostic into Chat — press Send.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExtractingError(false);
    }
  };

  const handleFreePortAndRestart = async (port: number) => {
    setFreeingPort(true);
    try {
      const res = await window.launchdeck.killPortProcess(port);
      pushToast(res.message, res.killed ? 'success' : 'info');
      if (res.killed) {
        await restartProject(project.id);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setFreeingPort(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Inline Port Conflict Banner (EADDRINUSE) */}
      {running?.portConflict && (
        <div
          role="alert"
          className="rounded-[12px] bg-[#2E261A] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-[#F3CF86]">
            <AlertTriangle className="w-4 h-4 text-[#E5A93B] shrink-0" aria-hidden="true" />
            <span>
              Port <code className="font-mono font-bold text-[#EAECEF]">{running.portConflict.port}</code> is already in use ({running.portConflict.label}).
            </span>
          </div>
          <button
            type="button"
            disabled={freeingPort}
            onClick={() => void handleFreePortAndRestart(running.portConflict!.port)}
            className="h-7 px-3 rounded-[8px] bg-[#E5A93B] hover:bg-[#EEBA57] text-[#111113] font-semibold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            {freeingPort ? 'Freeing port...' : `Free Port ${running.portConflict.port} & Restart`}
          </button>
        </div>
      )}

      {/* Crash / Error Detection Banner */}
      {hasDetectedError && !running?.portConflict && (
        <div
          role="alert"
          className="rounded-[12px] bg-[#2A191B] border border-[#E05252]/20 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs text-[#F9B4B4]">
            <Bug className="w-4 h-4 text-[#E05252] shrink-0" aria-hidden="true" />
            <span>Error or non-zero exit detected in recent console output.</span>
          </div>
          <button
            type="button"
            disabled={extractingError}
            onClick={() => void handleSendErrorToAgent()}
            className="ld-press h-7 px-3 rounded-[8px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            <Bug className="w-3.5 h-3.5" aria-hidden="true" />
            {extractingError ? 'Preparing...' : 'Send Error to Agent'}
          </button>
        </div>
      )}

      {/* Detected Localhost URLs Strip */}
      {running && running.detectedUrls.length > 0 && (
        <div className="rounded-[12px] bg-[#202026] px-3.5 py-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-[#3FB984]">Live URLs:</span>
          {running.detectedUrls.map((url) => (
            <button
              key={url}
              type="button"
              onClick={() => void window.launchdeck.openUrl(url)}
              className="px-2.5 py-0.5 rounded-full bg-[#25252C] hover:bg-[#2E2E37] font-mono text-xs text-[#EAECEF] inline-flex items-center gap-1.5"
            >
              {url}
              <ExternalLink className="w-3 h-3 text-[#9297A3]" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {/* Console Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedCommandId('all')}
            className={`h-7 px-2.5 rounded-[8px] text-xs transition-colors ${
              selectedCommandId === 'all'
                ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
            }`}
          >
            All ({logs.length})
          </button>
          {commandTabs.map(([cmdId, label]) => (
            <button
              key={cmdId}
              type="button"
              onClick={() => setSelectedCommandId(cmdId)}
              className={`h-7 px-2.5 rounded-[8px] text-xs transition-colors ${
                selectedCommandId === cmdId
                  ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                  : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#646975] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Search logs..."
              aria-label="Search logs"
              className="h-7 w-40 pl-8 pr-2 rounded-[8px] bg-[#25252C] text-xs text-[#EAECEF] placeholder:text-[#646975]"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#9297A3] select-none">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-[#E07A38]"
            />
            Auto-scroll
          </label>

          <button
            type="button"
            onClick={() => void handleSendErrorToAgent()}
            disabled={logs.length === 0 || extractingError}
            title="Copy formatted last 40 log lines into the Agent Prompt bar"
            className={`h-7 px-2.5 rounded-[8px] text-xs flex items-center gap-1.5 disabled:opacity-40 transition-colors ${
              hasDetectedError
                ? 'bg-[#E07A38]/20 hover:bg-[#E07A38]/30 text-[#EA8949] font-medium'
                : 'bg-[#25252C] hover:bg-[#2E2E37] text-[#EAECEF]'
            }`}
          >
            <Bug className="w-3 h-3" aria-hidden="true" />
            Send Error to Agent
          </button>

          <button
            type="button"
            onClick={() => void handleCopyLogs()}
            disabled={filteredLogs.length === 0}
            className="h-7 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1 disabled:opacity-40"
          >
            <Copy className="w-3 h-3" aria-hidden="true" />
            Copy
          </button>

          <button
            type="button"
            onClick={() => void clearProjectLogs(project.id)}
            disabled={logs.length === 0}
            className="h-7 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#9297A3] hover:text-[#E05252] flex items-center gap-1 disabled:opacity-40"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      {/* Terminal Output Panel */}
      <div
        ref={scrollRef}
        className="h-[460px] overflow-y-auto rounded-[12px] bg-[#111113] p-3.5 font-mono text-xs leading-5"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[#646975] text-xs">
            {logs.length === 0
              ? 'No console output yet. Click RUN to start this project and stream logs here.'
              : 'No log lines match your filter.'}
          </div>
        ) : (
          filteredLogs.map((entry) => (
            <div
              key={entry.id}
              className="flex items-start gap-2.5 py-0.5 hover:bg-white/[0.025] px-1 rounded whitespace-pre-wrap break-all"
            >
              <span className="text-[10px] text-[#646975] shrink-0 select-none pt-0.5">
                {entry.timestamp.slice(11, 19)}
              </span>
              {commandTabs.length > 1 && (
                <span className="text-[10px] px-1.5 rounded bg-[#25252C] text-[#9297A3] shrink-0 select-none">
                  {entry.label}
                </span>
              )}
              <div className="flex-1 min-w-0">
                <AnsiLine
                  text={entry.text}
                  stream={entry.stream}
                  onOpenUrl={(url) => void window.launchdeck.openUrl(url)}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
