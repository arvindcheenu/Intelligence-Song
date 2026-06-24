import './styles.css';
import { buildVerseLines, OPEN_WORD_CAP, DEFAULT_WORD_MIN, DEFAULT_WORD_MAX } from './generator.js';
import { POOL, HOOKW } from './parse.js';
import { renderSheet } from './render.js';
import beatUrl from './assets/beat.mp3';
import { createDitherBackground } from './dither.js';
import { toSlug, preloadAll, scheduleSheet, stopAll, BEAT } from './audio.js';

const dither = createDitherBackground();

// ─── Audio ────────────────────────────────────────────────────────────────────

let audioCtx = null;
let beatBuffer = null;
let beatSource = null;
let decoding = null;
let analyserNode = null;
let wordNodes = [];

const wordPool = new Map([...POOL, HOOKW].map(w => [toSlug(w.display), w]));
const allSlugs = [...POOL, HOOKW].map(w => toSlug(w.display));
allSlugs.push('it', 'hook');

let currentSheet = null;

function loadBeat() {
  if (!decoding) {
    decoding = fetch(beatUrl)
      .then((r) => r.arrayBuffer())
      .then((buf) => audioCtx.decodeAudioData(buf))
      .then((decoded) => { beatBuffer = decoded; });
  }
  return decoding;
}

// MP3 decoding leaves a sliver of true silence (encoder delay/padding) at the
// head and tail of the buffer; looping the whole buffer would replay that as a
// gap. Find the first/last samples that actually carry signal and loop between
// them instead. Cached on the buffer so it's computed once.
function loopPoints(buffer) {
  if (buffer._loop) return buffer._loop;
  const eps = 0.003;
  let first = buffer.length;
  let last = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    let i = 0;
    while (i < first && Math.abs(d[i]) < eps) i++;
    if (i < first) first = i;
    let j = buffer.length - 1;
    while (j > last && Math.abs(d[j]) < eps) j--;
    if (j > last) last = j;
  }
  if (first >= last) { first = 0; last = buffer.length - 1; }
  buffer._loop = { start: first / buffer.sampleRate, end: (last + 1) / buffer.sampleRate };
  return buffer._loop;
}

async function startBeat() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  await loadBeat();
  stopBeat();
  const { start, end } = loopPoints(beatBuffer);
  beatSource = audioCtx.createBufferSource();
  beatSource.buffer = beatBuffer;
  beatSource.loop = true;
  beatSource.loopStart = start;
  beatSource.loopEnd = end;
  if (!analyserNode) {
    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 256;
    analyserNode.smoothingTimeConstant = 0.85;
    analyserNode.connect(audioCtx.destination);
  }
  beatSource.connect(analyserNode);
  dither.setAnalyser(analyserNode);
  beatSource.start(0, start);

  // Preload word buffers (cached after first play), then schedule over the beat.
  const beatStartTime = audioCtx.currentTime;
  await preloadAll(audioCtx, allSlugs);
  if (playing && currentSheet) {
    const elapsed = audioCtx.currentTime - beatStartTime;
    // Align word start to the next whole line boundary so the beat stays in sync.
    const lineDur = 16 * BEAT;
    const wordStart = beatStartTime + Math.ceil(elapsed / lineDur) * lineDur;
    wordNodes = scheduleSheet(audioCtx, analyserNode, currentSheet, wordPool, wordStart);
  }
}

function stopBeat() {
  stopAll(wordNodes);
  wordNodes = [];
  if (!beatSource) return;
  try { beatSource.stop(); } catch { /* already stopped */ }
  beatSource.disconnect();
  beatSource = null;
  dither.setAnalyser(null);
}

// ─── Lyrics / syllable utilities ─────────────────────────────────────────────

const sheetEl = document.getElementById('sheet');
const SYLLABLES = new Map(
  [...POOL, HOOKW].map((w) => [w.display.toLowerCase(), w.syls.map((s) => s.toLowerCase())])
);

function cleanWord(word) {
  return word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').trim();
}

