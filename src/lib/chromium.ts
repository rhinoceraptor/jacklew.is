// Launches headless Chromium, for printing PDFs and rendering photo maps.
import { execFileSync } from 'node:child_process';
import { type Browser, chromium } from 'playwright-core';

/** Launches the browser at CHROMIUM_PATH or, if that isn't set, `chromium` on PATH. */
export async function launchChromium(): Promise<Browser> {
  const executablePath =
    process.env.CHROMIUM_PATH ?? execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim();
  // A stray LD_LIBRARY_PATH can load libraries built against a different glibc
  // than the browser's, which makes it exit at startup.
  const { LD_LIBRARY_PATH: _ignored, ...env } = process.env;
  return chromium.launch({ executablePath, env: env as Record<string, string> });
}
