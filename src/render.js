/* ============================================================================
   RENDER — lay the generated song out as a static lyrics sheet. No animation,
   no timing: just labelled stanzas of text.
============================================================================ */
const sheetEl = document.getElementById('sheet');

// Repeats are spelled out, never annotated with "×N" — like the original sheet.
// A verse repeats as separate stanzas; a break/outro repeats its lines inline.
export function renderSheet(sheet) {
  sheetEl.innerHTML = '';
  const repeat = (n) => Array.from({ length: n });
  let verseCount = 0;

  for (const sec of sheet.sections) {
    const stanzas = sec.kind === 'verse'
      ? repeat(sec.repeat).map(() => sec.lines)               // each pass is its own stanza
      : [repeat(sec.repeat).flatMap(() => sec.lines)];        // one stanza, lines repeated

    stanzas.forEach((lines, i) => {
      const block = document.createElement('section');
      block.className = 'block ' + sec.kind;

      if (i === 0) {
        const label = document.createElement('h2');
        label.className = 'label';
        label.textContent = sec.kind === 'verse' ? `Verse ${++verseCount}` : sec.label;
        block.appendChild(label);
      }

      // Break/outro hooks are plain text so users can select/copy "Intelligence".
      for (const line of lines) {
        const p = document.createElement('p');
        if (sec.kind === 'break') {
          p.className = 'line hook';
          p.textContent = line;
        } else {
          p.className = 'line';
          p.textContent = line;
        }
        block.appendChild(p);
      }
      sheetEl.appendChild(block);
    });
  }
}
