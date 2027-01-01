import type { ReleaseNoteItem } from '../../shared/types';
import type { LaunchdeckDatabase } from './database';

const RELEASES_URL = 'https://api.github.com/repos/FabricioAkashi/launchdeck/releases?per_page=15';
const REQUEST_TIMEOUT_MS = 5_000;

interface ReleaseNotesDependencies {
  db: LaunchdeckDatabase;
  getVersion: () => string;
}

export function normalizeReleaseNotes(raw: unknown): ReleaseNoteItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value): ReleaseNoteItem[] => {
    if (!value || typeof value !== 'object') return [];
    const release = value as Record<string, unknown>;
    if (release.draft || typeof release.tag_name !== 'string') return [];
    const htmlUrl = typeof release.html_url === 'string' ? release.html_url : '';
    if (!/^https:\/\/github\.com\/FabricioAkashi\/launchdeck\/releases\//i.test(htmlUrl)) return [];
    return [{
      version: release.tag_name,
      name: typeof release.name === 'string' && release.name ? release.name : release.tag_name,
      body: typeof release.body === 'string' ? release.body : '',
      publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
      htmlUrl
    }];
  });
}

export class ReleaseNotesService {
  private readonly deps: ReleaseNotesDependencies;

  constructor(deps: ReleaseNotesDependencies) {
    this.deps = deps;
  }

  async getHistory(refresh = false): Promise<ReleaseNoteItem[]> {
    const cached = this.deps.db.getSettings().cachedReleases;
    if (!refresh && cached.length) return cached;
    try {
      const response = await fetch(RELEASES_URL, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Launchdeck' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      if (!response.ok) throw new Error(`GitHub returned ${response.status}.`);
      const releases = normalizeReleaseNotes(await response.json());
      if (releases.length) {
        this.deps.db.updateSettings({ cachedReleases: releases });
        return releases;
      }
    } catch {
      // The cached list is the offline fallback.
    }
    if (cached.length) return cached;
    const version = this.deps.getVersion();
    return [{ version: `v${version}`, name: `Launchdeck v${version}`, body: 'Release notes are unavailable while offline.', publishedAt: '', htmlUrl: 'https://github.com/FabricioAkashi/launchdeck/releases' }];
  }

  async markSeen(version: string): Promise<void> {
    this.deps.db.updateSettings({ lastSeenReleaseVersion: version });
  }
}
