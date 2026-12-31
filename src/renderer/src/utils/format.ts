import type { ProjectKind, ProjectStatus, PromptEntryType } from '@shared/types';

export function assetUrl(filename: string | null | undefined): string | null {
  if (!filename) return null;
  if (filename.startsWith('http://') || filename.startsWith('https://') || filename.startsWith('data:')) {
    return filename;
  }
  return `launchdeck-asset://covers/${encodeURIComponent(filename)}`;
}

export function formatPlaytime(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds < 60) {
    if (!totalSeconds || totalSeconds <= 0) return '0 mins';
    return '< 1 min';
  }
  const mins = Math.floor(totalSeconds / 60);
  if (mins < 60) {
    return `${mins} ${mins === 1 ? 'min' : 'mins'}`;
  }
  const hours = totalSeconds / 3600;
  return `${hours.toFixed(1)} hrs`;
}

export function formatRelativeDate(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never';
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const STATUS_META: Record<
  ProjectStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  idea: {
    label: 'Idea',
    bg: 'bg-slate-800/80',
    text: 'text-slate-300',
    border: 'border-slate-700'
  },
  prototype: {
    label: 'Prototype',
    bg: 'bg-sky-950/70',
    text: 'text-sky-300',
    border: 'border-sky-800/70'
  },
  wip: {
    label: 'WIP',
    bg: 'bg-amber-950/70',
    text: 'text-amber-300',
    border: 'border-amber-800/70'
  },
  shipped: {
    label: 'Shipped',
    bg: 'bg-emerald-950/70',
    text: 'text-emerald-300',
    border: 'border-emerald-800/70'
  },
  archived: {
    label: 'Archived',
    bg: 'bg-zinc-900/90',
    text: 'text-zinc-400',
    border: 'border-zinc-700/80'
  }
};

export const KIND_LABEL: Record<ProjectKind, string> = {
  code: 'Local App',
  executable: 'Binary / Game',
  url: 'Hosted URL'
};

export const PROMPT_TYPE_META: Record<
  PromptEntryType,
  { label: string; badgeClass: string }
> = {
  prompt: { label: 'Prompt', badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-800/70' },
  spec: { label: 'Spec', badgeClass: 'bg-sky-950/80 text-sky-300 border-sky-800/70' },
  chat_link: { label: 'Chat Link', badgeClass: 'bg-violet-950/80 text-violet-300 border-violet-800/70' },
  idea: { label: 'Idea', badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-800/70' }
};
