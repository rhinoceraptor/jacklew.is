// @ts-check
import { defineConfig, envField, fontProviders } from 'astro/config';
import coverLetters from './src/dev/cover-letters/integration';
import fontPicker from './src/dev/font-picker/integration';
import resumePdf from './src/integrations/resume-pdf';
import { copyCommands } from './src/markdown/copy-commands';

// Fonts are open source (OFL) and come from their Fontsource npm packages, so they're
// pinned in the lockfile and builds never need the network. Latin subset only.
/** @param {string} pkg @param {string} file */
const fontFile = (pkg, file) => `@fontsource${pkg}/files/${file}.woff2`;

export default defineConfig({
  site: 'https://jacklew.is',
  trailingSlash: 'ignore',
  // A dev toolbar app for trying free fonts and cover letter previews (both dev server
  // only), and the resume PDF.
  integrations: [fontPicker(), coverLetters(), resumePdf()],
  env: {
    schema: {
      // Google Analytics measurement ID; analytics stay off until it's set (see README.md).
      PUBLIC_GA_MEASUREMENT_ID: envField.string({
        context: 'client',
        access: 'public',
        optional: true,
        startsWith: 'G-',
      }),
    },
  },
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Source Serif 4',
      cssVariable: '--font-source-serif',
      fallbacks: ['Georgia', 'serif'],
      options: {
        // The optical-size builds: letterforms adapt from small captions to large headings.
        variants: [
          { weight: '200 900', style: 'normal', src: [fontFile('-variable/source-serif-4', 'source-serif-4-latin-opsz-normal')] },
          { weight: '200 900', style: 'italic', src: [fontFile('-variable/source-serif-4', 'source-serif-4-latin-opsz-italic')] },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Source Code Pro',
      cssVariable: '--font-source-code',
      fallbacks: ['monospace'],
      options: {
        variants: [
          { weight: '200 900', style: 'normal', src: [fontFile('-variable/source-code-pro', 'source-code-pro-latin-wght-normal')] },
        ],
      },
    },
  ],
  image: {
    // Images in Markdown (blog posts) get a srcset of sizes up to their own width.
    layout: 'constrained',
  },
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      defaultColor: false,
      transformers: [copyCommands()],
    },
  },
});
