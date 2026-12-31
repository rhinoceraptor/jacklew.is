// Renders /resume/ to a one-page PDF with headless Chromium.
//
//   dev:   served on request at /JackLewisResume.pdf, rendered from the live dev server
//   build: written to dist/JackLewisResume.pdf, and the build fails if it isn't one page
//
// Set CHROMIUM_PATH to choose the browser (default: `chromium` on PATH).
import { writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AstroIntegration } from 'astro';
import { renderPdf } from '../lib/pdf.ts';

const FILENAME = 'JackLewisResume.pdf';
const PAGE_PATH = '/resume/';

function tooLongMessage(pages: number): string {
  return `${FILENAME} is ${pages} pages; it must fit on one. Trim highlights or tighten print styles.`;
}

export default function resumePdf(): AstroIntegration {
  return {
    name: 'resume-pdf',
    hooks: {
      'astro:server:setup': ({ server, logger }) => {
        async function serveResumePdf(req: IncomingMessage, res: ServerResponse) {
          try {
            const origin = `http://${req.headers.host}`;
            const { pdf, pages } = await renderPdf(async (page) => {
              await page.goto(new URL(PAGE_PATH, origin).href, { waitUntil: 'networkidle' });
            });
            // Only log this in dev, so you can still look at the PDF while fixing it.
            if (pages !== 1) logger.error(tooLongMessage(pages));
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Cache-Control', 'no-store');
            res.end(pdf);
          } catch (err) {
            logger.error(`Couldn't render ${FILENAME}: ${String(err)}`);
            res.statusCode = 500;
            res.end(String(err));
          }
        }

        server.middlewares.use(`/${FILENAME}`, (req, res) => {
          void serveResumePdf(req, res);
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        // Answer the browser's requests with the built files, so there's no need to run an
        // HTTP server. The hostname is made up.
        const origin = 'http://resume.local';
        const { pdf, pages } = await renderPdf(async (page) => {
          await page.route(`${origin}/**`, (route) => {
            let path = new URL(route.request().url()).pathname;
            if (path.endsWith('/')) path += 'index.html';
            return route.fulfill({ path: new URL(`.${path}`, dir).pathname });
          });
          await page.goto(new URL(PAGE_PATH, origin).href, { waitUntil: 'networkidle' });
        });
        await writeFile(new URL(FILENAME, dir), pdf);
        logger.info(`wrote ${FILENAME} (${pages} page${pages === 1 ? '' : 's'})`);
        if (pages !== 1) {
          logger.error(tooLongMessage(pages));
          throw new Error(`${FILENAME} must fit on one page`);
        }
      },
    },
  };
}
