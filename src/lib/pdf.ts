// Prints pages to PDF with headless Chromium (CHROMIUM_PATH, or `chromium` on PATH).
import { execFileSync } from 'node:child_process';
import { PDFDocument } from 'pdf-lib';
import { chromium, type Page } from 'playwright-core';

async function launch() {
  const executablePath =
    process.env.CHROMIUM_PATH ?? execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim();
  // A stray LD_LIBRARY_PATH can load libraries built against a different glibc
  // than the browser's, which makes it exit at startup.
  const { LD_LIBRARY_PATH: _ignored, ...env } = process.env;
  return chromium.launch({ executablePath, env: env as Record<string, string> });
}

/** Loads a page via `prepare` and prints it, with the page's print styles. */
export async function renderPdf(prepare: (page: Page) => Promise<void>): Promise<{ pdf: Buffer; pages: number }> {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await prepare(page);
    await page.evaluate(() => document.fonts.ready);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const pages = (await PDFDocument.load(pdf)).getPageCount();
    return { pdf, pages };
  } finally {
    await browser.close();
  }
}
