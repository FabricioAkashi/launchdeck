import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetStore } from '../assetStore';
import { LaunchdeckDatabase } from '../database';
import { FolderScanner } from '../scanner';

const tempDirs: string[] = [];
function tempDir() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-scan-')); tempDirs.push(dir); return dir; }
afterEach(() => { while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true }); });

describe('FolderScanner suggestions', () => {
  it('lists projects without importing them, persists dismissals, and adds a suggestion once', async () => {
    const base = tempDir();
    const watched = path.join(base, 'watched');
    const projectPath = path.join(watched, 'demo');
    fs.mkdirSync(projectPath, { recursive: true });
    fs.writeFileSync(path.join(projectPath, 'package.json'), JSON.stringify({ name: 'demo', scripts: { dev: 'vite' } }));
    const db = await LaunchdeckDatabase.open(path.join(base, 'launchdeck.db'));
    const assets = new AssetStore(path.join(base, 'assets'));
    db.addWatchedFolder(watched);
    const scanner = new FolderScanner(db, assets, () => {});

    const suggestions = scanner.getSuggestions();
    expect(suggestions).toHaveLength(1);
    expect(db.listProjects(true)).toHaveLength(0);
    scanner.dismissSuggestion(suggestions[0].rootPath, true);
    expect(scanner.getSuggestions()).toHaveLength(0);
    expect(scanner.getSuggestions(true)[0].dismissed).toBe(true);
    scanner.dismissSuggestion(suggestions[0].rootPath, false);
    const project = scanner.addSuggestion(suggestions[0].rootPath);
    expect(project.name).toBe('Demo');
    expect(scanner.getSuggestions()).toHaveLength(0);
    expect(db.listPrompts(project.id)).toHaveLength(0);
    db.close();
  });
});