function syllablesForWord(word) {
  const cleaned = cleanWord(word);
  if (!cleaned) return [];
  if (cleaned === 'it') return ['it'];
  const known = SYLLABLES.get(cleaned);
  if (!known || !known.length) return [cleaned];
  if (known.length === 1) return [cleaned];
  return known;
}

function chunkToSyllableText(chunk) {
  const words = chunk.split(/\s+/).filter(Boolean);
  if (words.length === 2 && cleanWord(words[1]) === 'it') {
    const head = syllablesForWord(words[0]);
    if (head.length <= 1) return `${head[0] || cleanWord(words[0])}-it`;
    return [...head, 'it'].join('-');
  }
  const syllables = words.flatMap((word) => syllablesForWord(word));
  return syllables.join('-');
}

function toContinuousLyrics(sheet) {
  const out = [];
  for (const sec of sheet.sections) {
    const stanzaLines = sec.kind === 'verse'
      ? Array.from({ length: sec.repeat }, () => sec.lines)
      : [Array.from({ length: sec.repeat }, () => sec.lines).flat()];
    for (const lines of stanzaLines) {
      for (const line of lines) {
        const chunks = line.split(',').map((part) => part.trim()).filter(Boolean);
        const tokens = chunks.map((chunk) => chunkToSyllableText(chunk));
        if (tokens.length >= 2) {
          const snapAt = tokens.length - 2;
          const merged = [
            ...tokens.slice(0, snapAt),
            [tokens[snapAt], tokens[snapAt + 1]].filter(Boolean).join('-'),
          ].filter(Boolean);
          out.push(merged.join(' '));
        } else {
          out.push(tokens.join(' '));
        }
      }
    }
  }
  return out.join('\n');
}

// ─── Layout ──────────────────────────────────────────────────────────────────

function fitDesktopLineSize() {
  if (!window.matchMedia('(min-width: 600px)').matches) {
    document.documentElement.style.removeProperty('--line-size');
    return;
  }
  const lines = sheetEl.querySelectorAll('.line');
  if (!lines.length) return;
  const probeSizePx = 90;
  document.documentElement.style.setProperty('--line-size', `${probeSizePx}px`);
  const availableWidth = sheetEl.clientWidth;
  let widestLine = 0;
  lines.forEach((line) => { widestLine = Math.max(widestLine, line.scrollWidth + 40); });
  if (!availableWidth || !widestLine) return;
  const fittedSize = (probeSizePx * availableWidth) / widestLine;
  document.documentElement.style.setProperty('--line-size', `${Math.max(10, Math.min(35, fittedSize))}px`);
}

let fitRaf = 0;
function scheduleLineFit() {
  if (fitRaf) cancelAnimationFrame(fitRaf);
  fitRaf = requestAnimationFrame(() => { fitRaf = 0; fitDesktopLineSize(); });
}

// ─── Mix builder ──────────────────────────────────────────────────────────────

const DEFAULT_HOOK = 'Cybernetic';
const titleEl = document.getElementById('title');
const panel = document.getElementById('settings-panel');
const mixListEl = document.getElementById('mix-list');
const STORE_KEY = 'intelligence:mix';
const DEFAULT_KEY = 'intelligence:mix:default';
const DEFAULT_LINE_COUNT = 8;

const currentHook = DEFAULT_HOOK;
let mixSections = [];
let nextId = 1;
let nextVerseNum = 1;

function makeId() { return nextId++; }
function makeVerseNum() { return nextVerseNum++; }

function setTitle(text) {
  titleEl.textContent = text;
}

// Verses keep their assigned verseNum; repeated copies share the same number.
function updateLabels() {
  for (const sec of mixSections) {
    if (sec.kind === 'verse') sec.label = `Verse ${sec.verseNum}`;
  }
}

function showMix() {
  currentSheet = { title: currentHook, sections: mixSections };
  renderSheet(currentSheet);
  console.log(toContinuousLyrics(currentSheet));
  scheduleLineFit();
  if (!panel.open) window.scrollTo(0, 0);
  if (panel.open) renderMixPanel();
}

function saveMix() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ v: 3, sections: mixSections, nextId, nextVerseNum }));
  } catch { /* ignore */ }
}

