# Intelligence

A generative, stress-aligned word chant — an homage to Daft Punk's _Technologic_,
rendered as a printable **lyrics sheet**. Each verb takes an "it" tail; the hook
chants **intelligence**, shown as the logo. "Regenerate" makes a fresh song;
**play** runs the bundled backing track underneath.

The word "intelligence" is never typed on screen — the heading and every
break/outro line render `src/assets/logo.svg` (inline, so it inherits the text
color). The hook word itself is fixed and **not** configurable.

The rhythm per line:

```
tA-TUH ta-TU-ta-TU-ta-TU-ta-TU-ta-TU-ta tA-TUH-TUH
```

Multi-syllable words are stress-marked so their stressed syllable lands on a
strong beat. The one exception to the "it" tail is **whatchamacallit**, which
already ends in "it" — it holds the word on that beat instead of appending one.

## Backing track

A recreated **beat** (`src/assets/beat.mp3`) is bundled — the original
instrumental was copyrighted and has been removed. The **play** button in the
bottom-left loops the beat under the lyrics sheet; press again to stop. (A
matching **click** track, `src/assets/click.mp3`, is bundled for a future
metronome.)

## Per-word audio (scaffold)

Each word is meant to have its own snippet, spoken on the backing track's
**127 BPM** grid. The filenames are auto-derived (nothing to register per file)
and live in `src/assets/words/`:

| Word kind                  | File(s)                                         |
| -------------------------- | ----------------------------------------------- |
| 1- or 3+-syllable word     | `<slug>.mp3`                                    |
| 2-syllable word            | `<slug>_flat.mp3` **and** `<slug>_fall.mp3`     |
| the `"it"` tail            | `it_flat.mp3` / `it_fall.mp3`                   |
| the hook (_intelligence_)  | `hook.mp3`                                       |

`<slug>` is the display form lowercased, with accents stripped and hyphens
removed (`met-a-MOR-phose` → `metamorphose`, `flam-BÉ` → `flambe`). The **fall**
take is used only in a line's ending phrase (the 2-syllable resolver word and
its trailing "it"); **flat** is everywhere else — which is why only 2-syllable
words and "it" need two takes.

The naming, the slug rule, and the `BEAT = 60 / bpm` grid live in
[`src/audio.js`](src/audio.js). **Playback of the snippets is not wired yet** —
the **play** button loops the bare beat. Once the files exist in
`src/assets/words/`, the scheduler reads `audio.js` to fire each word on its
beat over the looping beat. Each word object also carries an `ssml` field
(per-syllable CMU phonemes split by `<break/>`) for a text-to-speech path.

### Alternate recording mode: mono + tailed words

If you want to avoid recording `it` as a separate clip, there is now an
alternate list in `recording-files-mono-tail.txt`.

This mode keeps:

- bare clips for monosyllables (for snap positions), and
- tailed clips for normal word uses (`word it` baked into each file).

Examples:

- `bake.mp3` -> `bake`
- `bake_it.mp3` -> `bake it`
- `action_it_flat.mp3` / `action_it_fall.mp3` -> `action it`

`NO_TAIL` words (like whatchamacallit) keep normal non-tailed naming.

## Develop

```bash
npm install
npm run generate:recording-lists
npm run dev      # local dev server with HMR
npm run build    # outputs a single self-contained dist/index.html
npm run preview  # serve the built output
```

Generate word snippets with ElevenLabs:

```bash
npm run generate:audio            # classic list (separate it files)
npm run generate:audio:mono-tail  # bare monos + per-word "word it" files
```

The build inlines all JS and CSS into one `dist/index.html`
(via `vite-plugin-singlefile`). Fraunces is loaded from Google Fonts.

## Source layout

| File              | Role                                                          |
| ----------------- | ------------------------------------------------------------- |
| `src/words.json`  | The word list (generated objects) + `bpm`.                    |
| `scripts/build-words.js` | Generates `words.json` from the marked source + phonemes. |
| `src/words.js`    | Loads `words.json`; the fixed hook and `NO_TAIL` exceptions.  |
| `src/audio.js`    | Snippet naming + the 127-BPM grid (playback scaffold).        |
| `src/parse.js`    | Parses entries into syllables/stress; builds the word pools.  |
| `src/generator.js`| Stress-aligned song generator → a structured lyrics sheet.    |
| `src/render.js`   | Renders the sheet; break lines show the logo.                |
| `src/main.js`     | Boot, the regenerate control, and the backing-track play.     |

## Adding words

`src/words.json` is generated — don't hand-edit it. Add words in
[`scripts/build-words.js`](scripts/build-words.js): a marked entry in the
`SOURCE` list (`"met-a-MOR-phose"` — hyphens split syllables, CAPS mark the
stressed one) plus a matching `PHON` entry (one ARPABET string per syllable).
Then run `node scripts/build-words.js` to rebuild the JSON. If a word already
ends in "it", add its uppercased display form to `NO_TAIL` in `src/words.js`.
Its audio file(s) follow the naming table above.
