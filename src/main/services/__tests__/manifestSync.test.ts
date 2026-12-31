import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn()
  }
}));

import { AssetStore } from '../assetStore';
import { LaunchdeckDatabase } from '../database';
import { ManifestSyncService, resolveSafeProjectMediaPath } from '../manifestSync';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ld-man-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ManifestSyncService', () => {
  it('blocks path traversal for relative media paths', () => {
    const root = makeTempDir('root');
    expect(resolveSafeProjectMediaPath(root, 'assets/thumb.png')).toBe(
      path.resolve(root, 'assets/thumb.png')
    );
    expect(resolveSafeProjectMediaPath(root, '../../secret.png')).toBeNull();
    expect(resolveSafeProjectMediaPath(root, 'C:\\Windows\\win.ini')).toBeNull();
  });

  it('syncs valid .launchdeck.json, copies relative thumbnail, respects lockedFields, and skips unchanged hashes', async () => {
    const dataDir = makeTempDir('data');
    const projectDir = makeTempDir('proj');
    const secretFile = path.join(path.dirname(projectDir), 'secret.png');
    fs.writeFileSync(secretFile, Buffer.from([137, 80, 78, 71]));

    fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'assets', 'cover.png'), Buffer.from([137, 80, 78, 71, 13, 10]));

    const db = await LaunchdeckDatabase.open(path.join(dataDir, 'launchdeck.db'));
    const assets = new AssetStore(dataDir);
    const onChanged = vi.fn();
    const syncService = new ManifestSyncService(db, assets, onChanged);

    const project = db.createProject({
      name: 'User Custom Name',
      kind: 'code',
      rootPath: projectDir,
      description: 'Old desc',
      lockedFields: ['name'] // User locked the name field!
    });

    const manifestPath = path.join(projectDir, '.launchdeck.json');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        name: 'Agent Attempted Rename',
        description: 'Updated by Antigravity agent',
        status: 'shipped',
        url: 'https://demo.vercel.app',
        thumbnail: 'assets/cover.png',
        hero: '../../secret.png', // Should be rejected by traversal guard
        techStack: ['React', 'Electron'],
        sessionNote: {
          title: 'Milestone 1',
          content: 'Shipped v1 UI and tests.'
        }
      })
    );

    const res1 = await syncService.syncFile(manifestPath);
    expect(res1.synced).toBe(true);
    expect(res1.skippedLockedFields).toContain('name');
    expect(res1.appliedFields).toEqual(expect.arrayContaining(['description', 'status', 'url', 'coverImage', 'techStack']));

    const updated = db.getProject(project.id)!;
    expect(updated.name).toBe('User Custom Name'); // Protected!
    expect(updated.description).toBe('Updated by Antigravity agent');
    expect(updated.status).toBe('shipped');
    expect(updated.coverImage).toBeTruthy();
    expect(fs.existsSync(path.join(assets.getCoversDir(), updated.coverImage!))).toBe(true);
    expect(updated.heroImage).toBeNull(); // Traversal hero was rejected!
    expect(updated.lastAgentSyncAt).toBeTruthy();

    const prompts = db.listPrompts(project.id);
    expect(prompts).toHaveLength(1);
    expect(prompts[0].source).toBe('agent');
    expect(prompts[0].title).toBe('Milestone 1');

    // Second sync with identical file skips via SHA-256 hash
    const res2 = await syncService.syncFile(manifestPath);
    expect(res2.synced).toBe(false);
    expect(res2.skippedReason).toBe('unchanged_hash');

    // Invalid JSON/schema fails safely without corrupting DB
    fs.writeFileSync(manifestPath, JSON.stringify({ status: 'not-a-valid-status', unknownKey: 123 }));
    const res3 = await syncService.syncFile(manifestPath);
    expect(res3.synced).toBe(false);
    expect(res3.skippedReason).toBe('schema_validation_failed');

    fs.rmSync(secretFile, { force: true });
    db.close();
  });
});
