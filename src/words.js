import data from './words.json' with { type: 'json' };
export const WORDS = data.words;
export const BPM = data.bpm;
export const HOOK = {
  word: 'cybernetic',
  syllables: 4,
  syllabized: 'cy-ber-net-ic',
  stress: 2,
  ssml: 'cy<break time="472.44ms"/>ber<break time="472.44ms"/>net<break time="472.44ms"/>ic',
};
/**
 * Words that already end in "it": their built-in final "it" IS the tail beat, so no
 * separate "IT" is appended and they reserve one fewer beat than their syllable+tail count
 * would suggest (see beatsOf in generator.js). Match the parsed, uppercased display form.
 * Otherwise the line comes up a beat short. Match the parsed, uppercased display form.
 */
export const NO_TAIL = new Set(['WHATCHAMACALLIT']);