function loadMix() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved.sections) || !saved.sections.length) return false;
    mixSections = saved.sections;
    nextId = saved.nextId || mixSections.length + 1;
    // Back-compat: assign sequential verseNums to old saves that lack them.
    let maxVNum = 0;
    for (const sec of mixSections) {
      if (sec.kind === 'verse') {
        if (sec.verseNum == null) sec.verseNum = ++maxVNum;
        else maxVNum = Math.max(maxVNum, sec.verseNum);
        // Back-compat (v < 3): seed per-verse wordMin/wordMax from old top-level values.
        if ((saved.v ?? 1) < 3) {
          if (sec.wordMin == null) sec.wordMin = saved.wordMin ?? DEFAULT_WORD_MIN;
          if (sec.wordMax == null) sec.wordMax = saved.wordMax ?? DEFAULT_WORD_MAX;
        }
      }
    }
    nextVerseNum = saved.nextVerseNum || maxVNum + 1;
    return true;
  } catch { return false; }
}

function setAsDefault() {
  try {
    localStorage.setItem(DEFAULT_KEY, JSON.stringify({ v: 3, sections: mixSections, nextId, nextVerseNum }));
  } catch { /* ignore */ }
  updateDefaultBtn();
}

function resetToDefault() {
  try {
    const raw = localStorage.getItem(DEFAULT_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved.sections) && saved.sections.length) {
        mixSections = saved.sections;
        nextId = saved.nextId || mixSections.length + 1;
        let maxVNum = 0;
        for (const sec of mixSections) {
          if (sec.kind === 'verse') {
            if (sec.verseNum == null) sec.verseNum = ++maxVNum;
            else maxVNum = Math.max(maxVNum, sec.verseNum);
            // Back-compat (v < 3): seed per-verse wordMin/wordMax from old top-level values.
            if ((saved.v ?? 1) < 3) {
              if (sec.wordMin == null) sec.wordMin = saved.wordMin ?? DEFAULT_WORD_MIN;
              if (sec.wordMax == null) sec.wordMax = saved.wordMax ?? DEFAULT_WORD_MAX;
            }
          }
        }
        nextVerseNum = saved.nextVerseNum || maxVNum + 1;
        updateLabels();
        saveMix();
        showMix();
        return;
      }
    }
  } catch { /* fall through */ }
  initMix();
  saveMix();
  showMix();
}

function resetDefault() {
  localStorage.removeItem(DEFAULT_KEY);
  updateDefaultBtn();
  initMix();
  saveMix();
  showMix();
}

function updateDefaultBtn() {
  const hasDefault = localStorage.getItem(DEFAULT_KEY) != null;
  document.getElementById('reset-to-default').disabled = !hasDefault;
  document.getElementById('reset-default').disabled = !hasDefault;
}

function initMix() {
  mixSections = [];
  nextId = 1;
  nextVerseNum = 1;
  const verse = () => {
    const wordMin = DEFAULT_WORD_MIN;
    const wordMax = Math.min(DEFAULT_WORD_MAX, OPEN_WORD_CAP);
    return { id: makeId(), kind: 'verse', label: '', lines: buildVerseLines(DEFAULT_LINE_COUNT, { min: wordMin, max: wordMax }), repeat: 1, lineCount: DEFAULT_LINE_COUNT, verseNum: makeVerseNum(), wordMin, wordMax };
  };
  mixSections.push(verse());
  mixSections.push(verse());
  mixSections.push({ id: makeId(), kind: 'break', label: 'Break', lines: [currentHook], repeat: 8 });
  mixSections.push(verse());
  mixSections.push(verse());
  mixSections.push({ id: makeId(), kind: 'break', label: 'Outro', lines: [currentHook], repeat: 12 });
  updateLabels();
}

// Section actions ─────────────────────────────────────────────────────────────

function addVerse() {
  const lc = DEFAULT_LINE_COUNT;
  const wordMin = DEFAULT_WORD_MIN;
  const wordMax = Math.min(DEFAULT_WORD_MAX, OPEN_WORD_CAP);
  mixSections.push({ id: makeId(), kind: 'verse', label: '', lines: buildVerseLines(lc, { min: wordMin, max: wordMax }), repeat: 1, lineCount: lc, verseNum: makeVerseNum(), wordMin, wordMax });
  updateLabels();
  saveMix();
  showMix();
}

