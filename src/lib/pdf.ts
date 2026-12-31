// Prints pages to PDF with headless Chromium.
import { PDFDocument } from 'pdf-lib';
import type { Page } from 'playwright-core';
import { launchChromium } from './chromium.ts';

/** Calls `prepare` to load a page, then prints it using the page's print styles. */
export async function renderPdf(prepare: (page: Page) => Promise<void>): Promise<{ pdf: Buffer; pages: number }> {
  const browser = await launchChromium();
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
