import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import { net, protocol } from 'electron';

const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.svg']);

export function registerAssetSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'launchdeck-asset',
      privileges: {
        secure: true,
        supportFetchAPI: true,
        bypassCSP: true,
        corsEnabled: true
      }
    }
  ]);
}

export class AssetStore {
  private readonly coversDir: string;

  constructor(baseDataDir: string) {
    this.coversDir = path.resolve(baseDataDir, 'covers');
    fs.mkdirSync(this.coversDir, { recursive: true });
  }

  getCoversDir(): string {
    return this.coversDir;
  }

  /**
   * Sanitizes any requested asset filename to prevent path traversal outside coversDir.
   */
  resolveSafeAssetPath(rawFilename: string): string | null {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawFilename);
    } catch {
      return null;
    }
    const clean = path.basename(decoded).replace(/[\\/]/g, '');
    if (!clean || clean === '.' || clean === '..') return null;
    const resolved = path.resolve(this.coversDir, clean);
    const prefix = this.coversDir.endsWith(path.sep) ? this.coversDir : `${this.coversDir}${path.sep}`;
    if (!resolved.startsWith(prefix)) return null;
    return resolved;
  }

  registerProtocolHandler(): void {
    protocol.handle('launchdeck-asset', (request) => {
      try {
        const parsed = new URL(request.url);
        // Support launchdeck-asset://covers/<file> or launchdeck-asset://<file>
        const rawName = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : parsed.hostname;
        const safePath = this.resolveSafeAssetPath(rawName);
        if (!safePath || !fs.existsSync(safePath)) {
          return new Response('Not found', { status: 404 });
        }
        return net.fetch(pathToFileURL(safePath).toString());
      } catch {
        return new Response('Invalid asset URL', { status: 400 });
      }
    });
  }

  saveFromFile(sourcePath: string, prefix = 'img'): string | null {
    if (!fs.existsSync(sourcePath)) return null;
    const ext = path.extname(sourcePath).toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.png';
    const filename = `${prefix}-${crypto.randomUUID()}${safeExt}`;
    const dest = path.join(this.coversDir, filename);
    fs.copyFileSync(sourcePath, dest);
    return filename;
  }

  saveBuffer(buffer: Buffer, ext = '.png', prefix = 'img'): string {
    const safeExt = ALLOWED_EXTS.has(ext.toLowerCase()) ? ext.toLowerCase() : '.png';
    const filename = `${prefix}-${crypto.randomUUID()}${safeExt}`;
    const dest = path.join(this.coversDir, filename);
    fs.writeFileSync(dest, buffer);
    return filename;
  }

  saveDataUrl(dataUrl: string, prefix = 'img'): string {
    const match = dataUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      throw new Error('Unsupported image data URL format');
    }
    const mimeSub = match[1].toLowerCase();
    const extMap: Record<string, string> = {
      png: '.png',
      jpeg: '.jpg',
      jpg: '.jpg',
      webp: '.webp',
      gif: '.gif',
      'svg+xml': '.svg'
    };
    const ext = extMap[mimeSub] ?? '.png';
    const buffer = Buffer.from(match[2], 'base64');
    return this.saveBuffer(buffer, ext, prefix);
  }

  async saveFromRemoteUrl(imageUrl: string, prefix = 'img'): Promise<string> {
    const MAX_BYTES = 10 * 1024 * 1024; // 10MB cap
    const parsed = new URL(imageUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http(s) image URLs are allowed');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(imageUrl, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        throw new Error(`Remote URL is not an image (content-type: ${contentType || 'unknown'})`);
      }
      const contentLength = Number(res.headers.get('content-length') ?? '0');
      if (contentLength > MAX_BYTES) {
        throw new Error('Remote image exceeds 10MB limit');
      }
      let ext = '.png';
      if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = '.jpg';
      else if (contentType.includes('webp')) ext = '.webp';
      else if (contentType.includes('gif')) ext = '.gif';
      else if (contentType.includes('svg')) ext = '.svg';
      const arr = await res.arrayBuffer();
      if (arr.byteLength > MAX_BYTES) {
        throw new Error('Remote image exceeds 10MB limit');
      }
      return this.saveBuffer(Buffer.from(arr), ext, prefix);
    } finally {
      clearTimeout(timer);
    }
  }

  deleteAsset(filename: string | null): void {
    if (!filename) return;
    const safePath = this.resolveSafeAssetPath(filename);
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // Ignore locked file deletion errors
      }
    }
  }
}
