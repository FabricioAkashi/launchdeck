import React, { useMemo, useState } from 'react';
import {
  Activity,
  FolderKanban,
  Globe,
  Layers,
  Plus,
  Search,
  Star,
  Terminal,
  Trash2,
  Gamepad2
} from 'lucide-react';
import { ACCENT_PALETTE, type Project, type ProjectStatus } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
import { assetUrl, STATUS_META } from '../utils/format';
import { getInitials } from './ProceduralCover';

const STATUSES: ProjectStatus[] = ['idea', 'prototype', 'wip', 'shipped', 'archived'];

export const Sidebar: React.FC = () => {
  const {
    projects,
    collections,
    runningStates,
    selectedProjectId,
    selectProject,
    sidebarCollapsed,
    sidebarFilter,
    setSidebarFilter,
    searchQuery,
    setSearchQuery,
    refreshCollections,
    pushToast
  } = useLauncherStore();

  const [creatingCollection, setCreatingCollection] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColColor, setNewColColor] = useState<string>(ACCENT_PALETTE[0]);

  const runningCount = Object.keys(runningStates).length;
  const favCount = useMemo(() => projects.filter((p) => p.favorite).length, [projects]);

  const visibleSidebarProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (sidebarFilter.type === 'favorites' && !p.favorite) return false;
        if (sidebarFilter.type === 'running' && !runningStates[p.id]) return false;
        if (sidebarFilter.type === 'status' && p.status !== sidebarFilter.status) return false;
        if (sidebarFilter.type === 'collection') {
          const col = collections.find((c) => c.id === sidebarFilter.collectionId);
          if (!col || !col.projectIds.includes(p.id)) return false;
        }
        if (q) {
          const hay = `${p.name} ${p.description} ${p.techStack.join(' ')} ${p.aiTools.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aRun = runningStates[a.id] ? 1 : 0;
        const bRun = runningStates[b.id] ? 1 : 0;
        if (aRun !== bRun) return bRun - aRun;
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [projects, collections, runningStates, sidebarFilter, searchQuery]);

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newColName.trim();
    if (!trimmed) return;
    await window.launchdeck.createCollection(trimmed, newColColor);
    await refreshCollections();
    setNewColName('');
    setCreatingCollection(false);
    pushToast(`Created collection "${trimmed}"`, 'success');
  };

  const handleDeleteCollection = async (id: string, name: string) => {
    await window.launchdeck.deleteCollection(id);
    if (sidebarFilter.type === 'collection' && sidebarFilter.collectionId === id) {
      setSidebarFilter({ type: 'all' });
    }
    await refreshCollections();
    pushToast(`Deleted collection "${name}"`, 'info');
  };

  const renderKindIcon = (p: Project) => {
    if (p.kind === 'url') return <Globe className="w-3 h-3 text-sky-400" aria-hidden="true" />;
    if (p.kind === 'executable') return <Gamepad2 className="w-3 h-3 text-amber-400" aria-hidden="true" />;
    return <Terminal className="w-3 h-3 text-slate-400" aria-hidden="true" />;
  };

  if (sidebarCollapsed) {
    return (
      <aside
        aria-label="Project Navigation"
        className="w-[60px] shrink-0 bg-[#10141B] border-r border-[#242E3F] flex flex-col items-center py-3 gap-2 overflow-y-auto"
      >
        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'all' })}
          title="All Projects"
          aria-label="All Projects"
          className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'all'
              ? 'bg-[#1C2431] text-emerald-400 border border-emerald-500/40'
              : 'text-slate-400 hover:text-slate-100 hover:bg-[#161C26]'
          }`}
        >
          <Layers className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'favorites' })}
          title="Favorites"
          aria-label="Favorites"
          className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'favorites'
              ? 'bg-[#1C2431] text-amber-400 border border-amber-500/40'
              : 'text-slate-400 hover:text-slate-100 hover:bg-[#161C26]'
          }`}
        >
          <Star className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'running' })}
          title={`Running Now (${runningCount})`}
          aria-label={`Running Now (${runningCount})`}
          className={`relative w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'running'
              ? 'bg-[#1C2431] text-emerald-400 border border-emerald-500/40'
              : 'text-slate-400 hover:text-slate-100 hover:bg-[#161C26]'
          }`}
        >
          <Activity className="w-4 h-4" aria-hidden="true" />
          {runningCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400" />
          )}
        </button>

        <div className="w-7 border-t border-[#242E3F] my-1" />

        <div className="flex flex-col items-center gap-1.5 w-full px-2">
          {visibleSidebarProjects.map((p) => {
            const isSelected = selectedProjectId === p.id;
            const isRunning = Boolean(runningStates[p.id]);
            const thumb = assetUrl(p.coverImage);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProject(p.id)}
                title={p.name}
                aria-label={p.name}
                className={`relative w-10 h-10 rounded-md overflow-hidden flex items-center justify-center text-xs font-bold border transition-colors ${
                  isSelected
                    ? 'border-emerald-400 ring-1 ring-emerald-400/50'
                    : 'border-[#242E3F] hover:border-[#334155]'
                }`}
                style={{ backgroundColor: '#161C26', color: p.accentColor }}
              >
                {thumb ? (
                  <img src={thumb} alt="" className="w-full h-full object-cover" />
                ) : (
                  getInitials(p.name)
                )}
                {isRunning && (
                  <span className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#10141B]" />
                )}
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Project Library Sidebar"
      className="w-[264px] shrink-0 bg-[#10141B] border-r border-[#242E3F] flex flex-col h-full overflow-hidden"
    >
      {/* Search filter */}
      <div className="p-2.5 border-b border-[#242E3F]">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter library..."
            aria-label="Filter library"
            className="w-full h-8 pl-8 pr-2.5 rounded-md bg-[#0B0E13] border border-[#242E3F] focus:border-emerald-500/70 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>
      </div>

      {/* Smart Views & Collections */}
      <div className="px-2 py-2 border-b border-[#242E3F] space-y-0.5">
        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'all' })}
          className={`w-full px-2.5 py-1.5 rounded-md flex items-center justify-between text-xs transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'all'
              ? 'bg-[#1C2431] text-slate-100 font-semibold'
              : 'text-slate-300 hover:bg-[#161C26]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            All Projects
          </span>
          <span className="font-mono text-[11px] text-slate-500">{projects.length}</span>
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'favorites' })}
          className={`w-full px-2.5 py-1.5 rounded-md flex items-center justify-between text-xs transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'favorites'
              ? 'bg-[#1C2431] text-slate-100 font-semibold'
              : 'text-slate-300 hover:bg-[#161C26]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Star className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            Favorites
          </span>
          <span className="font-mono text-[11px] text-slate-500">{favCount}</span>
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'running' })}
          className={`w-full px-2.5 py-1.5 rounded-md flex items-center justify-between text-xs transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'running'
              ? 'bg-[#1C2431] text-slate-100 font-semibold'
              : 'text-slate-300 hover:bg-[#161C26]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Activity
              className={`w-3.5 h-3.5 ${runningCount > 0 ? 'text-emerald-400' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            Running Now
          </span>
          {runningCount > 0 ? (
            <span className="font-mono text-[11px] px-1.5 rounded bg-emerald-500/20 text-emerald-300">
              {runningCount}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-slate-500">0</span>
          )}
        </button>

        {/* Status Pills */}
        <div className="pt-2 px-1">
          <div className="text-[11px] font-medium text-slate-500 mb-1.5 px-1">Status</div>
          <div className="flex flex-wrap gap-1">
            {STATUSES.map((st) => {
              const active = sidebarFilter.type === 'status' && sidebarFilter.status === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    setSidebarFilter(active ? { type: 'all' } : { type: 'status', status: st })
                  }
                  className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                    active
                      ? `${STATUS_META[st].bg} ${STATUS_META[st].text} ${STATUS_META[st].border} font-medium`
                      : 'bg-[#0B0E13] text-slate-400 border-[#242E3F] hover:text-slate-200'
                  }`}
                >
                  {STATUS_META[st].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collections */}
        <div className="pt-2.5">
          <div className="flex items-center justify-between px-2 mb-1">
            <span className="text-[11px] font-medium text-slate-500">Collections</span>
            <button
              type="button"
              onClick={() => setCreatingCollection((v) => !v)}
              aria-label="New Collection"
              title="New Collection"
              className="text-slate-400 hover:text-slate-100 p-0.5 rounded hover:bg-[#1C2431]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {creatingCollection && (
            <form onSubmit={handleCreateCollection} className="px-2 pb-2 space-y-1.5">
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Collection name..."
                autoFocus
                className="w-full h-7 px-2 rounded bg-[#0B0E13] border border-[#334155] text-xs text-slate-100 outline-none focus:border-emerald-500"
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  {ACCENT_PALETTE.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewColColor(c)}
                      aria-label={`Select color ${c}`}
                      className={`w-4 h-4 rounded-full border ${
                        newColColor === c ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className="px-2 py-0.5 rounded bg-emerald-500 text-[#04130D] text-[11px] font-semibold hover:bg-emerald-400"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {collections.length > 0 && (
            <div className="space-y-0.5">
              {collections.map((col) => {
                const active =
                  sidebarFilter.type === 'collection' && sidebarFilter.collectionId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`group flex items-center justify-between rounded-md px-2.5 py-1 text-xs ${
                      active
                        ? 'bg-[#1C2431] text-slate-100 font-semibold'
                        : 'text-slate-300 hover:bg-[#161C26]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSidebarFilter({ type: 'collection', collectionId: col.id })}
                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                    >
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: col.color }}
                      />
                      <span className="truncate">{col.name}</span>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-[11px] text-slate-500">
                        {col.projectIds.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCollection(col.id, col.name)}
                        aria-label={`Delete collection ${col.name}`}
                        className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-red-400 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Scrollable Project List */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <div className="flex items-center justify-between px-2 mb-1.5">
          <span className="text-[11px] font-medium text-slate-500">
            Projects ({visibleSidebarProjects.length})
          </span>
        </div>

        {visibleSidebarProjects.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-slate-500">
            <FolderKanban className="w-5 h-5 mx-auto mb-1.5 text-slate-600" aria-hidden="true" />
            No matching projects
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visibleSidebarProjects.map((project) => {
              const isSelected = selectedProjectId === project.id;
              const isRunning = Boolean(runningStates[project.id]);
              const thumb = assetUrl(project.coverImage);
              return (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => selectProject(project.id)}
                    className={`w-full px-2 py-1.5 rounded-md flex items-center gap-2.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#1C2431] text-slate-50 border border-[#334155]'
                        : 'text-slate-300 hover:bg-[#161C26] border border-transparent'
                    }`}
                  >
                    <span
                      className="relative w-6 h-6 rounded shrink-0 overflow-hidden flex items-center justify-center text-[10px] font-bold border border-[#242E3F]"
                      style={{ backgroundColor: '#0B0E13', color: project.accentColor }}
                    >
                      {thumb ? (
                        <img src={thumb} alt="" className="w-full h-full object-cover" />
                      ) : (
                        getInitials(project.name)
                      )}
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-xs truncate ${
                            isRunning ? 'text-emerald-300 font-medium' : ''
                          }`}
                        >
                          {project.name}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isRunning ? (
                        <span
                          title="Running"
                          className="w-2 h-2 rounded-full bg-emerald-400"
                          aria-label="Running"
                        />
                      ) : (
                        renderKindIcon(project)
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
};
