import { BrowserWindow } from 'electron';
import type { UrlMetadataResult } from '../../shared/types';

/**
 * Captures a PNG screenshot of a local dev server or hosted web URL
 * inside an isolated, ephemeral BrowserWindow with guaranteed destroy() cleanup.
 */
export async function captureWebScreenshot(targetUrl: string): Promise<Buffer> {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    backgroundColor: '#0B0E13',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'temp-screenshot'
    }
  });

  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Timed out loading ${targetUrl} for screenshot.`));
      }, 12_000);

      win.webContents.once('did-finish-load', () => {
        clearTimeout(timeout);
        resolve();
      });

      win.webContents.once('did-fail-load', (_event, errorCode, errorDescription) => {
        clearTimeout(timeout);
        reject(new Error(`Failed to load ${targetUrl}: ${errorDescription} (${errorCode})`));
      });

      void win.loadURL(targetUrl).catch((err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });

    // Brief settle window so client-side React/Vite hydration paints cleanly
    await new Promise((r) => setTimeout(r, 850));

    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    if (!png || png.length === 0) {
      throw new Error('Captured screenshot was empty.');
    }
    return png;
  } finally {
    if (!win.isDestroyed()) {
      win.destroy();
    }
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export async function fetchUrlMetadata(rawUrl: string): Promise<UrlMetadataResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(rawUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Launchdeck/0.1' }
    });
    if (!res.ok) return { title: null, description: null, ogImageUrl: null };
    const html = (await res.text()).slice(0, 120_000);

    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    const descMatch =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ??
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
    const ogImageMatch =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ??
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);

    let ogImageUrl: string | null = null;
    if (ogImageMatch?.[1]) {
      try {
        ogImageUrl = new URL(decodeHtmlEntities(ogImageMatch[1]), rawUrl).toString();
      } catch {
        ogImageUrl = null;
      }
    }

    return {
      title: ogTitleMatch?.[1]
        ? decodeHtmlEntities(ogTitleMatch[1])
        : titleMatch?.[1]
          ? decodeHtmlEntities(titleMatch[1])
          : null,
      description: descMatch?.[1] ? decodeHtmlEntities(descMatch[1]) : null,
      ogImageUrl
    };
  } catch {
    return { title: null, description: null, ogImageUrl: null };
  } finally {
    clearTimeout(timer);
  }
}
