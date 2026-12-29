// Renders /resume/ to a one-page PDF with headless Chromium.
//
//   dev:   served on request at /JackLewisResume.pdf, rendered from the live dev server
//   build: written to dist/JackLewisResume.pdf; the build fails if it isn't one page
//
// Env:
//   CHROMIUM_PATH  browser to drive (default: `chromium` on PATH)
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import type { AstroIntegration, AstroIntegrationLogger } from 'astro';
import { PDFDocument } from 'pdf-lib';
import { chromium, type Page } from 'playwright-core';

const FILENAME = 'JackLewisResume.pdf';
const PAGE_PATH = '/resume/';

async function launch() {
  const executablePath =
    process.env.CHROMIUM_PATH ?? execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim();
  // A stray LD_LIBRARY_PATH can load libraries built against a different glibc
  // than the browser's, which makes it exit at startup.
  const { LD_LIBRARY_PATH: _ignored, ...env } = process.env;
  return chromium.launch({ executablePath, env: env as Record<string, string> });
}

/** Loads the resume page via `prepare` and prints it, with the page's print styles. */
async function render(prepare: (page: Page) => Promise<void>): Promise<{ pdf: Buffer; pages: number }> {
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

function checkPages(pages: number, logger: AstroIntegrationLogger): boolean {
  if (pages === 1) return true;
  logger.error(`${FILENAME} is ${pages} pages; it must fit on one. Trim highlights or tighten print styles.`);
  return false;
}

export default function resumePdf(): AstroIntegration {
  return {
    name: 'resume-pdf',
    hooks: {
      'astro:server:setup': ({ server, logger }) => {
        server.middlewares.use(`/${FILENAME}`, async (req, res) => {
          try {
            const origin = `http://${req.headers.host}`;
            const { pdf, pages } = await render(async (page) => {
              await page.goto(new URL(PAGE_PATH, origin).href, { waitUntil: 'networkidle' });
            });
            checkPages(pages, logger);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Cache-Control', 'no-store');
            res.end(pdf);
          } catch (err) {
            logger.error(`Couldn't render ${FILENAME}: ${err}`);
            res.statusCode = 500;
            res.end(String(err));
          }
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        // Serve the built files straight from disk; no HTTP server needed.
        const origin = 'http://resume.local';
        const { pdf, pages } = await render(async (page) => {
          await page.route(`${origin}/**`, (route) => {
            let path = new URL(route.request().url()).pathname;
            if (path.endsWith('/')) path += 'index.html';
            return route.fulfill({ path: new URL(`.${path}`, dir).pathname });
          });
          await page.goto(new URL(PAGE_PATH, origin).href, { waitUntil: 'networkidle' });
        });
        await writeFile(new URL(FILENAME, dir), pdf);
        logger.info(`wrote ${FILENAME} (${pages} page${pages === 1 ? '' : 's'})`);
        if (!checkPages(pages, logger)) throw new Error(`${FILENAME} must fit on one page`);
      },
    },
  };
}
