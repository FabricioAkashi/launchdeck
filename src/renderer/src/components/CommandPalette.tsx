import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Home, Play, Plus, RefreshCw, Search, Settings, Square } from 'lucide-react';
import { GUIDE_MODULES } from '../content/guide/modules';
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
    openGuide,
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
          <span className="w-2 h-2 rounded-full bg-[#3FB984]" />
        ) : (
          <Play className="w-3.5 h-3.5 text-[#9297A3]" />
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
          <Square className="w-3.5 h-3.5 text-[#E05252] fill-current" />
        ) : (
          <Play className="w-3.5 h-3.5 text-[#E07A38] fill-current" />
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
        icon: <Home className="w-3.5 h-3.5 text-[#9297A3]" />,
        run: () => {
          selectProject(null);
          setCommandPaletteOpen(false);
        }
      },
      {
        id: 'add-project',
        label: 'Add New Project',
        icon: <Plus className="w-3.5 h-3.5 text-[#E07A38]" />,
        run: () => {
          setCommandPaletteOpen(false);
          setAddModalOpen(true);
        }
      },
      {
        id: 'rescan',
        label: 'Rescan Watched Folders',
        icon: <RefreshCw className="w-3.5 h-3.5 text-[#9297A3]" />,
        run: () => {
          setCommandPaletteOpen(false);
          void rescanFolders();
        }
      },
      {
        id: 'settings',
        label: 'Open Launchdeck Settings',
        icon: <Settings className="w-3.5 h-3.5 text-[#9297A3]" />,
        run: () => {
          setCommandPaletteOpen(false);
          setSettingsModalOpen(true);
        }
      },
      {
        id: 'open-guide',
        label: 'Open Guide',
        subtitle: 'Interactive 5-module reference for discovery, MCP, Chat, and previews',
        icon: <BookOpen className="w-3.5 h-3.5 text-[#E07A38]" />,
        run: () => {
          setCommandPaletteOpen(false);
          openGuide('discovery');
        }
      },
      ...GUIDE_MODULES.map((mod) => ({
        id: `guide-${mod.id}`,
        label: `Guide: ${mod.shortTitle}`,
        subtitle: mod.subtitle,
        badge: `0${mod.number}`,
        icon: <BookOpen className="w-3.5 h-3.5 text-[#9297A3]" />,
        run: () => {
          setCommandPaletteOpen(false);
          openGuide(mod.id);
        }
      }))
    ];

    for (const act of appActions) {
      const hay = `${act.label} ${act.subtitle ?? ''}`.toLowerCase();
      if (!q || hay.includes(q)) list.push(act);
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
    openGuide,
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
      className="ld-enter-backdrop fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Launcher Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
    >
      <div className="ld-enter-modal w-full max-w-lg rounded-[16px] bg-[#19191D] border border-white/[0.06] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.055] flex items-center gap-2.5">
          <Search className="w-4 h-4 text-[#646975] shrink-0" aria-hidden="true" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search projects, run/stop, or trigger actions..."
            className="flex-1 bg-transparent text-sm text-[#EAECEF] placeholder:text-[#646975] outline-none"
          />
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#25252C] text-[#9297A3]">
            ESC
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
          {items.length === 0 ? (
            <li className="px-4 py-8 text-center text-xs text-[#646975]">
              No matching projects or commands.
            </li>
          ) : (
            items.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.run}
                  className={`w-full px-3 py-2 rounded-[10px] flex items-center justify-between gap-3 text-left transition-colors ${
                    idx === activeIndex ? 'bg-[#25252C] text-[#EAECEF]' : 'text-[#9297A3]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 flex items-center justify-center shrink-0">
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{item.label}</div>
                      {item.subtitle && (
                        <div className="text-[11px] text-[#646975] truncate">{item.subtitle}</div>
                      )}
                    </div>
                  </div>
                  {item.badge && (
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#111113] text-[#9297A3] shrink-0">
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
