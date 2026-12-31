import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const RESOURCES_DIR = path.resolve(process.cwd(), 'resources');

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

// Signed distance to a rounded box centered at (cx, cy) with half-extents (bx, by) and corner radius r
function sdRoundBox(x, y, cx, cy, bx, by, r) {
  const px = Math.abs(x - cx) - bx + r;
  const py = Math.abs(y - cy) - by + r;
  const ox = Math.max(px, 0);
  const oy = Math.max(py, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(px, py), 0) - r;
}

// Winding-agnostic signed distance to a filled triangle (ax, ay), (bx, by), (cx, cy)
function sdTriangleSolid(px, py, ax, ay, bx, by, cx, cy) {
  const e0x = bx - ax, e0y = by - ay;
  const e1x = cx - bx, e1y = cy - by;
  const e2x = ax - cx, e2y = ay - cy;

  const v0x = px - ax, v0y = py - ay;
  const v1x = px - bx, v1y = py - by;
  const v2x = px - cx, v2y = py - cy;

  const t0 = clamp((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y), 0, 1);
  const t1 = clamp((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y), 0, 1);
  const t2 = clamp((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y), 0, 1);

  const pq0x = v0x - e0x * t0, pq0y = v0y - e0y * t0;
  const pq1x = v1x - e1x * t1, pq1y = v1y - e1y * t1;
  const pq2x = v2x - e2x * t2, pq2y = v2y - e2y * t2;

  const s = Math.sign(e0x * e2y - e0y * e2x) || 1;
  const d0 = pq0x * pq0x + pq0y * pq0y;
  const d1 = pq1x * pq1x + pq1y * pq1y;
  const d2 = pq2x * pq2x + pq2y * pq2y;

  const c0 = s * (v0x * e0y - v0y * e0x);
  const c1 = s * (v1x * e1y - v1y * e1x);
  const c2 = s * (v2x * e2y - v2y * e2x);

  const dist = Math.sqrt(Math.min(d0, d1, d2));
  const inside = Math.min(c0, c1, c2) > 0;
  return inside ? -dist : dist;
}

// Evaluate icon color (premultiplied or straight RGBA in 0..255) at normalized coords [-1, 1]
function sampleIcon(x, y, pixelScale, compact = false) {
  // Slight padding around tile so 1px AA never clips at canvas border
  const half = compact ? 0.94 : 0.91;
  const radius = compact ? 0.25 : 0.24;
  const aa = 1.15 * pixelScale;

  const dTile = sdRoundBox(x, y, 0, 0, half, half, radius);
  const tileAlpha = 1 - smoothstep(-aa, aa, dTile);

  if (tileAlpha <= 0.0001) {
    return [0, 0, 0, 0];
  }

  // Base Warm Obsidian surface: subtle vertical gradient + warm copper ambient glow from right-center
  const vGrad = clamp((y + half) / (2 * half), 0, 1);
  let r = mix(34, 21, vGrad);
  let g = mix(34, 21, vGrad);
  let b = mix(41, 25, vGrad);

  // Subtle ambient warmth radiating behind the copper play wedge
  const glowDist = Math.hypot(x - 0.16, y + 0.04);
  const glow = Math.exp(-glowDist * glowDist * 3.4);
  r += glow * 26;
  g += glow * 12;
  b += glow * 5;

  // Delicate inner bezel highlight (brighter on top rim, softer at bottom)
  const rimWidth = compact ? 0.055 : 0.036;
  const rimMask = smoothstep(-rimWidth - aa, -rimWidth + aa, dTile) * (1 - smoothstep(-aa, aa, dTile));
  const topLight = clamp(1 - (y + half) / (1.4 * half), 0.18, 1);
  r = mix(r, 98, rimMask * 0.42 * topLight);
  g = mix(g, 98, rimMask * 0.42 * topLight);
  b = mix(b, 112, rimMask * 0.46 * topLight);

  // Foreground motif geometry (matches TopBar SVG proportions, slightly bolder for small sizes)
  const scale = compact ? 1.07 : 1.0;
  const sx = x / scale;
  const sy = y / scale;

  // Left stacked deck bars
  const dBar1 = sdRoundBox(sx, sy, -0.525, 0.0, 0.058, 0.255, 0.036);
  const dBar2 = sdRoundBox(sx, sy, -0.34, 0.0, 0.078, 0.395, 0.044);

  // Copper rounded play wedge (rounded by expanding inner triangle by cornerR)
  const cornerR = 0.078;
  const dTri = sdTriangleSolid(
    sx, sy,
    -0.11, -0.385,
    -0.11, 0.385,
    0.52, 0.0
  ) - cornerR;

  // Subtle grounded cast shadow under foreground elements
  const dShadowBar2 = sdRoundBox(sx - 0.02, sy - 0.045, -0.34, 0.0, 0.078, 0.395, 0.044);
  const dShadowTri = sdTriangleSolid(
    sx - 0.022, sy - 0.05,
    -0.11, -0.385,
    -0.11, 0.385,
    0.52, 0.0
  ) - cornerR;
  const dShadow = Math.min(dShadowBar2, dShadowTri);
  const shadowAlpha = (1 - smoothstep(-0.02, 0.14, dShadow)) * 0.36;
  r *= 1 - shadowAlpha;
  g *= 1 - shadowAlpha;
  b *= 1 - shadowAlpha;

  // Composite Bar 1 (muted slate-silver deck card)
  const aBar1 = 1 - smoothstep(-aa, aa, dBar1);
  if (aBar1 > 0) {
    const t = clamp((sy + 0.26) / 0.52, 0, 1);
    const br = mix(154, 122, t);
    const bg = mix(160, 128, t);
    const bb = mix(174, 141, t);
    r = mix(r, br, aBar1);
    g = mix(g, bg, aBar1);
    b = mix(b, bb, aBar1);
  }

  // Composite Bar 2 (warm matte alabaster front deck card)
  const aBar2 = 1 - smoothstep(-aa, aa, dBar2);
  if (aBar2 > 0) {
    const t = clamp((sy + 0.4) / 0.8, 0, 1);
    const br = mix(244, 214, t);
    const bg = mix(246, 218, t);
    const bb = mix(249, 224, t);
    r = mix(r, br, aBar2);
    g = mix(g, bg, aBar2);
    b = mix(b, bb, aBar2);
  }

  // Composite Copper Play Wedge (smooth diagonal amber-copper gradient + seamless top specular rim)
  const aTri = 1 - smoothstep(-aa, aa, dTri);
  if (aTri > 0) {
    // Diagonal gradient from top-left bright amber (#F69E5B) to bottom-right deep copper (#C95B22)
    const diag = clamp(((sx + 0.18) * 0.55 + (sy + 0.46) * 0.85) / 1.05, 0, 1);
    let cr = mix(246, 202, diag);
    let cg = mix(158, 91, diag);
    let cb = mix(91, 35, diag);

    // Smooth continuous upper-edge bevel sheen (no hard y=0 discontinuity)
    const edgeBand = smoothstep(-0.075, -0.008, dTri);
    const upperWeight = smoothstep(0.28, -0.42, sy);
    const sheen = edgeBand * upperWeight * 0.24;
    cr = mix(cr, 255, sheen);
    cg = mix(cg, 214, sheen);
    cb = mix(cb, 170, sheen);

    r = mix(r, cr, aTri);
    g = mix(g, cg, aTri);
    b = mix(b, cb, aTri);
  }

  return [
    clamp(r, 0, 255),
    clamp(g, 0, 255),
    clamp(b, 0, 255),
    clamp(tileAlpha * 255, 0, 255)
  ];
}

