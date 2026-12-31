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
    bg: 'bg-[#25252C]',
    text: 'text-[#9297A3]',
    border: 'border-transparent'
  },
  prototype: {
    label: 'Prototype',
    bg: 'bg-[#1D2833]',
    text: 'text-[#7CC4FA]',
    border: 'border-transparent'
  },
  wip: {
    label: 'WIP',
    bg: 'bg-[#2E261A]',
    text: 'text-[#E5A93B]',
    border: 'border-transparent'
  },
  shipped: {
    label: 'Shipped',
    bg: 'bg-[#192C25]',
    text: 'text-[#3FB984]',
    border: 'border-transparent'
  },
  archived: {
    label: 'Archived',
    bg: 'bg-[#222227]',
    text: 'text-[#646975]',
    border: 'border-transparent'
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
  prompt: { label: 'Prompt', badgeClass: 'bg-[#E07A38]/16 text-[#EA8949]' },
  spec: { label: 'Spec', badgeClass: 'bg-[#25252C] text-[#EAECEF]' },
  chat_link: { label: 'Chat Link', badgeClass: 'bg-[#272235] text-[#C4B5FD]' },
  idea: { label: 'Idea', badgeClass: 'bg-[#2E261A] text-[#E5A93B]' }
};
