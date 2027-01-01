import fs from 'fs';
import path from 'path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { ProjectSuggestion, WatchedFolder } from '../../shared/types';
import type { AntigravityDiscoveryService } from './antigravityDiscovery';
import type { AssetStore } from './assetStore';
import type { LaunchdeckDatabase } from './database';
import { detectProjectInFolder, isLikelyProjectFolder } from './detector';
import type { ManifestSyncService } from './manifestSync';
import { canonicalizePath } from '../utils/canonicalize';

export const MAX_SCAN_DEPTH = 3;

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'out',
  'release',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  'library',
  'temp',
  '.vscode',
  '.idea'
]);

function isManifestFile(filePath: string): boolean {
  const base = path.basename(filePath).toLowerCase();
  if (base === '.launchdeck.json') return true;
  if (base === 'manifest.json' && path.basename(path.dirname(filePath)).toLowerCase() === '.launchdeck') {
    return true;
  }
  return false;
}

function shouldSkipDirectoryName(dirName: string): boolean {
  const lower = dirName.toLowerCase();
  return IGNORED_DIRS.has(lower) || lower.startsWith('.');
}

export class FolderScanner {
  private readonly db: LaunchdeckDatabase;
  private readonly assets: AssetStore;
  private readonly onProjectsChanged: () => void;
  private readonly manifestSync?: ManifestSyncService;
  private readonly antigravityDiscovery?: AntigravityDiscoveryService;
  private readonly watchers = new Map<string, FSWatcher>();

  constructor(
    db: LaunchdeckDatabase,
    assets: AssetStore,
    onProjectsChanged: () => void,
    options?: {
      manifestSync?: ManifestSyncService;
      antigravityDiscovery?: AntigravityDiscoveryService;
    }
  ) {
    this.db = db;
    this.assets = assets;
    this.onProjectsChanged = onProjectsChanged;
    this.manifestSync = options?.manifestSync;
    this.antigravityDiscovery = options?.antigravityDiscovery;
  }

  startWatchingAll(): void {
    const folders = this.db.listWatchedFolders();
    for (const folder of folders) {
      this.watchFolder(folder);
    }
  }

  watchFolder(folder: WatchedFolder): void {
    if (this.watchers.has(folder.id)) return;
    try {
      if (!fs.existsSync(folder.path)) return;
    } catch {
      return;
    }

    const watcher = chokidar.watch(folder.path, {
      depth: MAX_SCAN_DEPTH,
      ignoreInitial: true,
      persistent: true,
      ignored: (watchPath) => {
        const base = path.basename(watchPath).toLowerCase();
        return IGNORED_DIRS.has(base);
      },
      awaitWriteFinish: { stabilityThreshold: 600, pollInterval: 150 }
    });

    watcher.on('addDir', (dirPath) => {
      const base = path.basename(dirPath);
      if (shouldSkipDirectoryName(base)) return;
      if (this.db.findProjectByRootPath(dirPath)) {
        void this.manifestSync?.syncProjectFolder(dirPath);
      } else if (isLikelyProjectFolder(dirPath)) {
        this.onProjectsChanged();
      }
    });

    const handleManifestEvent = (filePath: string) => {
      if (!isManifestFile(filePath)) return;
      void this.manifestSync?.syncFile(filePath);
    };

    watcher.on('add', handleManifestEvent);
    watcher.on('change', handleManifestEvent);

    this.watchers.set(folder.id, watcher);
  }

  async unwatchFolder(folderId: string): Promise<void> {
    const watcher = this.watchers.get(folderId);
    if (watcher) {
      await watcher.close();
      this.watchers.delete(folderId);
    }
  }

  async stopAll(): Promise<void> {
    const closures = Array.from(this.watchers.values()).map((w) => w.close());
    await Promise.all(closures);
    this.watchers.clear();
  }

  /**
   * Bounded recursive walk from depth 0 up to MAX_SCAN_DEPTH.
   * - Checks depth 0 first so single-project watched roots are matched immediately.
   * - Stops descending once a folder matches as a project (prevents monorepo sub-packages).
   * - Prunes heavy/noise directories immediately.
   * - Wraps every fs.statSync / fs.readdirSync in per-directory try/catch so OneDrive stubs,
   *   broken symlinks, or EACCES folders log a warning and never abort sibling scans.
   */
  private walkWatchedRoot(rootDir: string, found: Map<string, ProjectSuggestion['source']>): void {
    const visited = new Set<string>();

    const visit = (dirPath: string, depth: number): void => {
      const canonical = canonicalizePath(dirPath);
      if (!canonical || visited.has(canonical)) return;
      visited.add(canonical);

      try {
        const stat = fs.statSync(dirPath);
        if (!stat.isDirectory()) return;
      } catch (err) {
        console.warn(`[scanner] Skipping unreadable directory "${dirPath}":`, err instanceof Error ? err.message : String(err));
        return;
      }

      if (isLikelyProjectFolder(dirPath)) {
        if (!found.has(canonical)) {
          found.set(canonical, 'watched_folder');
        }
        // Stop descending once a folder matches as a project
        return;
      }

      if (depth >= MAX_SCAN_DEPTH) return;

      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch (err) {
        console.warn(`[scanner] Failed to read directory "${dirPath}":`, err instanceof Error ? err.message : String(err));
        return;
      }

      for (const entry of entries) {
        if (shouldSkipDirectoryName(entry.name)) continue;
        const childPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          visit(childPath, depth + 1);
          continue;
        }
        if (entry.isSymbolicLink()) {
          try {
            if (fs.statSync(childPath).isDirectory()) {
              visit(childPath, depth + 1);
            }
          } catch (err) {
            console.warn(`[scanner] Skipping broken symlink "${childPath}":`, err instanceof Error ? err.message : String(err));
          }
        }
      }
    };

