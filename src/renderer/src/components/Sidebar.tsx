import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  FolderKanban,
  Gamepad2,
  Globe,
  Home,
  Plus,
  Search,
  Star,
  Terminal,
  Trash2
} from 'lucide-react';
import { ACCENT_PALETTE, type Project } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
import { assetUrl } from '../utils/format';
import { getInitials } from './ProceduralCover';

function hasUnreadAgentSync(project: Project): boolean {
  if (!project.lastAgentSyncAt) return false;
  if (!project.lastViewedAt) return true;
  return project.lastAgentSyncAt > project.lastViewedAt;
}

export const Sidebar: React.FC = () => {
  const {
    projects,
    collections,
    runningStates,
    liveAgentStates,
    selectedProjectId,
    selectProject,
    sidebarCollapsed,
    sidebarFilter,
    setSidebarFilter,
    searchQuery,
    setSearchQuery,
    setAddModalOpen,
    suggestionCount,
    openProjectContextMenu,
    refreshCollections,
    pushToast,
    appVersion,
    setWhatsNewOpen,
    openGuide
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
    if (p.kind === 'url' || p.launchTarget === 'url') {
      return <Globe className="w-3 h-3 text-[#646975]" aria-hidden="true" />;
    }
    if (p.kind === 'executable') {
      return <Gamepad2 className="w-3 h-3 text-[#646975]" aria-hidden="true" />;
    }
    return <Terminal className="w-3 h-3 text-[#646975]" aria-hidden="true" />;
  };

  // Collapsed Icon-Only Rail (56px)
  if (sidebarCollapsed) {
    return (
      <aside
        aria-label="Project Navigation"
        className="w-[56px] shrink-0 rounded-[14px] bg-[#19191D] flex flex-col items-center py-2.5 gap-1.5 overflow-y-auto"
      >
        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'all' })}
          title="Home"
          aria-label="Home"
          className={`w-9 h-9 rounded-[10px] flex items-center justify-center transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'all'
              ? 'bg-[#25252C] text-[#EAECEF]'
              : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
          }`}
        >
          <Home className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'running' })}
          title={`Running Now (${runningCount})`}
          aria-label={`Running Now (${runningCount})`}
          className={`relative w-9 h-9 rounded-[10px] flex items-center justify-center transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'running'
              ? 'bg-[#25252C] text-[#3FB984]'
              : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
          }`}
        >
          <Activity className="w-4 h-4" aria-hidden="true" />
          {runningCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#3FB984]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'favorites' })}
          title="Favorites"
          aria-label="Favorites"
          className={`w-9 h-9 rounded-[10px] flex items-center justify-center transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'favorites'
              ? 'bg-[#25252C] text-[#E5A93B]'
              : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
          }`}
        >
          <Star className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="w-6 h-px bg-white/[0.06] my-1" />

        <div className="flex-1 flex flex-col items-center gap-1.5 w-full px-2 overflow-y-auto">
          {visibleSidebarProjects.map((p) => {
            const isSelected = selectedProjectId === p.id;
            const isRunning = Boolean(runningStates[p.id]);
            const agentSession = liveAgentStates[p.id];
            const hasLiveAgent = Boolean(agentSession?.sessionActive);
            const agentBusy =
              agentSession?.status === 'starting' || agentSession?.status === 'streaming';
            const hasUnread = hasUnreadAgentSync(p);
            const thumb = assetUrl(p.coverImage);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProject(p.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openProjectContextMenu(p.id, e.clientX, e.clientY);
                }}
                title={
                  hasLiveAgent
                    ? `${p.name} (Live Agent: ${agentBusy ? 'Running' : 'Idle'})`
                    : hasUnread
                      ? `${p.name} (Updated by agent)`
                      : p.name
                }
                aria-label={p.name}
                className={`relative w-9 h-9 rounded-[10px] overflow-hidden flex items-center justify-center text-[11px] font-bold transition-all ${
                  isSelected
                    ? 'bg-[#2E2E37] ring-2 ring-[#E07A38]/70'
                    : 'bg-[#25252C] opacity-80 hover:opacity-100'
                }`}
                style={{ color: p.accentColor }}
              >
                {thumb ? (
                  <img src={thumb} alt="" className="w-full h-full object-cover" />
                ) : (
                  getInitials(p.name)
                )}
                {isRunning && (
                  <span className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full bg-[#3FB984] ring-2 ring-[#19191D]" />
                )}
                {hasLiveAgent ? (
                  <span
                    title={`Live Agent: ${agentBusy ? 'Running' : 'Idle'}`}
                    className={`absolute top-0.5 left-0.5 w-2 h-2 rounded-full ring-2 ring-[#19191D] ${
                      agentBusy ? 'bg-[#C4B5FD] animate-pulse' : 'bg-[#8B74D6]'
                    }`}
                  />
                ) : hasUnread ? (
                  <span
                    title="Updated by agent"
                    className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-[#E07A38] ring-2 ring-[#19191D]"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          title="Add Project"
          aria-label="Add Project"
          className="relative mt-1 w-9 h-9 rounded-[10px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] flex items-center justify-center transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {suggestionCount > 0 && (
            <span className="absolute top-0 right-0 w-2 h-2 rounded-full bg-[#E5A93B] ring-2 ring-[#19191D]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => openGuide()}
          title="Open Launchdeck Guide"
          aria-label="Open Launchdeck Guide"
          className="w-9 h-8 rounded-[9px] text-[#646975] hover:text-[#EAECEF] hover:bg-[#202026] flex items-center justify-center transition-colors shrink-0"
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setWhatsNewOpen(true)}
          title="What's New & Release History"
          className="px-1 py-0.5 text-[9px] font-mono text-[#646975] hover:text-[#EAECEF]"
        >
          v{appVersion}
        </button>
      </aside>
    );
  }

  // Unified Floating Matte Sidebar (236px — reclaims ~145px for Chat & Live Preview)
  return (
    <aside
      aria-label="Primary Navigation and Projects"
      className="w-[236px] shrink-0 h-full rounded-[14px] bg-[#19191D] flex flex-col overflow-hidden p-2.5 gap-2.5"
    >
      {/* Top: Compact Filter Navigation */}
      <nav aria-label="Library filters" className="space-y-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'all' })}
          className={`w-full px-2.5 py-1.5 rounded-[9px] flex items-center justify-between text-[12.5px] transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'all'
              ? 'bg-[#25252C] text-[#EAECEF] font-medium'
              : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Home
          </span>
          <span className="font-mono text-[10.5px] text-[#646975]">{projects.length}</span>
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'running' })}
          className={`w-full px-2.5 py-1.5 rounded-[9px] flex items-center justify-between text-[12.5px] transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'running'
              ? 'bg-[#25252C] text-[#EAECEF] font-medium'
              : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Activity
              className={`w-3.5 h-3.5 shrink-0 ${runningCount > 0 ? 'text-[#3FB984]' : ''}`}
              aria-hidden="true"
            />
            Running
          </span>
          {runningCount > 0 ? (
            <span className="font-mono text-[10.5px] px-1.5 rounded-full bg-[#3FB984]/15 text-[#3FB984]">
              {runningCount}
            </span>
          ) : (
            <span className="font-mono text-[10.5px] text-[#646975]">0</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSidebarFilter({ type: 'favorites' })}
          className={`w-full px-2.5 py-1.5 rounded-[9px] flex items-center justify-between text-[12.5px] transition-colors ${
            selectedProjectId === null && sidebarFilter.type === 'favorites'
              ? 'bg-[#25252C] text-[#EAECEF] font-medium'
              : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Star className="w-3.5 h-3.5 shrink-0 text-[#E5A93B]" aria-hidden="true" />
            Favorites
          </span>
          <span className="font-mono text-[10.5px] text-[#646975]">{favCount}</span>
        </button>
      </nav>

      {/* Collections (compact collapsible group) */}
      <div className="space-y-1 shrink-0 pt-2 border-t border-white/[0.055]">
        <div className="flex items-center justify-between px-2">
          <span className="text-[10.5px] font-medium text-[#646975]">Collections</span>
          <button
            type="button"
            onClick={() => setCreatingCollection((v) => !v)}
            aria-label="New Collection"
            title="New Collection"
            className="text-[#646975] hover:text-[#EAECEF] p-0.5 rounded hover:bg-[#25252C]"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>

        {creatingCollection && (
          <form
            onSubmit={handleCreateCollection}
            className="p-2 rounded-[10px] bg-[#151519] space-y-2"
          >
            <input
              type="text"
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder="Collection name..."
              autoFocus
              className="w-full h-7 px-2 rounded-[7px] bg-[#25252C] text-xs text-[#EAECEF] placeholder:text-[#646975]"
            />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                {ACCENT_PALETTE.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColColor(c)}
                    aria-label={`Select color ${c}`}
                    className={`w-3.5 h-3.5 rounded-full transition-transform ${
                      newColColor === c ? 'ring-2 ring-white/80 scale-110' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="px-2 py-0.5 rounded-[6px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] text-[11px] font-semibold"
              >
                Save
              </button>
            </div>
          </form>
        )}

        {collections.length > 0 && (
          <div className="space-y-0.5 max-h-28 overflow-y-auto pr-0.5">
            {collections.map((col) => {
              const active =
                selectedProjectId === null &&
                sidebarFilter.type === 'collection' &&
                sidebarFilter.collectionId === col.id;
              return (
                <div
                  key={col.id}
                  className={`group flex items-center justify-between rounded-[8px] px-2 py-1 text-xs transition-colors ${
                    active
                      ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                      : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSidebarFilter({ type: 'collection', collectionId: col.id })}
                    className="flex items-center gap-2 flex-1 min-w-0 text-left"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: col.color }}
                    />
                    <span className="truncate">{col.name}</span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-mono text-[10px] text-[#646975]">
                      {col.projectIds.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCollection(col.id, col.name)}
                      aria-label={`Delete collection ${col.name}`}
                      className="opacity-0 group-hover:opacity-100 text-[#646975] hover:text-[#E05252] transition-opacity"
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

      {/* Middle: Searchable Projects List */}
      <div className="flex-1 min-h-0 flex flex-col gap-2 pt-2 border-t border-white/[0.055]">
        <div className="relative shrink-0">
          <Search
            className="w-3.5 h-3.5 text-[#646975] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter projects..."
            aria-label="Filter projects"
            className="w-full h-8 pl-8 pr-2.5 rounded-[9px] bg-[#25252C] text-xs text-[#EAECEF] placeholder:text-[#646975]"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-0.5 pr-0.5 min-h-0">
          {visibleSidebarProjects.length === 0 ? (
            <div className="px-2 py-8 text-center text-xs text-[#646975]">
              <FolderKanban
                className="w-5 h-5 mx-auto mb-1.5 text-[#646975]/70"
                aria-hidden="true"
              />
              No matching projects
            </div>
          ) : (
            <ul className="space-y-0.5">
              {visibleSidebarProjects.map((project) => {
                const isSelected = selectedProjectId === project.id;
                const isRunning = Boolean(runningStates[project.id]);
                const agentSession = liveAgentStates[project.id];
                const hasLiveAgent = Boolean(agentSession?.sessionActive);
                const agentBusy =
                  agentSession?.status === 'starting' || agentSession?.status === 'streaming';
                const hasUnread = hasUnreadAgentSync(project);
                const thumb = assetUrl(project.coverImage);
                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => selectProject(project.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openProjectContextMenu(project.id, e.clientX, e.clientY);
                      }}
                      className={`w-full px-2 py-1.5 rounded-[9px] flex items-center gap-2.5 text-left transition-all duration-150 ease-out ${
                        isSelected
                          ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                          : 'text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#202026]'
                      }`}
                    >
                      <span
                        className="relative w-6 h-6 rounded-[7px] shrink-0 overflow-hidden flex items-center justify-center text-[10px] font-bold bg-[#111113]"
                        style={{ color: project.accentColor }}
                      >
                        {thumb ? (
                          <img src={thumb} alt="" className="w-full h-full object-cover" />
                        ) : (
                          getInitials(project.name)
                        )}
                      </span>

                      <span
                        className={`flex-1 min-w-0 text-[12.5px] truncate ${
                          isRunning ? 'text-[#3FB984] font-medium' : ''
                        }`}
                      >
                        {project.name}
                      </span>

                      <span className="shrink-0 flex items-center gap-1.5">
                        {hasLiveAgent && (
                          <span
                            title={`Live Agent: ${agentBusy ? 'Running' : 'Idle'}`}
                            aria-label={`Live Agent: ${agentBusy ? 'Running' : 'Idle'}`}
                            className={`w-1.5 h-1.5 rounded-full ${
                              agentBusy ? 'bg-[#C4B5FD] animate-pulse' : 'bg-[#8B74D6]'
                            }`}
                          />
                        )}
                        {hasUnread && (
                          <span
                            title="Updated by agent"
                            aria-label="Updated by agent"
                            className="w-1.5 h-1.5 rounded-full bg-[#E07A38]"
                          />
                        )}
                        {isRunning ? (
                          <span
                            title="Running"
                            className="w-2 h-2 rounded-full bg-[#3FB984]"
                            aria-label="Running"
                          />
                        ) : (
                          renderKindIcon(project)
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom: Add Project + Guide & Version Footer */}
      <div className="pt-2 border-t border-white/[0.055] shrink-0 space-y-1.5">
        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="ld-press relative w-full h-8 px-3 rounded-[9px] bg-[#25252C] hover:bg-[#2E2E37] text-[#EAECEF] text-xs font-medium flex items-center justify-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5 text-[#E07A38]" aria-hidden="true" />
          Add Project
          {suggestionCount > 0 && (
            <span className="ml-1 w-1.5 h-1.5 rounded-full bg-[#E5A93B]" />
          )}
        </button>

        <div className="flex items-center justify-center gap-2 text-[10.5px] font-mono text-[#646975]">
          <button
            type="button"
            onClick={() => setWhatsNewOpen(true)}
            className="hover:text-[#EAECEF] transition-colors"
          >
            v{appVersion} · What’s New
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => openGuide()}
            className="hover:text-[#EA8949] transition-colors inline-flex items-center gap-1"
          >
            Guide
          </button>
        </div>
      </div>
    </aside>
  );
};
