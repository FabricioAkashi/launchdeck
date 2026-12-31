import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AssetStore } from './assetStore';
import type { LaunchdeckDatabase } from './database';
import { detectProjectInFolder, isLikelyProjectFolder } from './detector';

export function decodeFileUriToPath(rawUri: string): string | null {
  if (!rawUri || typeof rawUri !== 'string') return null;
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith('file://')) {
    return path.isAbsolute(trimmed) ? path.resolve(trimmed) : null;
  }

  try {
    const parsed = new URL(trimmed);
    let pathname = decodeURIComponent(parsed.pathname);
    // Windows file:///c%3A/foo -> /c:/foo -> c:\foo
    if (/^\/[a-zA-Z]:/.test(pathname)) {
      pathname = pathname.slice(1);
    }
    if (parsed.hostname && parsed.hostname !== 'localhost') {
      pathname = `\\\\${parsed.hostname}${pathname}`;
    }
    return path.resolve(pathname);
  } catch {
    return null;
  }
}

function isTempOrSystemPath(dirPath: string): boolean {
  const normalized = path.resolve(dirPath).toLowerCase();
  const tmpDir = path.resolve(os.tmpdir()).toLowerCase();
  if (normalized === tmpDir || normalized.startsWith(tmpDir + path.sep)) return true;
  if (normalized.includes('\\appdata\\local\\temp')) return true;
  return false;
}

function extractFolderUrisFromStorageJson(data: unknown): string[] {
  const uris: string[] = [];
  if (!data || typeof data !== 'object') return uris;
  const obj = data as Record<string, unknown>;

  // VS Code / Antigravity storage.json patterns
  const openedList = obj.openedPathsList as Record<string, unknown> | undefined;
  if (openedList) {
    const entries = openedList.entries;
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry && typeof entry === 'object') {
          const folderUri = (entry as Record<string, unknown>).folderUri;
          if (typeof folderUri === 'string') uris.push(folderUri);
        }
      }
    }
    const workspaces3 = openedList.workspaces3;
    if (Array.isArray(workspaces3)) {
      for (const item of workspaces3) {
        if (typeof item === 'string') uris.push(item);
      }
    }
  }

  const backupWorkspaces = obj.backupWorkspaces as Record<string, unknown> | undefined;
  if (backupWorkspaces && Array.isArray(backupWorkspaces.folders)) {
    for (const f of backupWorkspaces.folders) {
      if (f && typeof f === 'object' && typeof (f as Record<string, unknown>).folderUri === 'string') {
        uris.push(String((f as Record<string, unknown>).folderUri));
      }
    }
  }

  const profileAssocs = obj.profileAssociations as Record<string, unknown> | undefined;
  if (profileAssocs && profileAssocs.workspaces && typeof profileAssocs.workspaces === 'object') {
    for (const key of Object.keys(profileAssocs.workspaces as Record<string, unknown>)) {
      if (key.toLowerCase().startsWith('file://')) {
        uris.push(key);
      }
    }
  }

  return uris;
}

export function discoverAntigravityWorkspacePaths(customAppDataDir?: string): string[] {
  const appData =
    customAppDataDir ?? process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  const antigravityUserDir = path.join(appData, 'Antigravity', 'User');
  if (!fs.existsSync(antigravityUserDir)) return [];

  const rawUris: string[] = [];

  // 1. globalStorage/storage.json
  const storageJsonPath = path.join(antigravityUserDir, 'globalStorage', 'storage.json');
  if (fs.existsSync(storageJsonPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(storageJsonPath, 'utf-8'));
      rawUris.push(...extractFolderUrisFromStorageJson(parsed));
    } catch {
      // Gracefully ignore malformed storage.json
    }
  }

  // 2. workspaceStorage/*/workspace.json
  const wsStorageDir = path.join(antigravityUserDir, 'workspaceStorage');
  if (fs.existsSync(wsStorageDir)) {
    try {
      const entries = fs.readdirSync(wsStorageDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const wsJson = path.join(wsStorageDir, entry.name, 'workspace.json');
        if (!fs.existsSync(wsJson)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(wsJson, 'utf-8')) as Record<string, unknown>;
          if (typeof parsed.folder === 'string') {
            rawUris.push(parsed.folder);
          }
        } catch {
          // Ignore invalid workspace.json
        }
      }
    } catch {
      // Ignore unreadable directory
    }
  }

  const deduped = new Map<string, string>();
  for (const uri of rawUris) {
    const decoded = decodeFileUriToPath(uri);
    if (!decoded) continue;
    if (isTempOrSystemPath(decoded)) continue;
    if (!fs.existsSync(decoded)) continue;
    try {
      if (!fs.statSync(decoded).isDirectory()) continue;
    } catch {
      continue;
    }
    const key = decoded.toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, decoded);
    }
  }

  return Array.from(deduped.values());
}

export class AntigravityDiscoveryService {
  private readonly db: LaunchdeckDatabase;
  private readonly assets: AssetStore;
  private readonly appDataDir?: string;

  constructor(db: LaunchdeckDatabase, assets: AssetStore, appDataDir?: string) {
    this.db = db;
    this.assets = assets;
    this.appDataDir = appDataDir;
  }

  scan(): { discoveredCount: number; paths: string[] } {
    const workspacePaths = discoverAntigravityWorkspacePaths(this.appDataDir);
    const importedPaths: string[] = [];

    for (const dirPath of workspacePaths) {
      // Skip already-tracked projects (including hidden projects)
      if (this.db.findProjectByRootPath(dirPath)) continue;
      if (!isLikelyProjectFolder(dirPath)) continue;

      const detected = detectProjectInFolder(dirPath);
      let savedCover: string | null = null;
      if (detected.detectedCoverPath) {
        savedCover = this.assets.saveFromFile(detected.detectedCoverPath, 'cover');
      }

      const aiTools = Array.from(new Set(['Antigravity', ...detected.aiTools]));
      const created = this.db.createProject({
        name: detected.name,
        kind: detected.kind,
        status: 'wip',
        description: detected.description,
        rootPath: detected.rootPath,
        executablePath: detected.executablePath,
        playCommands: detected.playCommands,
        secondaryActions: detected.secondaryActions,
        aiTools,
        techStack: detected.techStack,
        coverImage: savedCover,
        heroImage: savedCover,
        accentColor: detected.accentColor,
        discoveredFrom: 'antigravity'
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

      this.db.recordAgentSyncEvent({
        projectId: created.id,
        projectName: created.name,
        source: 'antigravity_discovery',
        action: 'workspace_discovered',
        changedFields: ['*'],
        skippedLockedFields: []
      });

      importedPaths.push(dirPath);
    }

    return { discoveredCount: importedPaths.length, paths: importedPaths };
  }
}
