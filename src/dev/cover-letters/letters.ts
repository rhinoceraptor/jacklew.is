// Finds and validates cover letters. This repo is public, so they're kept outside it, in
// the folder set by COVER_LETTERS_DIR in the environment or .env (default: ../cover-letters).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const FILE = /^(\d{4}-\d{2}-\d{2})-.+\.md$/;

const FrontMatter = z.strictObject({
  company: z.string(),
  role: z.string().optional(),
  /** Address block, which can span several lines; defaults to the company. */
  recipient: z.string().optional(),
  greeting: z.string().default('Dear Hiring Manager,'),
  closing: z.string().default('Sincerely,'),
});

export function lettersDir(): string {
  const env = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
  const dir = process.env.COVER_LETTERS_DIR || env.COVER_LETTERS_DIR || '../cover-letters';
  return resolve(dir.replace(/^~(?=\/|$)/, homedir()));
}

/** Letter names (file names without .md), newest first. */
export function listLetters(): string[] {
  const dir = lettersDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => FILE.test(f))
    .map((f) => f.slice(0, -'.md'.length))
    .sort()
    .reverse();
}

export const letterPath = (name: string, ext: 'md' | 'pdf') => join(lettersDir(), `${name}.${ext}`);

/** The date in a letter's file name. */
export const letterDate = (name: string) => new Date(name.slice(0, 10));

export function parseFrontMatter(name: string, frontmatter: unknown) {
  const result = FrontMatter.safeParse(frontmatter);
  if (!result.success) throw new Error(`${name}.md front matter:\n${z.prettifyError(result.error)}`);
  return result.data;
}
