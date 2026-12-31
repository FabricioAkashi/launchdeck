import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { launchdeckManifestSchema, type LaunchdeckManifest } from '../../shared/manifestSchema';
import type { LockableProjectField, PlayCommand, Project, SecondaryAction } from '../../shared/types';
import type { AssetStore } from './assetStore';
import type { LaunchdeckDatabase } from './database';

export function resolveSafeProjectMediaPath(projectRoot: string, relativeOrLocal: string): string | null {
  if (!relativeOrLocal || path.isAbsolute(relativeOrLocal)) {
    return null;
  }
  const normalizedRoot = path.resolve(projectRoot);
  const resolved = path.resolve(normalizedRoot, relativeOrLocal);
  const rootPrefix = normalizedRoot.endsWith(path.sep) ? normalizedRoot : `${normalizedRoot}${path.sep}`;
  if (!resolved.startsWith(rootPrefix)) {
    return null;
  }
  return resolved;
}

export interface ManifestSyncResult {
  synced: boolean;
  skippedReason?: string;
  project?: Project;
  appliedFields?: LockableProjectField[];
  skippedLockedFields?: LockableProjectField[];
}

export class ManifestSyncService {
  private readonly db: LaunchdeckDatabase;
  private readonly assets: AssetStore;
  private readonly onProjectsChanged: () => void;

  constructor(db: LaunchdeckDatabase, assets: AssetStore, onProjectsChanged: () => void) {
    this.db = db;
    this.assets = assets;
    this.onProjectsChanged = onProjectsChanged;
  }

  findManifestInFolder(projectRoot: string): string | null {
    const candidates = [
      path.join(projectRoot, '.launchdeck.json'),
      path.join(projectRoot, '.launchdeck', 'manifest.json')
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  async syncProjectFolder(projectRoot: string): Promise<ManifestSyncResult> {
    const manifestPath = this.findManifestInFolder(projectRoot);
    if (!manifestPath) return { synced: false, skippedReason: 'no_manifest' };
    return this.syncFile(manifestPath);
  }

  async syncFile(manifestPath: string): Promise<ManifestSyncResult> {
    const resolvedFile = path.resolve(manifestPath);
    if (!fs.existsSync(resolvedFile)) {
      return { synced: false, skippedReason: 'missing_file' };
    }

    const projectRoot =
      path.basename(path.dirname(resolvedFile)).toLowerCase() === '.launchdeck'
        ? path.dirname(path.dirname(resolvedFile))
        : path.dirname(resolvedFile);

    const project = this.db.findProjectByRootPath(projectRoot);
    if (!project) {
      return { synced: false, skippedReason: 'project_not_registered' };
    }

    let rawContent: string;
    try {
      rawContent = fs.readFileSync(resolvedFile, 'utf-8');
    } catch {
      return { synced: false, skippedReason: 'read_error' };
    }

    const hash = crypto.createHash('sha256').update(rawContent).digest('hex');
    if (project.manifestHash === hash) {
      return { synced: false, skippedReason: 'unchanged_hash', project };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawContent);
    } catch {
      return { synced: false, skippedReason: 'invalid_json' };
    }

    const validation = launchdeckManifestSchema.safeParse(parsedJson);
    if (!validation.success) {
      return { synced: false, skippedReason: 'schema_validation_failed' };
    }

    const manifest: LaunchdeckManifest = validation.data;
    const lockedSet = new Set<LockableProjectField>(project.lockedFields);
    const patch: Partial<Pick<Project, LockableProjectField>> = {};

    if (manifest.name !== undefined) patch.name = manifest.name;
    if (manifest.description !== undefined) patch.description = manifest.description;
    if (manifest.status !== undefined) patch.status = manifest.status;
    if (manifest.url !== undefined) patch.url = manifest.url;
    if (manifest.accentColor !== undefined) patch.accentColor = manifest.accentColor;
    if (manifest.aiTools !== undefined) patch.aiTools = manifest.aiTools;
    if (manifest.techStack !== undefined) patch.techStack = manifest.techStack;
    if (manifest.playCommands !== undefined) {
      patch.playCommands = manifest.playCommands.map<PlayCommand>((c) => ({
        id: c.id ?? crypto.randomUUID(),
        label: c.label,
        command: c.command,
        cwd: c.cwd,
        autoOpenUrl: c.autoOpenUrl,
        env: c.env
      }));
    }
    if (manifest.secondaryActions !== undefined) {
      patch.secondaryActions = manifest.secondaryActions.map<SecondaryAction>((a) => ({
        id: a.id ?? crypto.randomUUID(),
        label: a.label,
        kind: a.kind,
        target: a.target,
        cwd: a.cwd,
        args: a.args
      }));
    }

    // Ingest media safely (only when the target field is NOT locked!)
    if (manifest.thumbnail && !lockedSet.has('coverImage')) {
      const saved = await this.ingestManifestMedia(projectRoot, manifest.thumbnail, 'cover');
      if (saved) patch.coverImage = saved;
    }
    if (manifest.hero && !lockedSet.has('heroImage')) {
      const saved = await this.ingestManifestMedia(projectRoot, manifest.hero, 'hero');
      if (saved) patch.heroImage = saved;
    }

    const { project: updated, appliedFields, skippedLockedFields } = this.db.mergeAgentProjectUpdate(
      project.id,
      patch,
      { manifestHash: hash }
    );

    this.db.recordAgentSyncEvent({
      projectId: updated.id,
      projectName: updated.name,
      source: 'manifest',
      action: 'manifest_sync',
      changedFields: appliedFields,
      skippedLockedFields
    });

    if (manifest.sessionNote) {
      const noteObj =
        typeof manifest.sessionNote === 'string'
          ? { title: 'Agent Session Note', content: manifest.sessionNote, chatUrl: undefined }
          : manifest.sessionNote;

      const existingPrompts = this.db.listPrompts(project.id);
      const lastAgentNote = existingPrompts.find((p) => p.source === 'agent');
      if (!lastAgentNote || lastAgentNote.content.trim() !== noteObj.content.trim()) {
        this.db.createPrompt({
          projectId: project.id,
          type: 'spec',
          title: noteObj.title,
          content: noteObj.content,
          chatUrl: noteObj.chatUrl ?? null,
          source: 'agent'
        });
      }
    }

    this.onProjectsChanged();
    return {
      synced: true,
      project: updated,
      appliedFields,
      skippedLockedFields
    };
  }

  private async ingestManifestMedia(
    projectRoot: string,
    mediaRef: string,
    slot: 'cover' | 'hero'
  ): Promise<string | null> {
    const trimmed = mediaRef.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      try {
        return await this.assets.saveFromRemoteUrl(trimmed, slot);
      } catch {
        return null;
      }
    }

    const safeLocalPath = resolveSafeProjectMediaPath(projectRoot, trimmed);
    if (!safeLocalPath || !fs.existsSync(safeLocalPath)) {
      return null;
    }
    return this.assets.saveFromFile(safeLocalPath, slot);
  }
}
