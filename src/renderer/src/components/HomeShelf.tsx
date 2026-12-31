import React, { useMemo } from 'react';
import { ExternalLink, FolderPlus, Plus, Square, Terminal } from 'lucide-react';
import type { ProjectKind } from '@shared/types';
import { useLauncherStore, type SortMode } from '../store/useLauncherStore';
import { STATUS_META } from '../utils/format';
import { ProjectCard } from './ProjectCard';

export const HomeShelf: React.FC = () => {
  const {
    loading,
    projects,
    collections,
    watchedFolders,
    runningStates,
    sidebarFilter,
    searchQuery,
    kindFilter,
    setKindFilter,
    aiToolFilter,
    setAiToolFilter,
    sortMode,
    setSortMode,
    selectProject,
    launchProject,
    stopProject,
    toggleFavorite,
    setAddModalOpen,
    refreshWatchedFolders,
    refreshProjects,
    pushToast
  } = useLauncherStore();

  const runningProjects = useMemo(
    () => projects.filter((p) => Boolean(runningStates[p.id])),
    [projects, runningStates]
  );

  const allAiTools = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      for (const tool of p.aiTools) set.add(tool);
    }
    return Array.from(set).sort();
  }, [projects]);

  const recentlyPlayed = useMemo(() => {
    return projects
      .filter((p) => p.lastPlayedAt !== null)
      .sort((a, b) => (b.lastPlayedAt ?? '').localeCompare(a.lastPlayedAt ?? ''))
      .slice(0, 4);
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (sidebarFilter.type === 'favorites' && !p.favorite) return false;
      if (sidebarFilter.type === 'running' && !runningStates[p.id]) return false;
      if (sidebarFilter.type === 'status' && p.status !== sidebarFilter.status) return false;
      if (sidebarFilter.type === 'collection') {
        const col = collections.find((c) => c.id === sidebarFilter.collectionId);
        if (!col || !col.projectIds.includes(p.id)) return false;
      }
      if (kindFilter !== 'all' && p.kind !== kindFilter) return false;
      if (aiToolFilter !== 'all' && !p.aiTools.includes(aiToolFilter)) return false;
      if (q) {
        const hay = `${p.name} ${p.description} ${p.techStack.join(' ')} ${p.aiTools.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortMode === 'name') return a.name.localeCompare(b.name);
      if (sortMode === 'playtime') return b.totalPlaySeconds - a.totalPlaySeconds;
      if (sortMode === 'createdAt') return b.createdAt.localeCompare(a.createdAt);
      const aTime = a.lastPlayedAt ?? a.updatedAt;
      const bTime = b.lastPlayedAt ?? b.updatedAt;
      return bTime.localeCompare(aTime);
    });
  }, [projects, collections, runningStates, sidebarFilter, searchQuery, kindFilter, aiToolFilter, sortMode]);

  const heading = useMemo(() => {
    if (sidebarFilter.type === 'favorites') return 'Favorites';
    if (sidebarFilter.type === 'running') return 'Running Now';
    if (sidebarFilter.type === 'status') return `${STATUS_META[sidebarFilter.status].label} Projects`;
    if (sidebarFilter.type === 'collection') {
      return collections.find((c) => c.id === sidebarFilter.collectionId)?.name ?? 'Collection';
    }
    return 'All Projects';
  }, [sidebarFilter, collections]);

  const handleConnectWatchedFolder = async () => {
    const picked = await window.launchdeck.pickFolder();
    if (!picked) return;
    const { addedCount } = await window.launchdeck.addWatchedFolder(picked);
    await Promise.all([refreshWatchedFolders(), refreshProjects()]);
    pushToast(
      `Watching folder. Discovered ${addedCount} ${addedCount === 1 ? 'project' : 'projects'}.`,
      'success'
    );
  };

  if (loading) {
    return (
      <div className="p-8 space-y-6">
        <div className="h-7 w-44 rounded bg-[#161C26] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-56 rounded-lg bg-[#161C26] border border-[#242E3F] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  // Honest first-run empty state
  if (projects.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="max-w-lg w-full rounded-xl bg-[#10141B] border border-[#242E3F] p-8 text-center">
          <h1 className="text-xl font-semibold text-slate-100 tracking-tight">
            Your Launchdeck library is empty
          </h1>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Point Launchdeck at a folder where you keep your AI projects (like your Projetos folder)
            to auto-discover dev servers, Python scripts, and builds, or add a single project manually.
          </p>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void handleConnectWatchedFolder()}
              className="w-full sm:w-auto h-10 px-4 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#04130D] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
              Connect Projects Folder
            </button>

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="w-full sm:w-auto h-10 px-4 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-slate-100 font-medium text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Single Project
            </button>
          </div>

          {watchedFolders.length > 0 && (
            <p className="mt-4 text-xs text-slate-500">
              Watching {watchedFolders.length} folder(s), no recognized projects found yet.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-7 max-w-[1600px] mx-auto">
      {/* Running Now Live Strip */}
      {runningProjects.length > 0 && (
        <section aria-label="Running Now" className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
              Running Now ({runningProjects.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {runningProjects.map((project) => {
              const state = runningStates[project.id];
              const url = state?.detectedUrls[0];
              return (
                <div
                  key={project.id}
                  className="rounded-lg bg-[#10141B] border border-emerald-500/40 p-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => selectProject(project.id, 'logs')}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {project.name}
                    </div>
                    <div className="text-xs font-mono text-emerald-400/90 truncate mt-0.5">
                      {url ?? `${state?.processes.length ?? 1} process active`}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {url && (
                      <button
                        type="button"
                        onClick={() => void window.launchdeck.openUrl(url)}
                        title={`Open ${url}`}
                        aria-label={`Open ${project.name} in browser`}
                        className="h-8 px-2.5 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-xs text-slate-200 flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        Open
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => selectProject(project.id, 'logs')}
                      title="View Console Logs"
                      aria-label={`View logs for ${project.name}`}
                      className="h-8 w-8 rounded-md bg-[#161C26] hover:bg-[#1C2431] border border-[#242E3F] text-slate-300 flex items-center justify-center"
                    >
                      <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void stopProject(project.id)}
                      title="Stop"
                      aria-label={`Stop ${project.name}`}
                      className="h-8 w-8 rounded-md bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-400 flex items-center justify-center"
                    >
                      <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recently Played Shelf (only on unfiltered All view when history exists) */}
      {sidebarFilter.type === 'all' &&
        !searchQuery &&
        kindFilter === 'all' &&
        aiToolFilter === 'all' &&
        recentlyPlayed.length > 0 && (
          <section aria-label="Recently Played" className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recently Played
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {recentlyPlayed.map((project) => (
                <ProjectCard
                  key={`recent-${project.id}`}
                  project={project}
                  runningState={runningStates[project.id]}
                  onSelect={() => selectProject(project.id)}
                  onLaunch={() => void launchProject(project.id)}
                  onStop={() => void stopProject(project.id)}
                  onToggleFavorite={() => void toggleFavorite(project)}
                />
              ))}
            </div>
          </section>
        )}

      {/* Main Library Section */}
      <section aria-label={heading} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-lg font-semibold text-slate-100 tracking-tight">{heading}</h1>
            <span className="font-mono text-xs text-slate-500">{filteredProjects.length}</span>
          </div>

          {/* Filter & Sort Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md bg-[#10141B] border border-[#242E3F] p-0.5 text-xs">
              {(
                [
                  ['all', 'All'],
                  ['code', 'Local Apps'],
                  ['executable', 'Binaries'],
                  ['url', 'Hosted']
                ] as Array<['all' | ProjectKind, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setKindFilter(val)}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    kindFilter === val
                      ? 'bg-[#1C2431] text-slate-100 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {allAiTools.length > 0 && (
              <select
                value={aiToolFilter}
                onChange={(e) => setAiToolFilter(e.target.value)}
                aria-label="Filter by AI tool"
                className="h-8 px-2.5 rounded-md bg-[#10141B] border border-[#242E3F] text-xs text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="all">All AI Tools</option>
                {allAiTools.map((tool) => (
                  <option key={tool} value={tool}>
                    {tool}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label="Sort projects"
              className="h-8 px-2.5 rounded-md bg-[#10141B] border border-[#242E3F] text-xs text-slate-200 outline-none focus:border-emerald-500"
            >
              <option value="lastPlayed">Sort: Last Played</option>
              <option value="playtime">Sort: Playtime</option>
              <option value="name">Sort: Name</option>
              <option value="createdAt">Sort: Recently Added</option>
            </select>
          </div>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="rounded-lg bg-[#10141B] border border-[#242E3F] p-10 text-center">
            <p className="text-sm text-slate-300">No projects match the active filters.</p>
            <p className="mt-1 text-xs text-slate-500">
              Try clearing your search or switching back to All Projects.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredProjects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                runningState={runningStates[project.id]}
                onSelect={() => selectProject(project.id)}
                onLaunch={() => void launchProject(project.id)}
                onStop={() => void stopProject(project.id)}
                onToggleFavorite={() => void toggleFavorite(project)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
