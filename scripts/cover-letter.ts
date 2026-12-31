// Saves a cover letter as a PDF next to its Markdown file.
//
//   pnpm letter <name>     (all or part of the file name, e.g. "acme")
//
// Letters are kept outside this repo; see "Cover letters" in README.md.
import { writeFile } from 'node:fs/promises';
import { dev } from 'astro';
import { letterPath, lettersDir, listLetters } from '../src/dev/cover-letters/letters.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Lists the letters that can be chosen, for error messages. */
function describeLetters(letters: string[]): string {
  if (letters.length === 0) return `No letters (YYYY-MM-DD-name.md) in ${lettersDir()}`;
  return [`Letters in ${lettersDir()}:`, ...letters.map((letter) => `  ${letter}`)].join('\n');
}

/** Finds the one letter whose name contains `query`. An exact match always wins. */
function findLetter(letters: string[], query: string): string {
  if (letters.includes(query)) return query;
  const matches = letters.filter((letter) => letter.includes(query));
  if (matches.length !== 1) {
    fail(`"${query}" matches ${matches.length} letters.\n\n${describeLetters(letters)}`);
  }
  return matches[0];
}

const query = process.argv[2];
const letters = listLetters();
if (!query) fail(`Usage: pnpm letter <name>\n\n${describeLetters(letters)}`);
const name = findLetter(letters, query);

// Start a separate dev server on a free port, so this works whether or not `pnpm dev`
// is already running.
const server = await dev({
  logLevel: 'warn',
  devToolbar: { enabled: false },
  server: { host: '127.0.0.1', port: 0 },
});
try {
  const url = `http://127.0.0.1:${server.address.port}/cover-letters/${encodeURIComponent(name)}.pdf`;
  const response = await fetch(url);
  if (response.ok) {
    const pdfPath = letterPath(name, 'pdf');
    await writeFile(pdfPath, Buffer.from(await response.arrayBuffer()));
    console.log(`Wrote ${pdfPath}`);
  } else {
    console.error(await response.text());
    process.exitCode = 1;
  }
} finally {
  await server.stop();
}
