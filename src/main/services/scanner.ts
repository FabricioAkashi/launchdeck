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

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'out',
  'release',
  '.venv',
  'venv',
  '__pycache__',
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
    if (!fs.existsSync(folder.path)) return;

    const watcher = chokidar.watch(folder.path, {
      depth: 2,
      ignoreInitial: true,
      persistent: true,
      ignored: (watchPath) => {
        const base = path.basename(watchPath).toLowerCase();
        return IGNORED_DIRS.has(base);
      },
      awaitWriteFinish: { stabilityThreshold: 600, pollInterval: 150 }
    });

    watcher.on('addDir', (dirPath) => {
      const parent = canonicalizePath(path.dirname(dirPath));
      const root = canonicalizePath(folder.path);
      if (parent !== root) return;
      const base = path.basename(dirPath).toLowerCase();
      if (IGNORED_DIRS.has(base) || base.startsWith('.')) return;
      if (this.db.findProjectByRootPath(dirPath)) void this.manifestSync?.syncProjectFolder(dirPath);
      else if (isLikelyProjectFolder(dirPath)) this.onProjectsChanged();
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

  scanFolder(folder: WatchedFolder): number {
    if (!fs.existsSync(folder.path)) return 0;
    let addedCount = 0;
    try {
      const entries = fs.readdirSync(folder.path, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const lower = entry.name.toLowerCase();
        if (IGNORED_DIRS.has(lower) || lower.startsWith('.')) continue;
        const fullDir = path.join(folder.path, entry.name);
        if (this.db.findProjectByRootPath(fullDir)) void this.manifestSync?.syncProjectFolder(fullDir);
        else if (isLikelyProjectFolder(fullDir)) addedCount++;
      }
    } catch {
      // Ignore unreadable directories
    }
    return addedCount;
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
      if (!fs.existsSync(folder.path)) continue;
      try {
        for (const entry of fs.readdirSync(folder.path, { withFileTypes: true })) {
          if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name.toLowerCase()) || entry.name.startsWith('.')) continue;
          const full = path.join(folder.path, entry.name);
          if (isLikelyProjectFolder(full)) roots.set(canonicalizePath(full)!, 'watched_folder');
        }
      } catch { /* unreadable watched folder */ }
    }
    if (this.antigravityDiscovery && this.db.getSettings().autoDiscoverAntigravity) {
      for (const full of this.antigravityDiscovery.scan().paths) {
        const key = canonicalizePath(full);
        if (key && !roots.has(key)) roots.set(key, 'antigravity');
      }
    }
    const existing = new Set(this.db.listProjects(true).map((p) => canonicalizePath(p.rootPath)).filter(Boolean));
    const dismissed = new Set(this.db.getSettings().dismissedSuggestionPaths);
    return [...roots].filter(([key]) => !existing.has(key) && (includeDismissed || !dismissed.has(key))).map(([rootPath, source]) => {
      const detected = detectProjectInFolder(rootPath);
      return { name: detected.name, rootPath: detected.rootPath, source, detectedStack: detected.techStack, gitRemote: this.readGitRemote(rootPath), dismissed: dismissed.has(rootPath) };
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
      name: detected.name, kind: detected.kind, status: 'wip', description: detected.description,
      rootPath: detected.rootPath, executablePath: detected.executablePath, gitRemote: this.readGitRemote(key),
      playCommands: detected.playCommands, secondaryActions: detected.secondaryActions,
      aiTools: detected.aiTools, techStack: detected.techStack, coverImage: savedCover, heroImage: savedCover,
      accentColor: detected.accentColor, discoveredFrom: 'suggestion'
    });
    for (const spec of detected.repoSpecFiles) this.db.createPrompt({
      projectId: created.id, type: 'spec', title: spec.title, content: spec.content,
      source: 'repo_file', sourceFilePath: spec.filePath
    });
    this.db.updateSettings({ dismissedSuggestionPaths: settings.dismissedSuggestionPaths.filter((p) => p !== key) });
    void this.manifestSync?.syncProjectFolder(key);
    this.onProjectsChanged();
    return created;
  }

  dismissSuggestion(rootPath: string, dismissed: boolean): void {
    const key = canonicalizePath(rootPath);
    if (!key) return;
    const values = new Set(this.db.getSettings().dismissedSuggestionPaths);
    if (dismissed) values.add(key); else values.delete(key);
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
    } catch { return null; }
  }
}
