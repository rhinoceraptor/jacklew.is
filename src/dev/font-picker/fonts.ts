// Free (SIL Open Font License) candidates for the dev font picker, all on Google
// Fonts and Fontsource. A pick can be made permanent by installing its Fontsource
// package and adding it to `fonts` in astro.config.mjs.

export interface Candidate {
  family: string;
  /** Why it's on the list. */
  note: string;
}

export interface Group {
  label: string;
  generic: 'serif' | 'sans-serif' | 'monospace';
  fonts: Candidate[];
}

/** Plain-spoken serifs with some character, in the spirit of Untitled Serif. */
const serif: Group = {
  label: 'Serif',
  generic: 'serif',
  fonts: [
    { family: 'Source Serif 4', note: 'current; sturdy, optical sizes' },
    { family: 'IBM Plex Serif', note: 'engineered and plain; closest in spirit to Untitled' },
    { family: 'Newsreader', note: 'contemporary news text, optical sizes' },
    { family: 'Literata', note: 'warm book face, optical sizes' },
    { family: 'Roboto Serif', note: 'neutral and modern, optical sizes' },
    { family: 'Piazzolla', note: 'compact and crisp, sharp details' },
    { family: 'Petrona', note: 'calligraphic hints, still quiet' },
    { family: 'Brygada 1918', note: 'revived 1918 Polish text face' },
    { family: 'Spectral', note: 'light, elegant, made for screens' },
    { family: 'Charis SIL', note: 'Bitstream Charter, extended' },
    { family: 'Gelasio', note: 'Georgia-like proportions' },
    { family: 'Crimson Pro', note: 'Garamond-ish book face' },
    { family: 'Alegreya', note: 'literary, a little lively' },
    { family: 'Besley', note: 'Clarendon; the boldest of the list' },
    { family: 'Lora', note: 'brushed curves, familiar' },
  ],
};

const sans: Group = {
  label: 'Sans',
  generic: 'sans-serif',
  fonts: [
    { family: 'Source Sans 3', note: 'pairs with Source Serif' },
    { family: 'IBM Plex Sans', note: 'pairs with Plex Serif' },
    { family: 'Inter', note: 'neutral UI workhorse' },
    { family: 'Geist', note: 'crisp Swiss-style grotesk' },
    { family: 'Instrument Sans', note: 'slightly narrow grotesk' },
    { family: 'Schibsted Grotesk', note: 'newspaper grotesk with character' },
    { family: 'Hanken Grotesk', note: 'friendly, open' },
    { family: 'Public Sans', note: 'plain and neutral' },
    { family: 'Work Sans', note: 'early-grotesk flavour' },
    { family: 'DM Sans', note: 'low-contrast geometric' },
    { family: 'Figtree', note: 'clean geometric' },
    { family: 'Albert Sans', note: 'Scandinavian geometric' },
    { family: 'Familjen Grotesk', note: 'quirky grotesk details' },
    { family: 'Atkinson Hyperlegible Next', note: 'built for legibility' },
  ],
};

const mono: Group = {
  label: 'Mono',
  generic: 'monospace',
  fonts: [
    { family: 'Source Code Pro', note: 'current; pairs with Source' },
    { family: 'IBM Plex Mono', note: 'pairs with Plex' },
    { family: 'JetBrains Mono', note: 'tall, very readable' },
    { family: 'Geist Mono', note: 'pairs with Geist' },
    { family: 'DM Mono', note: 'soft, light' },
    { family: 'Red Hat Mono', note: 'compact, rounded' },
    { family: 'Spline Sans Mono', note: 'quirky grotesk mono' },
    { family: 'Fira Code', note: 'popular coding font' },
  ],
};

export const roles = [
  { prop: '--font-display', label: 'Headings', groups: [serif, sans] },
  { prop: '--font-text', label: 'Text', groups: [serif, sans] },
  { prop: '--font-ui', label: 'Labels, dates, nav', groups: [serif, sans] },
  { prop: '--font-mono', label: 'Mono', groups: [mono] },
];

export const STORAGE_KEY = 'dev-fonts';

/** CSS value for a candidate, e.g. `'Newsreader', serif`. */
export const fontStack = (family: string, group: Group) => `'${family}', ${group.generic}`;

/** URL of a Google Fonts stylesheet with the first family in each of the font stacks. */
export function stylesheetUrl(stacks: string[]) {
  // The v1 API ignores weights that a family doesn't have, so we can request the full
  // range for all of them.
  const weights = '200,300,400,500,600,700,200i,300i,400i,500i,600i,700i';
  const families: string[] = [];
  for (const stack of stacks) {
    const family = /^'([^']+)'/.exec(stack)?.[1];
    if (family) families.push(`${family.replaceAll(' ', '+')}:${weights}`);
  }
  return `https://fonts.googleapis.com/css?family=${families.join('|')}&display=swap`;
}
