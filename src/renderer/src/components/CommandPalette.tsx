import React, { useEffect, useMemo, useState } from 'react';
import { Home, Play, Plus, RefreshCw, Search, Settings, Square } from 'lucide-react';
import { useLauncherStore } from '../store/useLauncherStore';

interface PaletteItem {
  id: string;
  label: string;
  subtitle?: string;
  badge?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    projects,
    runningStates,
    selectProject,
    launchProject,
    stopProject,
    setAddModalOpen,
    setSettingsModalOpen,
    rescanFolders
  } = useLauncherStore();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [commandPaletteOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    for (const p of projects) {
      const hay = `${p.name} ${p.description} ${p.techStack.join(' ')} ${p.aiTools.join(' ')}`.toLowerCase();
      if (q && !hay.includes(q)) continue;
      const isRunning = Boolean(runningStates[p.id]);

      list.push({
        id: `open-${p.id}`,
        label: p.name,
        subtitle: p.description || p.rootPath || p.url || undefined,
        badge: isRunning ? 'RUNNING' : p.status.toUpperCase(),
        icon: isRunning ? (
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
        ) : (
          <Play className="w-3.5 h-3.5 text-slate-400" />
        ),
        run: () => {
          selectProject(p.id);
          setCommandPaletteOpen(false);
        }
      });

      list.push({
        id: `action-${p.id}`,
        label: isRunning ? `Stop ${p.name}` : `Run ${p.name}`,
        subtitle: isRunning ? 'Terminate running process tree' : 'Launch primary target',
        icon: isRunning ? (
          <Square className="w-3.5 h-3.5 text-red-400 fill-current" />
        ) : (
          <Play className="w-3.5 h-3.5 text-emerald-400 fill-current" />
        ),
        run: () => {
          if (isRunning) void stopProject(p.id);
          else void launchProject(p.id);
          setCommandPaletteOpen(false);
        }
      });
    }

    const appActions: PaletteItem[] = [
      {
        id: 'go-home',
        label: 'Go to Library Home',
        icon: <Home className="w-3.5 h-3.5 text-slate-400" />,
        run: () => {
          selectProject(null);
          setCommandPaletteOpen(false);
        }
      },
      {
        id: 'add-project',
        label: 'Add New Project',
        icon: <Plus className="w-3.5 h-3.5 text-emerald-400" />,
        run: () => {
          setCommandPaletteOpen(false);
          setAddModalOpen(true);
        }
      },
      {
        id: 'rescan',
        label: 'Rescan Watched Folders',
        icon: <RefreshCw className="w-3.5 h-3.5 text-slate-400" />,
        run: () => {
          setCommandPaletteOpen(false);
          void rescanFolders();
        }
      },
      {
        id: 'settings',
        label: 'Open Launchdeck Settings',
        icon: <Settings className="w-3.5 h-3.5 text-slate-400" />,
        run: () => {
          setCommandPaletteOpen(false);
          setSettingsModalOpen(true);
        }
      }
    ];

    for (const act of appActions) {
      if (!q || act.label.toLowerCase().includes(q)) list.push(act);
    }

    return list.slice(0, 14);
  }, [
    query,
    projects,
    runningStates,
    selectProject,
    launchProject,
    stopProject,
    setCommandPaletteOpen,
    setAddModalOpen,
    setSettingsModalOpen,
    rescanFolders
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setCommandPaletteOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[activeIndex]?.run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-start justify-center pt-[14vh] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Launcher Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
    >
      <div className="w-full max-w-lg rounded-xl bg-[#10141B] border border-[#334155] shadow-2xl overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#242E3F] flex items-center gap-2.5">
          <Search className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search projects, run/stop, or trigger actions..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 outline-none"
          />
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#161C26] border border-[#242E3F] text-slate-500">
            ESC
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto py-1.5">
          {items.length === 0 ? (
            <li className="px-4 py-8 text-center text-xs text-slate-500">
              No matching projects or commands.
            </li>
          ) : (
            items.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.run}
                  className={`w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left transition-colors ${
                    idx === activeIndex ? 'bg-[#1C2431] text-slate-50' : 'text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 flex items-center justify-center shrink-0">
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{item.label}</div>
                      {item.subtitle && (
                        <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                      )}
                    </div>
                  </div>
                  {item.badge && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#0B0E13] border border-[#242E3F] text-slate-400 shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
};