function addBreak() {
  mixSections.push({ id: makeId(), kind: 'break', label: 'Break', lines: [currentHook], repeat: 4 });
  saveMix();
  showMix();
}

function repeatSection(id) {
  const idx = mixSections.findIndex((s) => s.id === id);
  if (idx < 0) return;
  mixSections.splice(idx + 1, 0, { ...mixSections[idx], id: makeId(), label: '' });
  updateLabels();
  saveMix();
  showMix();
}

function removeSection(id) {
  mixSections = mixSections.filter((s) => s.id !== id);
  updateLabels();
  saveMix();
  showMix();
}

function changeRepeat(id, delta) {
  const sec = mixSections.find((s) => s.id === id);
  if (!sec) return;
  sec.repeat = Math.max(1, sec.repeat + delta);
  saveMix();
  showMix();
}

function changeLineCount(id, delta) {
  const sec = mixSections.find((s) => s.id === id);
  if (!sec || sec.kind !== 'verse') return;
  sec.lineCount = Math.max(1, Math.min(16, (sec.lineCount ?? DEFAULT_LINE_COUNT) + delta));
  sec.lines = buildVerseLines(sec.lineCount, { min: sec.wordMin, max: sec.wordMax });
  saveMix();
  showMix();
}

function regenMix() {
  for (const sec of mixSections) {
    if (sec.kind === 'verse') sec.lines = buildVerseLines(sec.lineCount ?? DEFAULT_LINE_COUNT, { min: sec.wordMin, max: sec.wordMax });
  }
  saveMix();
  showMix();
}

function changeWordMin(id, delta) {
  const sec = mixSections.find((s) => s.id === id);
  if (!sec || sec.kind !== 'verse') return;
  sec.wordMin = Math.max(2, Math.min(sec.wordMax ?? OPEN_WORD_CAP, (sec.wordMin ?? DEFAULT_WORD_MIN) + delta));
  saveMix();
  showMix();
}

function changeWordMax(id, delta) {
  const sec = mixSections.find((s) => s.id === id);
  if (!sec || sec.kind !== 'verse') return;
  sec.wordMax = Math.max(sec.wordMin ?? 2, Math.min(OPEN_WORD_CAP, (sec.wordMax ?? DEFAULT_WORD_MAX) + delta));
  saveMix();
  showMix();
}

// Panel rendering ─────────────────────────────────────────────────────────────

