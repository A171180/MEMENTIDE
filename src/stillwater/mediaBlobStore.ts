import type { MediaType } from '../firebase/mediaService';

const DB_NAME = 'stillwater-media-blobs';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as Blob | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore missing/blocked IndexedDB cleanup
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Generates an editorial 16:9 canvas cover matching Stillwater's palette
 * for floating Music records and General File prints inside the 3D pond.
 */
export function buildMediaCardCanvas(opts: {
  type: MediaType;
  title: string;
  fileName: string;
  sizeBytes: number;
  visibility: 'public' | 'private';
  seed: string;
}): HTMLCanvasElement {
  const W = 960;
  const H = 540;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // Deterministic seed hash
  let h = 2166136261;
  for (let i = 0; i < opts.seed.length; i++) {
    h ^= opts.seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const r1 = Math.abs(h % 100) / 100;
  const r2 = Math.abs((h >> 8) % 100) / 100;

  // Base atmospheric backdrop matching Stillwater colors
  const g = ctx.createLinearGradient(0, 0, W, H);
  if (opts.type === 'music') {
    g.addColorStop(0, '#0a2520');
    g.addColorStop(0.6, '#144438');
    g.addColorStop(1, '#1d2d3a');
  } else {
    g.addColorStop(0, '#132823');
    g.addColorStop(1, '#091a16');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  if (opts.type === 'music') {
    // Tactile vinyl disc peeking on the right
    const cx = W * 0.76;
    const cy = H * 0.5;
    const rad = 185;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = '#071311';
    ctx.fill();

    // Fine grooves
    for (let gr = 68; gr < rad - 6; gr += 9) {
      ctx.beginPath();
      ctx.arc(cx, cy, gr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(233,230,212,0.06)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Center label
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fillStyle = r1 > 0.5 ? '#E8602C' : '#E79DB5';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#071C18';
    ctx.fill();
    ctx.restore();

    // Subtle harmonic waveform bar line
    ctx.strokeStyle = 'rgba(233,230,212,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 64; x <= 440; x += 10) {
      const wave =
        Math.sin((x + r2 * 200) * 0.055) * 18 +
        Math.cos((x + r1 * 180) * 0.025) * 10;
      const y = H - 82 + wave * 0.65;
      if (x === 64) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else {
    // Minimal archival document grid lines
    ctx.strokeStyle = 'rgba(233,230,212,0.08)';
    ctx.lineWidth = 1;
    for (let y = 130; y < H - 80; y += 54) {
      ctx.beginPath();
      ctx.moveTo(64, y);
      ctx.lineTo(W - 64, y);
      ctx.stroke();
    }
    // File extension stamp on right
    const ext = (opts.fileName.split('.').pop() || 'FILE').toUpperCase().slice(0, 6);
    ctx.fillStyle = 'rgba(231,157,181,0.16)';
    ctx.fillRect(W - 220, 68, 156, 56);
    ctx.fillStyle = '#E79DB5';
    ctx.font = '500 22px "Geist Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(ext, W - 142, 104);
    ctx.textAlign = 'left';
  }

  // Eyebrow label
  ctx.fillStyle = opts.type === 'music' ? '#E79DB5' : '#E9E6D4';
  ctx.font = '500 19px "Geist Mono", ui-monospace, monospace';
  const kindLabel =
    opts.type === 'music'
      ? `MUSIC · ${opts.visibility.toUpperCase()}`
      : `FILE · ${opts.visibility.toUpperCase()}`;
  ctx.fillText(kindLabel, 64, 92);

  // Wrapped title
  ctx.fillStyle = '#E9E6D4';
  ctx.font = '600 54px "Geist", "Helvetica Neue", Arial, sans-serif';
  const maxW = opts.type === 'music' ? 460 : W - 140;
  const words = opts.title.split(/\s+/);
  let line = '';
  let y = 210;
  let lines = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, 64, y);
      line = w;
      y += 62;
      lines++;
      if (lines >= 2) break;
    } else {
      line = test;
    }
  }
  if (line && lines < 3) ctx.fillText(line, 64, y);

  // Filename & size footer
  ctx.fillStyle = 'rgba(233,230,212,0.68)';
  ctx.font = '400 21px "Geist Mono", ui-monospace, monospace';
  const shortName =
    opts.fileName.length > 34
      ? `${opts.fileName.slice(0, 31)}…`
      : opts.fileName;
  ctx.fillText(`${shortName} · ${formatBytes(opts.sizeBytes)}`, 64, H - 122);

  return c;
}
