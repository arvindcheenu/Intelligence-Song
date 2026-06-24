import { BPM } from './words.js';

export const BEAT = 60 / BPM; // seconds per beat

export function toSlug(display) {
  return display.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/-/g, '');
}

// slug → AudioBuffer | null (null = missing or failed to decode)
const cache = new Map();

async function loadBuffer(ctx, slug) {
  if (cache.has(slug)) return cache.get(slug);
  try {
    const r = await fetch(`/words/${slug}.mp3`);
    if (!r.ok) { cache.set(slug, null); return null; }
    const buf = await ctx.decodeAudioData(await r.arrayBuffer());
    cache.set(slug, buf);
    return buf;
  } catch {
    cache.set(slug, null);
    return null;
  }
}

// Preload all given slugs in parallel. Never rejects — missing files silently cache as null.
export function preloadAll(ctx, slugs) {
  return Promise.allSettled(slugs.map(s => loadBuffer(ctx, s)));
}

function playAt(ctx, dest, slug, when) {
  const buf = cache.get(slug);
  if (!buf) return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(dest);
  src.start(when);
  return src;
}

// Schedule all word audio for the entire sheet arrangement.
// wordPool: Map<slug, { syls: string[], noTail: boolean }>
// Returns the array of scheduled source nodes (pass to stopAll() to cancel).
export function scheduleSheet(ctx, dest, sheet, wordPool, startTime) {
  const nodes = [];
  let lineIdx = 0;

  for (const sec of sheet.sections) {
    for (let r = 0; r < sec.repeat; r++) {
      for (const line of sec.lines) {
        const t0 = startTime + lineIdx * 16 * BEAT;

        if (sec.kind === 'break') {
          const n = playAt(ctx, dest, 'hook', t0);
          if (n) nodes.push(n);
        } else {
          scheduleVerseLine(ctx, dest, line, wordPool, t0, nodes);
        }
        lineIdx++;
      }
    }
  }
  return nodes;
}

// Parse a verse line string and schedule each word on its beat.
// Line format from generator.js lineText():
//   "Opening1 it, Opening2 it, ..., Snap, Resolver it"
// Openings fill beats 1-12; Snap is beat 13; Resolver starts at beat 14.
function scheduleVerseLine(ctx, dest, line, wordPool, t0, nodes) {
  const chunks = line.split(', ');
  const resChunk  = chunks[chunks.length - 1]; // "resolver it"
  const snapChunk = chunks[chunks.length - 2]; // "snap" (bare)
  const openChunks = chunks.slice(0, -2);

  // Opening words — cumulative beat offset starting at 1
  let beat = 1;
  for (const chunk of openChunks) {
    const parts = chunk.trim().split(/\s+/);
    const slug = toSlug(parts[0]);
    const word = wordPool.get(slug);
    const sylCount = word?.syls.length ?? 1;
    const hasIt = parts[1] === 'it';

    const n = playAt(ctx, dest, slug, t0 + (beat - 1) * BEAT);
    if (n) nodes.push(n);
    if (hasIt) {
      const ni = playAt(ctx, dest, 'it', t0 + (beat - 1 + sylCount) * BEAT);
      if (ni) nodes.push(ni);
    }
    beat += sylCount + (hasIt ? 1 : 0);
  }

  // Snap at beat 13 (index 12)
  const ns = playAt(ctx, dest, toSlug(snapChunk.trim()), t0 + 12 * BEAT);
  if (ns) nodes.push(ns);

  // Resolver at beat 14 (index 13)
  const resParts = resChunk.trim().split(/\s+/);
  const resSlug = toSlug(resParts[0]);
  const resWord = wordPool.get(resSlug);
  const resSyls = resWord?.syls.length ?? 2;

  const nr = playAt(ctx, dest, resSlug, t0 + 13 * BEAT);
  if (nr) nodes.push(nr);
  if (resParts[1] === 'it') {
    const ni = playAt(ctx, dest, 'it', t0 + (13 + resSyls) * BEAT);
    if (ni) nodes.push(ni);
  }
}

export function stopAll(nodes) {
  for (const n of nodes) {
    try { n.stop(); } catch { /* already ended */ }
    n.disconnect();
  }
}
