import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetStore } from '../assetStore';
import { LaunchdeckDatabase } from '../database';
import { detectProjectInFolder, isLikelyProjectFolder } from '../detector';
import { FolderScanner } from '../scanner';
import { canonicalizePath } from '../../utils/canonicalize';

const tempDirs: string[] = [];
function tempDir() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ld-scan-')));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('FolderScanner recursive multi-root suggestions', () => {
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

  it('detects depth-0 watched project roots and stops descending into monorepo sub-packages', async () => {
    const base = tempDir();
    const monoRoot = path.join(base, 'monorepo-app');
    const nestedPkg = path.join(monoRoot, 'packages', 'sub-app');
    fs.mkdirSync(nestedPkg, { recursive: true });
    fs.writeFileSync(path.join(monoRoot, 'package.json'), JSON.stringify({ name: 'monorepo-app' }));
    fs.writeFileSync(path.join(nestedPkg, 'package.json'), JSON.stringify({ name: 'sub-app' }));

    const db = await LaunchdeckDatabase.open(path.join(base, 'launchdeck.db'));
    const assets = new AssetStore(path.join(base, 'assets'));
    db.addWatchedFolder(monoRoot);
    const scanner = new FolderScanner(db, assets, () => {});

    const suggestions = scanner.getSuggestions();
    expect(suggestions).toHaveLength(1);
    expect(canonicalizePath(suggestions[0].rootPath)).toBe(canonicalizePath(monoRoot));
    db.close();
  });

  it('discovers nested depth-2 and depth-3 projects, skips depth-4 and ignored dirs, and deduplicates overlapping roots', async () => {
    const base = tempDir();
    const root = path.join(base, 'Desktop');
    const depth2 = path.join(root, 'Games', 'RojoGame');
    const depth3 = path.join(root, 'Client', '2027', 'CSharpTool');
    const depth4 = path.join(root, 'Too', 'Deep', 'Folder', 'HiddenApp');
    const ignored = path.join(root, 'node_modules', 'FakePkg');
    const ignoredTarget = path.join(root, 'target', 'DebugApp');

    for (const p of [depth2, depth3, depth4, ignored, ignoredTarget]) {
      fs.mkdirSync(p, { recursive: true });
    }
    fs.writeFileSync(path.join(depth2, 'default.project.json'), '{}');
    fs.writeFileSync(path.join(depth3, 'Tool.csproj'), '<Project />');
    fs.writeFileSync(path.join(depth4, 'package.json'), '{}');
    fs.writeFileSync(path.join(ignored, 'package.json'), '{}');
    fs.writeFileSync(path.join(ignoredTarget, 'Cargo.toml'), '[package]');

    const db = await LaunchdeckDatabase.open(path.join(base, 'launchdeck.db'));
    const assets = new AssetStore(path.join(base, 'assets'));
    // Add overlapping watched roots (Desktop AND Desktop/Games)
    db.addWatchedFolder(root);
    db.addWatchedFolder(path.join(root, 'Games'));

    const scanner = new FolderScanner(db, assets, () => {});
    const suggestions = scanner.getSuggestions();
    const paths = suggestions.map((s) => canonicalizePath(s.rootPath)).sort();

    expect(paths).toEqual(
      [canonicalizePath(depth2), canonicalizePath(depth3)].sort()
    );
    expect(suggestions.find((s) => s.rootPath.toLowerCase().includes('rojogame'))?.detectedStack).toContain('Roblox / Rojo');
    expect(suggestions.find((s) => s.rootPath.toLowerCase().includes('csharptool'))?.detectedStack).toContain('C#');
    db.close();
  });

  it('continues scanning sibling folders when one directory throws EACCES or ENOENT', async () => {
    const base = tempDir();
    const watched = path.join(base, 'OneDriveRoot');
    const lockedDir = path.join(watched, 'LockedStub');
    const goodDir = path.join(watched, 'HealthyApp');
    fs.mkdirSync(lockedDir, { recursive: true });
    fs.mkdirSync(goodDir, { recursive: true });
    fs.writeFileSync(path.join(goodDir, '.launchdeck.json'), JSON.stringify({ name: 'HealthyApp' }));

    const realReaddir = fs.readdirSync.bind(fs);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lockedKey = canonicalizePath(lockedDir);
    vi.spyOn(fs, 'readdirSync').mockImplementation(((target: fs.PathLike, options?: any) => {
      if (canonicalizePath(String(target)) === lockedKey) {
        const err = new Error('EACCES: permission denied') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      }
      return realReaddir(target, options);
    }) as typeof fs.readdirSync);

    const db = await LaunchdeckDatabase.open(path.join(base, 'launchdeck.db'));
    const assets = new AssetStore(path.join(base, 'assets'));
    db.addWatchedFolder(watched);
    const scanner = new FolderScanner(db, assets, () => {});

    const suggestions = scanner.getSuggestions();
    expect(suggestions).toHaveLength(1);
    expect(canonicalizePath(suggestions[0].rootPath)).toBe(canonicalizePath(goodDir));
    expect(warnSpy).toHaveBeenCalled();
    db.close();
  });

  it('detects Unity (ProjectSettings + Assets), C# (.sln/.csproj), Rojo, Rust, Go, and .launchdeck.json markers', () => {
    const base = tempDir();
    const unityDir = path.join(base, 'UnityApp');
    fs.mkdirSync(path.join(unityDir, 'ProjectSettings'), { recursive: true });
    fs.mkdirSync(path.join(unityDir, 'Assets'), { recursive: true });

    const slnDir = path.join(base, 'DotNetApp');
    fs.mkdirSync(slnDir, { recursive: true });
    fs.writeFileSync(path.join(slnDir, 'App.sln'), '');

    const rustDir = path.join(base, 'RustApp');
    fs.mkdirSync(rustDir, { recursive: true });
    fs.writeFileSync(path.join(rustDir, 'Cargo.toml'), '[package]');

    const goDir = path.join(base, 'GoApp');
    fs.mkdirSync(goDir, { recursive: true });
    fs.writeFileSync(path.join(goDir, 'go.mod'), 'module example');

    expect(isLikelyProjectFolder(unityDir)).toBe(true);
    expect(detectProjectInFolder(unityDir).techStack).toContain('Unity');
    expect(isLikelyProjectFolder(slnDir)).toBe(true);
    expect(detectProjectInFolder(slnDir).techStack).toContain('C#');
    expect(isLikelyProjectFolder(rustDir)).toBe(true);
    expect(detectProjectInFolder(rustDir).techStack).toContain('Rust');
    expect(isLikelyProjectFolder(goDir)).toBe(true);
    expect(detectProjectInFolder(goDir).techStack).toContain('Go');
  });
});
