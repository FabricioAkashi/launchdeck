import fs from 'fs';
import path from 'path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { WatchedFolder } from '../../shared/types';
import type { AntigravityDiscoveryService } from './antigravityDiscovery';
import type { AssetStore } from './assetStore';
import type { LaunchdeckDatabase } from './database';
import { detectProjectInFolder, isLikelyProjectFolder } from './detector';
import type { ManifestSyncService } from './manifestSync';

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
      const parent = path.resolve(path.dirname(dirPath)).toLowerCase();
      const root = path.resolve(folder.path).toLowerCase();
      if (parent !== root) return;
      const base = path.basename(dirPath).toLowerCase();
      if (IGNORED_DIRS.has(base) || base.startsWith('.')) return;
      const added = this.registerDiscoveredDir(dirPath, folder.id);
      if (added) {
        void this.manifestSync?.syncProjectFolder(dirPath);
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
        if (this.registerDiscoveredDir(fullDir, folder.id)) {
          addedCount++;
        }
        void this.manifestSync?.syncProjectFolder(fullDir);
      }
    } catch {
      // Ignore unreadable directories
    }
    if (addedCount > 0) {
      this.onProjectsChanged();
    }
    return addedCount;
  }

  rescanAll(): number {
    let total = 0;
    for (const folder of this.db.listWatchedFolders()) {
      total += this.scanFolder(folder);
    }

    if (this.antigravityDiscovery && this.db.getSettings().autoDiscoverAntigravity) {
      const agyRes = this.antigravityDiscovery.scan();
      total += agyRes.discoveredCount;
      for (const dir of agyRes.paths) {
        void this.manifestSync?.syncProjectFolder(dir);
      }
      if (agyRes.discoveredCount > 0) {
        this.onProjectsChanged();
      }
    }

    return total;
  }

  private registerDiscoveredDir(dirPath: string, watchedFolderId: string): boolean {
    if (this.db.findProjectByRootPath(dirPath)) return false;
    if (!isLikelyProjectFolder(dirPath)) return false;

    const detected = detectProjectInFolder(dirPath);
    let savedCover: string | null = null;
    if (detected.detectedCoverPath) {
      savedCover = this.assets.saveFromFile(detected.detectedCoverPath, 'cover');
    }

    const created = this.db.createProject({
      name: detected.name,
      kind: detected.kind,
      status: 'wip',
      description: detected.description,
      rootPath: detected.rootPath,
      executablePath: detected.executablePath,
      playCommands: detected.playCommands,
      secondaryActions: detected.secondaryActions,
      aiTools: detected.aiTools,
      techStack: detected.techStack,
      coverImage: savedCover,
      heroImage: savedCover,
      accentColor: detected.accentColor,
      discoveredFrom: watchedFolderId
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

    return true;
  }
}
