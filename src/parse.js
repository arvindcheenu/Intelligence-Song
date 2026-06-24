/* ============================================================================
   PARSING — turn a word object (see words.json) into the runtime shape the
   generator/audio layers use: { display, syls[], stress, noTail, ssml }.

   The source is now fully structured — each entry already carries its
   `syllabized` form, syllable `stress` index, and per-syllable `ssml`. The
   display form is the uppercased syllables joined (e.g. "po-ta-to" ->
   "POTATO"); `syls` is that broken back out, one uppercased syllable each.
============================================================================ */
import { WORDS, HOOK, NO_TAIL } from './words.js';

export function parse(entry) {
  const syls = entry.syllabized.split('-').map((s) => s.toUpperCase());
  const display = syls.join('');
  return { display, syls, stress: entry.stress, noTail: NO_TAIL.has(display), ssml: entry.ssml };
}

export const POOL = WORDS.map(parse);
export const MONO = POOL.filter((w) => w.syls.length === 1); // snaps + drivers
export const HOOKW = parse(HOOK);
// Resolver/opening pools depend on the stress mask, so they live in generator.js.
