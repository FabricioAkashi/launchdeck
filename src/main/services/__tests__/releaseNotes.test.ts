import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LaunchdeckDatabase } from '../database';
import { normalizeReleaseNotes, ReleaseNotesService } from '../releaseNotes';

const dirs: string[] = [];
const dbs: LaunchdeckDatabase[] = [];
async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-release-notes-'));
  dirs.push(dir);
  const db = await LaunchdeckDatabase.open(path.join(dir, 'launchdeck.db'));
  dbs.push(db);
  return db;
}

afterEach(() => {
  vi.unstubAllGlobals();
  while (dbs.length) dbs.pop()!.close();
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('ReleaseNotesService', () => {
  it('normalizes public releases and ignores drafts or foreign URLs', () => {
    expect(normalizeReleaseNotes([
      { tag_name: 'v0.3.0', name: 'Live Agent Bridge', body: '- New session', published_at: '2027-01-01T00:00:00Z', html_url: 'https://github.com/FabricioAkashi/launchdeck/releases/tag/v0.3.0' },
      { tag_name: 'v0.3.1', draft: true, html_url: 'https://github.com/FabricioAkashi/launchdeck/releases/tag/v0.3.1' },
      { tag_name: 'v1.0.0', html_url: 'https://example.com/release' }
    ])).toEqual([{ version: 'v0.3.0', name: 'Live Agent Bridge', body: '- New session', publishedAt: '2027-01-01T00:00:00Z', htmlUrl: 'https://github.com/FabricioAkashi/launchdeck/releases/tag/v0.3.0' }]);
  });

  it('caches fetched history, falls back offline, and persists the seen version', async () => {
    const db = await setup();
    const releases = [{ tag_name: 'v0.3.0', name: 'Live Agent Bridge', body: 'What changed', published_at: '2027-01-01T00:00:00Z', html_url: 'https://github.com/FabricioAkashi/launchdeck/releases/tag/v0.3.0' }];
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => releases });
    vi.stubGlobal('fetch', fetchMock);
    const service = new ReleaseNotesService({ db, getVersion: () => '0.3.0' });
    const fetched = await service.getHistory(true);
    expect(fetched[0].version).toBe('v0.3.0');
    expect(db.getSettings().cachedReleases).toEqual(fetched);
    await service.markSeen('v0.3.0');
    expect(db.getSettings().lastSeenReleaseVersion).toBe('v0.3.0');

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await service.getHistory(true)).toEqual(fetched);
  });

  it('provides a version-specific fallback on first launch while offline', async () => {
    const db = await setup();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const service = new ReleaseNotesService({ db, getVersion: () => '0.3.0' });
    await expect(service.getHistory(true)).resolves.toMatchObject([{ version: 'v0.3.0', name: 'Launchdeck v0.3.0' }]);
  });
});
