/* ============================================================================
   GENERATOR — stress-aligned. Each pool (openings, snaps, resolvers) cycles
   through all its words before any word repeats, persisting across verses.

   *** TO RETUNE THE RHYTHM, EDIT THE `STRESS` STRING BELOW. ***
   It is one token per beat (hyphen-separated). A token starting with a CAPITAL
   is a strong (stressed) beat; lowercase is weak. The text of each token is
   cosmetic — only the leading letter's case matters — so write it however reads
   clearest (TA / Ta / tuh / tu …).

   A line = the mask's length in beats, laid out as: opening words, then a bare
   monosyllable "snap", then a 2-syllable "resolver" (+ "it") on the last 3
   beats. A word placed at 1-based pulse p lands its stressed syllable on beat
   p + stress, which must be a strong beat. Each verb takes an "it" tail, except
   a word that already ends in "it" (e.g. whatchamacallit) — it keeps its place
   but drops the appended "it". The output is a printable lyrics sheet.
============================================================================ */
import { POOL, MONO, HOOKW } from './parse.js';

// Strong-beat mask for one line. Edit this to change the rhythm/stress.
const STRESS = 'TA-tu-Ta-tu-Ta-tu-Ta-tu-Ta-tu-Ta-tu-tu-TA-tuh-tuh';
const STRONG = STRESS.split('-').map((t) => /^[A-Z]/.test(t));
const BEATS = STRONG.length;

const RES_AT = BEATS - 2;   // 1-based beat where the resolver word starts
const SNAP_AT = BEATS - 3;  // bare monosyllable snap — a pickup, so it may sit on a weak beat
const OPEN_BEATS = SNAP_AT - 1; // beats the opening words fill (1 .. SNAP_AT-1)
// Opening words always tile OPEN_BEATS exactly, but their count may vary in this
// range: fewer words means longer ones (3 words ≈ 9 syllables + 3 "it"s), more
// words means shorter, staccato ones (5 words ≈ 7 syllables + 5 "it"s). Either
// way the opening is the same length in beats, so the rhythm is unchanged — only
// the number of "it"s and the word lengths differ. Mutable so the UI can retune
// it live; read fresh on every line. A word needs >= 2 beats, so at most
// OPEN_BEATS / 2 words fit.
export const OPEN_WORD_CAP = OPEN_BEATS >> 1;
export const DEFAULT_WORD_MIN = 3;
export const DEFAULT_WORD_MAX = 5;
// Kept for back-compat (seeding defaults in loadMix / resetToDefault).
export const openWordRange = { min: DEFAULT_WORD_MIN, max: DEFAULT_WORD_MAX };
// Number of lines a generated verse holds. Mutable so the UI can retune it live;
// read fresh each time a verse is built.
export const verseLength = { lines: 8 };

const isStrong = (beat) => STRONG[beat - 1] === true; // beat is 1-based, out-of-range = weak
// A word at 1-based pulse p lands its stressed syllable on beat p + stress.
const landsStrong = (w, p) => isStrong(p + w.stress);
// Beats a word occupies in the opening: one per syllable plus its appended "it".
// A word that already ends in "it" (whatchamacallit) supplies its own tail beat,
// so it reserves only its syllables — no phantom beat for an "it" that's never sung.
const beatsOf = (w) => w.syls.length + (w.noTail ? 0 : 1);

// Resolver: a 2-syllable word whose stress falls on the strong beat in the tail.
const RES = POOL.filter((w) => w.syls.length === 2 && landsStrong(w, RES_AT));
const RESSET = new Set(RES);
// Openings: everything except words reserved as resolvers.
const OPEN = POOL.filter((w) => !RESSET.has(w));

if (!RES.length) console.warn(`STRESS: no 2-syllable word can stress the tail (beats ${RES_AT}-${BEATS}).`);

const rand = (a) => a[(Math.random() * a.length) | 0];
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function buildOpening(avail, openMin, openMax) {
  function dfs(p, rem, chosen) {
    if (rem === 0)
      return chosen.length >= openMin && chosen.length <= openMax ? chosen.slice() : null;
    // Can we still finish with a word count in [openMin, openMax]? Each remaining
    // word needs >= 2 beats, so at most rem/2 more words can fit.
    const maxMore = rem >> 1;
    const needLo = Math.max(1, openMin - chosen.length); // words still required to reach the min
    const needHi = Math.min(maxMore, openMax - chosen.length); // words still allowed under the max
    if (needLo > needHi) return null;
    let cands = avail.filter((w) => {
      if (chosen.includes(w)) return false;
      if (beatsOf(w) > rem) return false;
      return landsStrong(w, p); // stressed syllable must land on a strong beat
    });
    shuffle(cands);
    if (chosen.length === 0 && Math.random() < 0.6) {
      // feature a longer word up front
      cands.sort((a, b) => b.syls.length - a.syls.length);
    }
    for (const w of cands) {
      const L = beatsOf(w);
      chosen.push(w);
      const r = dfs(p + L, rem - L, chosen);
      if (r) return r;
      chosen.pop();
    }
    return null;
  }
  for (let t = 0; t < 6; t++) {
    const r = dfs(1, OPEN_BEATS, []);
    if (r) return r;
  }
  return null;
}

