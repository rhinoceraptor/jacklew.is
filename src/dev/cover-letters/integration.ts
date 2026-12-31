import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AstroIntegration } from 'astro';
import { renderPdf } from '../../lib/pdf.ts';
import { listLetters } from './letters.ts';

/**
 * Previews private cover letters at /cover-letters/, and as PDFs at
 * /cover-letters/<name>.pdf. Dev server only: never built or deployed.
 */
export default function coverLetters(): AstroIntegration {
  return {
    name: 'cover-letters',
    hooks: {
      'astro:config:setup': ({ command, injectRoute }) => {
        if (command !== 'dev') return;
        injectRoute({ pattern: '/cover-letters', entrypoint: new URL('./index.astro', import.meta.url) });
        injectRoute({ pattern: '/cover-letters/[name]', entrypoint: new URL('./letter.astro', import.meta.url) });
      },

      'astro:server:setup': ({ server, logger }) => {
        async function serveLetterPdf(req: IncomingMessage, res: ServerResponse, next: () => void) {
          try {
            const file = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname.slice(1));
            const name = file.replace(/\.pdf$/, '');
            if (name === file || !listLetters().includes(name)) {
              next();
              return;
            }
            const { pdf, pages } = await renderPdf(async (page) => {
              const url = `http://${req.headers.host}/cover-letters/${encodeURIComponent(name)}/`;
              const response = await page.goto(url, { waitUntil: 'networkidle' });
              if (!response?.ok()) throw new Error(`${url} returned ${response?.status()}; open it to see why`);
            });
            if (pages > 1) logger.warn(`${name} is ${pages} pages; it should fit on one.`);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', 'inline; filename="JackLewisCoverLetter.pdf"');
            res.setHeader('Cache-Control', 'no-store');
            res.end(pdf);
          } catch (err) {
            logger.error(`Couldn't serve /cover-letters${req.url}: ${String(err)}`);
            res.statusCode = 500;
            res.end(String(err));
          }
        }

        server.middlewares.use('/cover-letters', (req, res, next) => {
          void serveLetterPdf(req, res, next);
        });
      },
    },
  };
}
