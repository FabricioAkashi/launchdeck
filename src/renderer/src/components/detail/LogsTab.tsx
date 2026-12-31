import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Copy, ExternalLink, Search, Trash2, Zap } from 'lucide-react';
import type { Project } from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { AnsiLine } from '../../utils/ansi';

export const LogsTab: React.FC<{ project: Project }> = ({ project }) => {
  const {
    logsByProject,
    runningStates,
    clearProjectLogs,
    restartProject,
    pushToast
  } = useLauncherStore();

  const [selectedCommandId, setSelectedCommandId] = useState<string>('all');
  const [filterText, setFilterText] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [freeingPort, setFreeingPort] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const logs = logsByProject[project.id] ?? [];
  const running = runningStates[project.id];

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
          className="rounded-lg bg-amber-950/50 border border-amber-600/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              Port <code className="font-mono font-bold text-amber-100">{running.portConflict.port}</code> is already in use ({running.portConflict.label}).
            </span>
          </div>
          <button
            type="button"
            disabled={freeingPort}
            onClick={() => void handleFreePortAndRestart(running.portConflict!.port)}
            className="h-7 px-3 rounded bg-amber-500 hover:bg-amber-400 text-[#1C1200] font-semibold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            {freeingPort ? 'Freeing port...' : `Free Port ${running.portConflict.port} & Restart`}
          </button>
        </div>
      )}

      {/* Detected Localhost URLs Strip */}
      {running && running.detectedUrls.length > 0 && (
        <div className="rounded-lg bg-[#10141B] border border-emerald-500/30 px-3.5 py-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-emerald-300">Detected URLs:</span>
          {running.detectedUrls.map((url) => (
            <button
              key={url}
              type="button"
              onClick={() => void window.launchdeck.openUrl(url)}
              className="px-2 py-0.5 rounded bg-[#0B0E13] border border-[#242E3F] hover:border-sky-400/60 font-mono text-xs text-sky-300 inline-flex items-center gap-1.5"
            >
              {url}
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {/* Console Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCommandId('all')}
            className={`h-7 px-2.5 rounded text-xs border ${
              selectedCommandId === 'all'
                ? 'bg-[#1C2431] text-slate-100 border-[#334155] font-medium'
                : 'bg-[#10141B] text-slate-400 border-[#242E3F] hover:text-slate-200'
            }`}
          >
            All ({logs.length})
          </button>
          {commandTabs.map(([cmdId, label]) => (
            <button
              key={cmdId}
              type="button"
              onClick={() => setSelectedCommandId(cmdId)}
              className={`h-7 px-2.5 rounded text-xs border ${
                selectedCommandId === cmdId
                  ? 'bg-[#1C2431] text-slate-100 border-[#334155] font-medium'
                  : 'bg-[#10141B] text-slate-400 border-[#242E3F] hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Search logs..."
              aria-label="Search logs"
              className="h-7 w-44 pl-8 pr-2 rounded bg-[#10141B] border border-[#242E3F] text-xs text-slate-200 placeholder:text-slate-600 outline-none focus:border-emerald-500"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-400 select-none">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-emerald-500"
            />
            Auto-scroll
          </label>

          <button
            type="button"
            onClick={() => void handleCopyLogs()}
            disabled={filteredLogs.length === 0}
            className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1 disabled:opacity-40"
          >
            <Copy className="w-3 h-3" aria-hidden="true" />
            Copy
          </button>

          <button
            type="button"
            onClick={() => void clearProjectLogs(project.id)}
            disabled={logs.length === 0}
            className="h-7 px-2.5 rounded bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-300 hover:text-red-300 flex items-center gap-1 disabled:opacity-40"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      {/* Terminal Output Panel */}
      <div
        ref={scrollRef}
        className="h-[430px] overflow-y-auto rounded-lg bg-[#080A0E] border border-[#242E3F] p-3 font-mono text-xs leading-5"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex items-center justify-center text-slate-500 text-xs">
            {logs.length === 0
              ? 'No console output yet. Click PLAY to start this project and stream logs here.'
              : 'No log lines match your filter.'}
          </div>
        ) : (
          filteredLogs.map((entry) => (
            <div
              key={entry.id}
              className="flex items-start gap-2.5 py-0.5 hover:bg-white/[0.02] px-1 rounded whitespace-pre-wrap break-all"
            >
              <span className="text-[10px] text-slate-600 shrink-0 select-none pt-0.5">
                {entry.timestamp.slice(11, 19)}
              </span>
              {commandTabs.length > 1 && (
                <span className="text-[10px] px-1.5 rounded bg-[#161C26] text-slate-400 shrink-0 select-none">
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
