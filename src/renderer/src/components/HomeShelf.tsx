import React, { useMemo } from 'react';
import { ExternalLink, FolderPlus, Plus, Square, Terminal } from 'lucide-react';
import type { ProjectKind } from '@shared/types';
import { useLauncherStore, type SortMode } from '../store/useLauncherStore';
import { STATUS_META } from '../utils/format';
import { OnboardingChecklist } from './OnboardingChecklist';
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
      <div className="p-6 space-y-6">
        <div className="h-7 w-40 rounded-[10px] bg-[#25252C] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-56 rounded-[14px] bg-[#202026] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="p-5 max-w-3xl mx-auto space-y-5">
        <OnboardingChecklist />
        <div className="rounded-[14px] bg-[#202026] p-8 text-center">
          <h1 className="text-xl font-semibold text-[#EAECEF] tracking-tight">
            Your Launchdeck library is empty
          </h1>
          <p className="mt-2 text-sm text-[#9297A3] leading-relaxed">
            Point Launchdeck at a folder where you keep your AI projects to auto-discover dev servers,
            Python scripts, and builds, or add a single project manually.
          </p>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleConnectWatchedFolder()}
              className="w-full sm:w-auto h-10 px-4 rounded-[10px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
              Connect Projects Folder
            </button>

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="w-full sm:w-auto h-10 px-4 rounded-[10px] bg-[#25252C] hover:bg-[#2E2E37] text-[#EAECEF] font-medium text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Single Project
            </button>
          </div>

          {watchedFolders.length > 0 && (
            <p className="mt-4 text-xs text-[#646975]">
              Watching {watchedFolders.length} folder(s), no recognized projects found yet.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="p-5 space-y-6 max-w-[1600px] mx-auto">
      {/* Auto-detecting Getting Started Checklist (collapsible & dismissible) */}
      {sidebarFilter.type === 'all' && <OnboardingChecklist />}

      {/* Running Now Live Strip */}
      {runningProjects.length > 0 && (
        <section aria-label="Running Now" className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#3FB984]" aria-hidden="true" />
            <h2 className="text-xs font-medium text-[#3FB984]">
              Running Now ({runningProjects.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {runningProjects.map((project) => {
              const state = runningStates[project.id];
              const url = state?.detectedUrls[0];
              return (
                <div
                  key={project.id}
                  className="rounded-[12px] bg-[#202026] p-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => selectProject(project.id, 'logs')}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="text-sm font-semibold text-[#EAECEF] truncate">
                      {project.name}
                    </div>
                    <div className="text-xs font-mono text-[#3FB984] truncate mt-0.5">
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
                        className="h-8 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-xs text-[#EAECEF] flex items-center gap-1"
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
                      className="h-8 w-8 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[#9297A3] hover:text-[#EAECEF] flex items-center justify-center"
                    >
                      <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void stopProject(project.id)}
                      title="Stop"
                      aria-label={`Stop ${project.name}`}
                      className="h-8 w-8 rounded-[8px] bg-[#E05252]/15 hover:bg-[#E05252]/25 text-[#E05252] flex items-center justify-center"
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

      {/* Recently Played Shelf (shown once library exceeds 6 projects to avoid duplicating All Projects) */}
      {sidebarFilter.type === 'all' &&
        !searchQuery &&
        kindFilter === 'all' &&
        aiToolFilter === 'all' &&
        projects.length > 6 &&
        recentlyPlayed.length > 0 && (
          <section aria-label="Recently Played" className="space-y-3">
            <h2 className="text-xs font-medium text-[#9297A3]">Recently Used</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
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
            <h1 className="text-lg font-semibold text-[#EAECEF] tracking-tight">{heading}</h1>
            <span className="font-mono text-xs text-[#646975]">{filteredProjects.length}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[10px] bg-[#111113] p-1 text-xs gap-0.5">
              {(
                [
                  ['all', 'All'],
                  ['code', 'Local'],
                  ['executable', 'Binaries'],
                  ['url', 'Hosted']
                ] as Array<['all' | ProjectKind, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setKindFilter(val)}
                  className={`px-2.5 py-1 rounded-[8px] transition-colors ${
                    kindFilter === val
                      ? 'bg-[#25252C] text-[#EAECEF] font-medium'
                      : 'text-[#9297A3] hover:text-[#EAECEF]'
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
                className="h-8 px-2.5 rounded-[10px] bg-[#25252C] text-xs text-[#EAECEF]"
              >
                <option value="all" className="bg-[#19191D]">
                  All AI Tools
                </option>
                {allAiTools.map((tool) => (
                  <option key={tool} value={tool} className="bg-[#19191D]">
                    {tool}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label="Sort projects"
              className="h-8 px-2.5 rounded-[10px] bg-[#25252C] text-xs text-[#EAECEF]"
            >
              <option value="lastPlayed" className="bg-[#19191D]">
                Sort: Recently Used
              </option>
              <option value="playtime" className="bg-[#19191D]">
                Sort: Playtime
              </option>
              <option value="name" className="bg-[#19191D]">
                Sort: Name
              </option>
              <option value="createdAt" className="bg-[#19191D]">
                Sort: Recently Added
              </option>
            </select>
          </div>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="rounded-[14px] bg-[#202026] p-10 text-center">
            <p className="text-sm text-[#EAECEF]">No projects match the active filters.</p>
            <p className="mt-1 text-xs text-[#646975]">
              Try clearing your search or switching back to Home.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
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