    visit(rootDir, 0);
  }

  scanFolder(folder: WatchedFolder): number {
    const found = new Map<string, ProjectSuggestion['source']>();
    this.walkWatchedRoot(folder.path, found);

    let newSuggestionsCount = 0;
    for (const fullDir of found.keys()) {
      if (this.db.findProjectByRootPath(fullDir)) {
        void this.manifestSync?.syncProjectFolder(fullDir);
      } else {
        newSuggestionsCount++;
      }
    }
    return newSuggestionsCount;
  }

  rescanAll(): number {
    for (const folder of this.db.listWatchedFolders()) {
      this.scanFolder(folder);
    }

    if (this.antigravityDiscovery && this.db.getSettings().autoDiscoverAntigravity) {
      this.antigravityDiscovery.scan();
    }

    return this.getSuggestions().length;
  }

  getSuggestions(includeDismissed = false): ProjectSuggestion[] {
    const roots = new Map<string, ProjectSuggestion['source']>();
    for (const folder of this.db.listWatchedFolders()) {
      this.walkWatchedRoot(folder.path, roots);
    }
    if (this.antigravityDiscovery && this.db.getSettings().autoDiscoverAntigravity) {
      for (const full of this.antigravityDiscovery.scan().paths) {
        const key = canonicalizePath(full);
        if (key && !roots.has(key)) roots.set(key, 'antigravity');
      }
    }
    const existing = new Set(this.db.listProjects(true).map((p) => canonicalizePath(p.rootPath)).filter(Boolean));
    const dismissed = new Set(this.db.getSettings().dismissedSuggestionPaths);
    return [...roots]
      .filter(([key]) => !existing.has(key) && (includeDismissed || !dismissed.has(key)))
      .map(([rootPath, source]) => {
        const detected = detectProjectInFolder(rootPath);
        return {
          name: detected.name,
          rootPath: detected.rootPath,
          source,
          detectedStack: detected.techStack,
          gitRemote: this.readGitRemote(rootPath),
          dismissed: dismissed.has(rootPath)
        };
      });
  }

  addSuggestion(rootPath: string): ReturnType<LaunchdeckDatabase['createProject']> {
    const key = canonicalizePath(rootPath);
    if (!key) throw new Error('Invalid project path.');
    const existing = this.db.findProjectByRootPath(key);
    if (existing) return existing;
    if (!isLikelyProjectFolder(key)) throw new Error('This folder no longer looks like a project.');
    const detected = detectProjectInFolder(key);
    const savedCover = detected.detectedCoverPath ? this.assets.saveFromFile(detected.detectedCoverPath, 'cover') : null;
    const settings = this.db.getSettings();
    const created = this.db.createProject({
      name: detected.name,
      kind: detected.kind,
      status: 'wip',
      description: detected.description,
      rootPath: detected.rootPath,
      executablePath: detected.executablePath,
      gitRemote: this.readGitRemote(key),
      playCommands: detected.playCommands,
      secondaryActions: detected.secondaryActions,
      aiTools: detected.aiTools,
      techStack: detected.techStack,
      coverImage: savedCover,
      heroImage: savedCover,
      accentColor: detected.accentColor,
      discoveredFrom: 'suggestion'
    });
    for (const spec of detected.repoSpecFiles) {
      this.db.createPrompt({
        projectId: created.id,
        type: 'spec',
        title: spec.title,
        content: spec.content,
        source: 'repo_file',
        sourceFilePath: spec.filePath
      });
    }
    this.db.updateSettings({ dismissedSuggestionPaths: settings.dismissedSuggestionPaths.filter((p) => p !== key) });
    void this.manifestSync?.syncProjectFolder(key);
    this.onProjectsChanged();
    return created;
  }

  dismissSuggestion(rootPath: string, dismissed: boolean): void {
    const key = canonicalizePath(rootPath);
    if (!key) return;
    const values = new Set(this.db.getSettings().dismissedSuggestionPaths);
    if (dismissed) values.add(key);
    else values.delete(key);
    this.db.updateSettings({ dismissedSuggestionPaths: [...values] });
  }

  private readGitRemote(rootPath: string): string | null {
    try {
      let gitDir = path.join(rootPath, '.git');
      if (fs.statSync(gitDir).isFile()) {
        const target = fs.readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)$/im)?.[1]?.trim();
        if (!target) return null;
        gitDir = path.resolve(rootPath, target);
      }
      return fs.readFileSync(path.join(gitDir, 'config'), 'utf8').match(/\[remote "origin"\][\s\S]*?^\s*url\s*=\s*(.+)$/im)?.[1]?.trim() ?? null;
    } catch {
      return null;
    }
  }
}
