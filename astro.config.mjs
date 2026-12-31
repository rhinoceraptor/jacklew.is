// @ts-check
import { defineConfig, envField, fontProviders } from 'astro/config';
import coverLetters from './src/dev/cover-letters/integration';
import fontPicker from './src/dev/font-picker/integration';
import resumePdf from './src/integrations/resume-pdf';
import { copyCommands } from './src/markdown/copy-commands';

// Path to a font file in a Fontsource npm package. Using the packages pins the fonts in the
// lockfile and means that builds don't need the network. We only use the Latin subsets.
/** @param {string} pkg @param {string} file */
const fontFile = (pkg, file) => `@fontsource${pkg}/files/${file}.woff2`;

export default defineConfig({
  site: 'https://jacklew.is',
  trailingSlash: 'ignore',
  // The font picker and cover letter previews only run in the dev server.
  integrations: [fontPicker(), coverLetters(), resumePdf()],
  env: {
    schema: {
      // Google Analytics measurement ID. Analytics are off unless this is set (see README.md).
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
        // The "opsz" files support optical sizing, which adjusts the letter shapes to suit
        // the font size.
        variants: [
          {
            weight: '200 900',
            style: 'normal',
            src: [fontFile('-variable/source-serif-4', 'source-serif-4-latin-opsz-normal')],
          },
          {
            weight: '200 900',
            style: 'italic',
            src: [fontFile('-variable/source-serif-4', 'source-serif-4-latin-opsz-italic')],
          },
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
          {
            weight: '200 900',
            style: 'normal',
            src: [fontFile('-variable/source-code-pro', 'source-code-pro-latin-wght-normal')],
          },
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
