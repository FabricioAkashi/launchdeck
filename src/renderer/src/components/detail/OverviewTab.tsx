import React, { useEffect, useState } from 'react';
import { ArrowUpRight, HelpCircle, Lock, MessageSquare, Pencil, Unlock } from 'lucide-react';
import type { Project } from '@shared/types';
import { useLauncherStore } from '../../store/useLauncherStore';
import { formatRelativeDate } from '../../utils/format';

export const OverviewTab: React.FC<{ project: Project }> = ({ project }) => {
  const {
    refreshProjects,
    setActiveDetailTab,
    conversationsByProject,
    loadProjectConversations,
    selectConversation,
    liveAgentStates,
    openGuide,
    pushToast
  } = useLauncherStore();

  const [editingDesc, setEditingDesc] = useState(false);
  const [description, setDescription] = useState(project.description);
  const [savingDesc, setSavingDesc] = useState(false);

  const recentConversations = (conversationsByProject[project.id] ?? []).slice(0, 4);
  const liveState = liveAgentStates[project.id];

  useEffect(() => {
    setDescription(project.description);
    setEditingDesc(false);
  }, [project.id, project.description]);

  useEffect(() => {
    void loadProjectConversations(project.id);
  }, [project.id, loadProjectConversations]);

  const descLocked = project.lockedFields.includes('description');

  const toggleDescLock = async () => {
    const next = !descLocked;
    await window.launchdeck.toggleProjectFieldLock(project.id, 'description', next);
    await refreshProjects();
    pushToast(
      next ? 'Locked description from agent sync.' : 'Unlocked description for agent sync.',
      'info'
    );
  };

  const saveDescription = async () => {
    setEditingDesc(false);
    const trimmed = description.trim();
    if (trimmed === project.description) return;
    setSavingDesc(true);
    try {
      const lockedFields = Array.from(new Set([...project.lockedFields, 'description' as const]));
      await window.launchdeck.updateProject(project.id, {
        description: trimmed,
        lockedFields
      });
      await refreshProjects();
    } finally {
      setSavingDesc(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Inline Click-to-Edit Description */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-medium text-[#9297A3]">About</h2>
            <button
              type="button"
              onClick={() => void toggleDescLock()}
              title={
                descLocked
                  ? 'Locked (click to unlock for agent sync)'
                  : 'Unlocked for agent sync (click to lock)'
              }
              aria-label="Toggle description lock"
              className="text-[#646975] hover:text-[#EAECEF] p-0.5 rounded"
            >
              {descLocked ? (
                <Lock className="w-3 h-3 text-[#E5A93B]" aria-hidden="true" />
              ) : (
                <Unlock className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => openGuide('manifests')}
              title="How field locks & .launchdeck.json sync work"
              aria-label="How field locks and manifest sync work"
              className="text-[#646975] hover:text-[#EA8949] p-0.5 rounded transition-colors"
            >
              <HelpCircle className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {project.lastAgentSyncAt && (
              <span className="text-[11px] font-mono text-[#646975]">
                Synced {formatRelativeDate(project.lastAgentSyncAt)}
              </span>
            )}
            {savingDesc && <span className="text-[11px] text-[#E07A38]">Saving...</span>}
          </div>
        </div>

        {editingDesc ? (
          <div className="space-y-2">
            <textarea
              autoFocus
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => void saveDescription()}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  void saveDescription();
                } else if (e.key === 'Escape') {
                  setDescription(project.description);
                  setEditingDesc(false);
                }
              }}
              placeholder="Write what this project does..."
              className="w-full rounded-[12px] bg-[#25252C] p-3.5 text-sm text-[#EAECEF] placeholder:text-[#646975] leading-relaxed resize-y"
            />
            <div className="text-[11px] text-[#646975]">
              Click outside or press Ctrl+Enter to save · Esc to cancel
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingDesc(true)}
            className="group w-full text-left rounded-[12px] hover:bg-[#202026] px-3 py-2.5 -mx-3 transition-colors flex items-start justify-between gap-3"
          >
            {project.description ? (
              <p className="text-[14px] text-[#D3D7E0] leading-relaxed whitespace-pre-wrap">
                {project.description}
              </p>
            ) : (
              <p className="text-sm text-[#646975]">
                Click to add a project description or let an AI agent sync it automatically...
              </p>
            )}
            <Pencil
              className="w-3.5 h-3.5 text-[#646975] opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-1"
              aria-hidden="true"
            />
          </button>
        )}
      </section>

      {/* Recent Conversations */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-[#9297A3]">Recent Conversations</h2>
          <button
            type="button"
            onClick={() => setActiveDetailTab('chat')}
            className="text-xs text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1 transition-colors"
          >
            Open Chat
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {recentConversations.length === 0 ? (
          <div className="rounded-[12px] bg-[#202026] px-4 py-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs text-[#9297A3]">
              <MessageSquare className="w-4 h-4 text-[#646975] shrink-0" aria-hidden="true" />
              <span>
                No conversations yet. Send a message below or open the Chat tab.
              </span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {recentConversations.map((conv) => {
              const isWarmHere = liveState?.sessionActive && liveState.threadId === conv.id;
              const isStreamingHere =
                isWarmHere &&
                (liveState?.status === 'starting' || liveState?.status === 'streaming');
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    void selectConversation(project.id, conv.id);
                    setActiveDetailTab('chat');
                  }}
                  className="rounded-[12px] bg-[#202026] hover:bg-[#25252C] p-3.5 text-left transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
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
                      <span className="text-[10px] font-mono text-[#9297A3]">
                        {isStreamingHere ? 'Streaming' : isWarmHere ? 'Warm' : conv.messageCount ? `${conv.messageCount} msg` : 'New'}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-[#646975]">
                      {formatRelativeDate(conv.updatedAt)}
                    </span>
                  </div>
                  <div className="text-[13px] font-medium text-[#EAECEF] truncate">
                    {conv.title}
                  </div>
                  {conv.lastMessagePreview && (
                    <p className="text-xs text-[#9297A3] line-clamp-2">{conv.lastMessagePreview}</p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
