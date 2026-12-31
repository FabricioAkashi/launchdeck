import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAnsiSegments } from '../../../shared/ansi';

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn()
  }
}));

import { AssetStore } from '../assetStore';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('AssetStore path traversal guard', () => {
  it('sanitizes nested paths and blocks directory escape attempts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-asset-'));
    tempDirs.push(dir);
    const store = new AssetStore(dir);
    const coversDir = store.getCoversDir();

    const normal = store.resolveSafeAssetPath('cover-123.png');
    expect(normal).toBe(path.join(coversDir, 'cover-123.png'));

    // Traversal attempts collapse via basename and stay strictly inside coversDir
    const traversal = store.resolveSafeAssetPath('../../Windows/win.ini');
    expect(traversal).toBe(path.join(coversDir, 'win.ini'));
    expect(traversal?.startsWith(coversDir)).toBe(true);

    expect(store.resolveSafeAssetPath('..')).toBeNull();
    expect(store.resolveSafeAssetPath('.')).toBeNull();
    expect(store.resolveSafeAssetPath('%E0%A4%A')).toBeNull();
  });
});

describe('parseAnsiSegments', () => {
  it('parses SGR foreground colors and resets cleanly', () => {
    const segs = parseAnsiSegments('\x1b[32mREADY\x1b[0m on \x1b[1;36mhttp://localhost:5173\x1b[0m');
    expect(segs).toEqual([
      { text: 'READY', color: '#34d399', bold: false, dim: false },
      { text: ' on ', color: undefined, bold: false, dim: false },
      { text: 'http://localhost:5173', color: '#22d3ee', bold: true, dim: false }
    ]);
  });
});