function renderMixPanel() {
  mixListEl.innerHTML = '';
  if (!mixSections.length) {
    const empty = document.createElement('p');
    empty.className = 'mix-empty';
    empty.textContent = 'No sections yet — add a verse or break below.';
    mixListEl.appendChild(empty);
    return;
  }

  let songVersePos = 0;
  const seenVerseNums = new Set();

  for (const sec of mixSections) {
    const row = document.createElement('div');
    row.className = 'mix-row';
    row.draggable = true;
    row.dataset.id = String(sec.id);

    // Drag handle
    const handle = document.createElement('span');
    handle.className = 'mix-row__handle';
    handle.textContent = '⠿';
    handle.setAttribute('aria-hidden', 'true');
    row.appendChild(handle);

    // Label
    const label = document.createElement('span');
    label.className = 'mix-row__label';
    if (sec.kind === 'verse') {
      songVersePos++;
      const isCopy = seenVerseNums.has(sec.verseNum);
      seenVerseNums.add(sec.verseNum);

      const pos = document.createElement('span');
      pos.className = 'mix-row__pos';
      pos.textContent = `#${songVersePos}`;
      label.appendChild(pos);

      label.append(isCopy ? `↻ Verse ${sec.verseNum}` : `Verse ${sec.verseNum}`);
    } else {
      label.textContent = sec.label;
    }
    row.appendChild(label);

    if (sec.kind === 'verse') {
      // Line count control
      const dec = document.createElement('button');
      dec.className = 'mix-row__btn';
      dec.type = 'button';
      dec.dataset.action = 'decLines';
      dec.textContent = '−';
      row.appendChild(dec);

      const cnt = document.createElement('span');
      cnt.className = 'mix-row__count';
      cnt.textContent = `${sec.lineCount ?? DEFAULT_LINE_COUNT}`;
      row.appendChild(cnt);

      const inc = document.createElement('button');
      inc.className = 'mix-row__btn';
      inc.type = 'button';
      inc.dataset.action = 'incLines';
      inc.textContent = '+';
      row.appendChild(inc);

      // Words-per-line min control
      const wMinLabel = document.createElement('span');
      wMinLabel.className = 'mix-row__words-label';
      wMinLabel.textContent = 'W';
      row.appendChild(wMinLabel);

      const wMinDec = document.createElement('button');
      wMinDec.className = 'mix-row__btn';
      wMinDec.type = 'button';
      wMinDec.dataset.action = 'decWordMin';
      wMinDec.textContent = '−';
      row.appendChild(wMinDec);

      const wMinVal = document.createElement('span');
      wMinVal.className = 'mix-row__count';
      wMinVal.title = 'Min words per line';
      wMinVal.textContent = `${sec.wordMin ?? DEFAULT_WORD_MIN}`;
      row.appendChild(wMinVal);

      const wMinInc = document.createElement('button');
      wMinInc.className = 'mix-row__btn';
      wMinInc.type = 'button';
      wMinInc.dataset.action = 'incWordMin';
      wMinInc.textContent = '+';
      row.appendChild(wMinInc);

      const wSep = document.createElement('span');
      wSep.className = 'mix-row__words-sep';
      wSep.textContent = '–';
      row.appendChild(wSep);

      const wMaxDec = document.createElement('button');
      wMaxDec.className = 'mix-row__btn';
      wMaxDec.type = 'button';
      wMaxDec.dataset.action = 'decWordMax';
      wMaxDec.textContent = '−';
      row.appendChild(wMaxDec);

      const wMaxVal = document.createElement('span');
      wMaxVal.className = 'mix-row__count';
      wMaxVal.title = 'Max words per line';
      wMaxVal.textContent = `${sec.wordMax ?? DEFAULT_WORD_MAX}`;
      row.appendChild(wMaxVal);

      const wMaxInc = document.createElement('button');
      wMaxInc.className = 'mix-row__btn';
      wMaxInc.type = 'button';
      wMaxInc.dataset.action = 'incWordMax';
      wMaxInc.textContent = '+';
      row.appendChild(wMaxInc);

      const repeatBtn = document.createElement('button');
      repeatBtn.className = 'mix-row__btn';
      repeatBtn.type = 'button';
      repeatBtn.title = 'Repeat this verse';
      repeatBtn.dataset.action = 'repeat';
      repeatBtn.textContent = '↻';
      row.appendChild(repeatBtn);
    } else {
      // Break repeat control
      const dec = document.createElement('button');
      dec.className = 'mix-row__btn';
      dec.type = 'button';
      dec.dataset.action = 'dec';
      dec.textContent = '−';
      row.appendChild(dec);

      const cnt = document.createElement('span');
      cnt.className = 'mix-row__count';
      cnt.textContent = `×${sec.repeat}`;
      row.appendChild(cnt);

      const inc = document.createElement('button');
      inc.className = 'mix-row__btn';
      inc.type = 'button';
      inc.dataset.action = 'inc';
      inc.textContent = '+';
      row.appendChild(inc);
    }

    const removeBtn = document.createElement('button');
    removeBtn.className = 'mix-row__btn mix-row__btn--remove';
    removeBtn.type = 'button';
    removeBtn.title = 'Remove';
    removeBtn.dataset.action = 'remove';
    removeBtn.textContent = '×';
    row.appendChild(removeBtn);

    mixListEl.appendChild(row);
  }
}

// Panel event delegation ──────────────────────────────────────────────────────

mixListEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const row = btn.closest('.mix-row');
  if (!row) return;
  const id = Number(row.dataset.id);
  const action = btn.dataset.action;
  if (action === 'repeat') repeatSection(id);
  else if (action === 'remove') removeSection(id);
  else if (action === 'dec') changeRepeat(id, -1);
  else if (action === 'inc') changeRepeat(id, +1);
  else if (action === 'decLines') changeLineCount(id, -1);
  else if (action === 'incLines') changeLineCount(id, +1);
  else if (action === 'decWordMin') changeWordMin(id, -1);
  else if (action === 'incWordMin') changeWordMin(id, +1);
  else if (action === 'decWordMax') changeWordMax(id, -1);
  else if (action === 'incWordMax') changeWordMax(id, +1);
});

// Drag-and-drop reorder ───────────────────────────────────────────────────────

let dragId = null;
let dragOverId = null;

function clearDragClasses() {
  mixListEl.querySelectorAll('.mix-row--dragging, .mix-row--drag-over')
    .forEach((el) => el.classList.remove('mix-row--dragging', 'mix-row--drag-over'));
}

mixListEl.addEventListener('dragstart', (e) => {
  if (e.target.closest('button')) { e.preventDefault(); return; }
  const row = e.target.closest('.mix-row');
  if (!row) return;
  dragId = Number(row.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  row.classList.add('mix-row--dragging');
});

mixListEl.addEventListener('dragover', (e) => {
  if (dragId == null) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const row = e.target.closest('.mix-row');
  if (!row) return;
  const overId = Number(row.dataset.id);
  if (overId === dragId || overId === dragOverId) return;
  mixListEl.querySelectorAll('.mix-row--drag-over').forEach((el) => el.classList.remove('mix-row--drag-over'));
  dragOverId = overId;
  row.classList.add('mix-row--drag-over');
});

mixListEl.addEventListener('dragleave', (e) => {
  if (!mixListEl.contains(e.relatedTarget)) {
    mixListEl.querySelectorAll('.mix-row--drag-over').forEach((el) => el.classList.remove('mix-row--drag-over'));
    dragOverId = null;
  }
});

mixListEl.addEventListener('drop', (e) => {
  e.preventDefault();
  if (dragId != null && dragOverId != null && dragId !== dragOverId) {
    const fromIdx = mixSections.findIndex((s) => s.id === dragId);
    const toIdx = mixSections.findIndex((s) => s.id === dragOverId);
    if (fromIdx >= 0 && toIdx >= 0) {
      const [moved] = mixSections.splice(fromIdx, 1);
      mixSections.splice(toIdx, 0, moved);
      updateLabels();
      saveMix();
    }
  }
  dragId = null;
  dragOverId = null;
  clearDragClasses();
  renderMixPanel();
  showMix();
});

mixListEl.addEventListener('dragend', () => {
  dragId = null;
  dragOverId = null;
  clearDragClasses();
});

// Panel open/close ────────────────────────────────────────────────────────────

document.getElementById('settings').addEventListener('click', () => {
  renderMixPanel();
  updateDefaultBtn();
  panel.showModal();
});
document.getElementById('settings-close').addEventListener('click', () => panel.close());
panel.addEventListener('click', (e) => {
  const r = panel.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (!inside) panel.close();
});

document.getElementById('add-verse').addEventListener('click', addVerse);
document.getElementById('add-break').addEventListener('click', addBreak);

document.getElementById('set-default').addEventListener('click', setAsDefault);
document.getElementById('reset-to-default').addEventListener('click', resetToDefault);
document.getElementById('reset-default').addEventListener('click', resetDefault);



// ─── Transport ────────────────────────────────────────────────────────────────

const playBtn = document.getElementById('play');
function setPlaying(on) {
  playBtn.textContent = on ? '■ stop' : '▶ play';
  playBtn.classList.toggle('t-on', on);
}

let playing = false;
playBtn.addEventListener('click', async () => {
  if (!playing) {
    playing = true;
    setPlaying(true);
    try { await startBeat(); } catch { playing = false; setPlaying(false); }
  } else {
    stopBeat();
    playing = false;
    setPlaying(false);
  }
});

// Regen keeps the arrangement but generates fresh verse lyrics.
document.getElementById('regen').addEventListener('click', regenMix);
window.addEventListener('resize', scheduleLineFit);

// ─── Boot ─────────────────────────────────────────────────────────────────────

if (!loadMix()) initMix();
setTitle(currentHook);

const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
ready.then(showMix);
