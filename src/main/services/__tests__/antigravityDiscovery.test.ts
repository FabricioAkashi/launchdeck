import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn()
  }
}));

import {
  AntigravityDiscoveryService,
  decodeFileUriToPath,
  discoverAntigravityWorkspacePaths
} from '../antigravityDiscovery';
import { AssetStore } from '../assetStore';
import { LaunchdeckDatabase } from '../database';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ld-agy-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('antigravityDiscovery', () => {
  it('decodes Windows file:/// URIs cleanly', () => {
    expect(decodeFileUriToPath('file:///c%3A/dev/launchdeck')).toBe(path.resolve('c:/dev/launchdeck'));
    expect(decodeFileUriToPath('file:///C:/Users/Test%20User/my-app')).toBe(
      path.resolve('C:/Users/Test User/my-app')
    );
    expect(decodeFileUriToPath('not-a-uri')).toBeNull();
  });

  it('discovers workspaces from storage.json and workspace.json, skipping missing dirs and deduplicating', async () => {
    const fakeAppData = makeTempDir('appdata');
    const storageDir = path.join(fakeAppData, 'Antigravity', 'User', 'globalStorage');
    const wsDir = path.join(fakeAppData, 'Antigravity', 'User', 'workspaceStorage', 'abc123');
    fs.mkdirSync(storageDir, { recursive: true });
    fs.mkdirSync(wsDir, { recursive: true });

    // Create a real project folder OUTSIDE os.tmpdir()? Use a dedicated sibling under C:\dev\launchdeck\out-test-fixture or mock-free subdir?
    // Since temp filter skips os.tmpdir(), we test decode + non-temp real dir (C:\dev\launchdeck itself!)
    const realProjectDir = path.resolve('C:\\dev\\launchdeck');
    const realUri = pathToFileURL(realProjectDir).toString().replace(/^file:\/\/\/([A-Za-z]):/, (_, d: string) => `file:///${d.toLowerCase()}%3A`);
    const missingUri = 'file:///c%3A/this-folder-definitely-does-not-exist-987654';

    fs.writeFileSync(
      path.join(storageDir, 'storage.json'),
      JSON.stringify({
        openedPathsList: {
          entries: [{ folderUri: realUri }, { folderUri: missingUri }]
        }
      })
    );

    // Duplicate same project in workspaceStorage
    fs.writeFileSync(
      path.join(wsDir, 'workspace.json'),
      JSON.stringify({
        folder: pathToFileURL(realProjectDir).toString()
      })
    );

    const discovered = discoverAntigravityWorkspacePaths(fakeAppData);
    expect(discovered).toHaveLength(1);
    expect(discovered[0].toLowerCase()).toBe(realProjectDir.toLowerCase());

    const dataDir = makeTempDir('dbdata');
    const db = await LaunchdeckDatabase.open(path.join(dataDir, 'launchdeck.db'));
    const assets = new AssetStore(dataDir);
    const service = new AntigravityDiscoveryService(db, assets, fakeAppData);

    const firstScan = service.scan();
    expect(firstScan.discoveredCount).toBe(1);
    const projects = db.listProjects(true);
    expect(projects).toHaveLength(1);
    expect(projects[0].discoveredFrom).toBe('antigravity');
    expect(projects[0].aiTools).toContain('Antigravity');

    // Second scan should deduplicate and import 0
    const secondScan = service.scan();
    expect(secondScan.discoveredCount).toBe(0);

    db.close();
  });
});