function renderRGBA(size, compact = false) {
  const buf = Buffer.alloc(size * size * 4);
  const samples = size <= 48 ? 6 : 4;
  const invSamples2 = 1 / (samples * samples);
  const pixelScale = 2 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = ((px + (sx + 0.5) / samples) / size) * 2 - 1;
          const v = ((py + (sy + 0.5) / samples) / size) * 2 - 1;
          const [r, g, b, a] = sampleIcon(u, v, pixelScale, compact);
          // Premultiply for proper alpha-weighted supersampling
          const af = a / 255;
          sr += r * af;
          sg += g * af;
          sb += b * af;
          sa += a;
        }
      }

      const avgA = sa * invSamples2;
      const idx = (py * size + px) * 4;
      if (avgA > 0.001) {
        const invAlpha = 255 / (sa * invSamples2);
        buf[idx] = Math.round(clamp(sr * invSamples2 * invAlpha, 0, 255));
        buf[idx + 1] = Math.round(clamp(sg * invSamples2 * invAlpha, 0, 255));
        buf[idx + 2] = Math.round(clamp(sb * invSamples2 * invAlpha, 0, 255));
        buf[idx + 3] = Math.round(clamp(avgA, 0, 255));
      } else {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
      }
    }
  }

  return buf;
}

// CRC32 for PNG encoding
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

// Encode multi-resolution Windows .ico with embedded PNG frames (supported since Windows Vista+)
function encodeICO(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // color palette
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

fs.mkdirSync(RESOURCES_DIR, { recursive: true });

// 1. Main app PNG (256x256)
const png256 = encodePNG(256, 256, renderRGBA(256, false));
fs.writeFileSync(path.join(RESOURCES_DIR, 'icon.png'), png256);

// 2. Crisp Windows tray icon (32x32, compact margins for high-DPI tray readability)
const pngTray32 = encodePNG(32, 32, renderRGBA(32, true));
fs.writeFileSync(path.join(RESOURCES_DIR, 'tray-icon.png'), pngTray32);

// 3. Multi-size Windows .ico (16, 24, 32, 48, 64, 256)
const icoSizes = [16, 24, 32, 48, 64, 256];
const icoEntries = icoSizes.map((size) => ({
  size,
  png: size === 256 ? png256 : encodePNG(size, size, renderRGBA(size, size <= 32))
}));
const icoBuf = encodeICO(icoEntries);
fs.writeFileSync(path.join(RESOURCES_DIR, 'icon.ico'), icoBuf);

console.log(
  `Generated Launchdeck icons in ${RESOURCES_DIR}:\n` +
  `  icon.png (${png256.length} bytes)\n` +
  `  tray-icon.png (${pngTray32.length} bytes)\n` +
  `  icon.ico (${icoBuf.length} bytes, sizes: ${icoSizes.join(', ')})`
);