// Per-pool cycle state, persistent across verses: `used` holds the words spent
// in the current cycle (a word isn't reused until the whole pool is spent);
// `last` is the most recent pick, withheld from the *first* pick of the next
// cycle so a word can't land back-to-back across a cycle boundary.
const snapCycle = { used: new Set(), last: null };
const resCycle = { used: new Set(), last: null };
const openCycle = { used: new Set(), last: new Set() }; // last = previous line's openings

// Pick a word not yet used this cycle (and not already in the current line). If
// the pool is spent, start a fresh cycle — minus the last pick, so it can't
// repeat back-to-back. (It's eligible again from the cycle's second pick on,
// so coverage and cycle length are unchanged.)
function pickFresh(pool, st, line) {
  let c = pool.filter((w) => !line.has(w.display) && !st.used.has(w.display));
  if (!c.length) {
    pool.forEach((w) => st.used.delete(w.display)); // pool cycled — reset it
    c = pool.filter((w) => !line.has(w.display) && w.display !== st.last);
  }
  const w = c.length ? rand(c) : null;
  if (w) st.last = w.display;
  return w;
}

// `verseMono` collects every monosyllable already used this verse (whether as an
// opening word or as a snap) so none is reused within the verse.
function buildLine(verseMono, openMin, openMax) {
  let opening = buildOpening(OPEN.filter((w) => !openCycle.used.has(w.display) && !verseMono.has(w.display)), openMin, openMax);
  if (!opening) {
    openCycle.used.clear(); // openings cycled (or remainder can't fit) — reset,
    opening = buildOpening(OPEN.filter((w) => !openCycle.last.has(w.display) && !verseMono.has(w.display)), openMin, openMax); // skipping last line's words
  }
  if (!opening) return null;
  const openDisplays = opening.map((w) => w.display);
  const line = new Set(openDisplays);
  const snap = pickFresh(MONO, snapCycle, new Set([...openDisplays, ...verseMono]));
  if (!snap) return null;
  line.add(snap.display);
  const res = pickFresh(RES, resCycle, line);
  if (!res) return null;
  openCycle.last = new Set(openDisplays); // remember for the next cycle boundary
  // record this line's monosyllables so the rest of the verse won't reuse them
  opening.forEach((w) => { if (w.syls.length === 1) verseMono.add(w.display); });
  verseMono.add(snap.display);
  return { opening, snap, res };
}

// A verb reads as its word + " it", unless it's a bare snap or already ends in
// "it" (whatchamacallit).
function term(w, tail) {
  const base = w.display.toLowerCase();
  return tail && !w.noTail ? base + ' it' : base;
}

function lineText(L) {
  const parts = L.opening.map((w) => term(w, true));
  parts.push(term(L.snap, false)); // bare snap
  parts.push(term(L.res, true)); // 2-syllable resolver (+ "it")
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export function getHookText() {
  let hook = HOOKW.display.toLowerCase();
  return hook.charAt(0).toUpperCase() + hook.slice(1);
}

export function buildVerseLines(lineCount, { min, max } = {}) {
  const openMin = min != null ? min : openWordRange.min;
  const openMax = max != null ? max : openWordRange.max;
  const n = lineCount != null ? lineCount : verseLength.lines;
  const verseMono = new Set(); // monosyllables are unique within a verse
  const lines = [];
  for (let i = 0; i < n; i++) {
    const L = buildLine(verseMono, openMin, openMax);
    if (!L) continue;
    L.opening.forEach((w) => openCycle.used.add(w.display));
    snapCycle.used.add(L.snap.display);
    resCycle.used.add(L.res.display);
    lines.push(lineText(L));
  }
  return lines;
}

export function buildSheet() {
  let hook = HOOKW.display.toLowerCase();
  hook = hook.charAt(0).toUpperCase() + hook.slice(1);
  const verseLines = buildVerseLines();
  /* return {
    title: hook,
    sections: [
      { label: 'Verse 1', repeat: 2, kind: 'verse', lines: verseLines },
      { label: 'Break', repeat: 4, kind: 'break', lines: [hook] },
      { label: 'Verse 2', repeat: 6, kind: 'verse', lines: verseLines },
      { label: 'Outro', repeat: 12, kind: 'break', lines: [hook] },
    ],
  }; */
  return {
    title: hook,
    sections: [
      { label: 'Verse 1', repeat: 1, kind: 'verse', lines: buildVerseLines() },
      { label: 'Verse 2', repeat: 1, kind: 'verse', lines: buildVerseLines() },
      { label: 'Break', repeat: 8, kind: 'break', lines: [hook] },
      { label: 'Verse 3', repeat: 1, kind: 'verse', lines: buildVerseLines() },
      { label: 'Verse 4', repeat: 1, kind: 'verse', lines: buildVerseLines() },      
      { label: 'Verse 5', repeat: 1, kind: 'verse', lines: buildVerseLines() },  
      { label: 'Verse 6', repeat: 1, kind: 'verse', lines: buildVerseLines() },  
      { label: 'Outro', repeat: 12, kind: 'break', lines: [hook] },
    ],
  };
}
