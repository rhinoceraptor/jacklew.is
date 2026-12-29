// Saves a cover letter as a PDF next to its Markdown file.
//
//   pnpm letter <name>     (all or part of the file name, e.g. "acme")
//
// Letters live outside this repo; see "Cover letters" in README.md.
import { writeFile } from 'node:fs/promises';
import { dev } from 'astro';
import { letterPath, lettersDir, listLetters } from '../src/dev/cover-letters/letters.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const query = process.argv[2];
const letters = listLetters();
const available = letters.length
  ? `Letters in ${lettersDir()}:\n${letters.map((l) => `  ${l}`).join('\n')}`
  : `No letters (YYYY-MM-DD-name.md) in ${lettersDir()}`;
if (!query) fail(`Usage: pnpm letter <name>\n\n${available}`);

const matches = letters.includes(query) ? [query] : letters.filter((l) => l.includes(query));
if (matches.length !== 1) fail(`"${query}" matches ${matches.length} letters.\n\n${available}`);
const [name] = matches;

// A dev server of its own, on a free port, so `pnpm dev` can be running or not.
const server = await dev({
  logLevel: 'warn',
  devToolbar: { enabled: false },
  server: { host: '127.0.0.1', port: 0 },
});
try {
  const url = `http://127.0.0.1:${server.address.port}/cover-letters/${encodeURIComponent(name)}.pdf`;
  const response = await fetch(url);
  if (response.ok) {
    await writeFile(letterPath(name, 'pdf'), Buffer.from(await response.arrayBuffer()));
    console.log(`Wrote ${letterPath(name, 'pdf')}`);
  } else {
    console.error(await response.text());
    process.exitCode = 1;
  }
} finally {
  await server.stop();
}
