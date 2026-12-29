import type { AstroIntegration } from 'astro';

/** Adds the font picker to Astro's dev toolbar, and a /demo specimen page (dev server only). */
export default function fontPicker(): AstroIntegration {
  return {
    name: 'font-picker',
    hooks: {
      'astro:config:setup': ({ addDevToolbarApp, command, injectRoute }) => {
        // A page with sample text in every font role, never built or deployed.
        if (command === 'dev') {
          injectRoute({ pattern: '/demo', entrypoint: new URL('./demo.astro', import.meta.url) });
        }
        addDevToolbarApp({
          id: 'font-picker',
          name: 'Fonts',
          icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19 8.5 5h1L15 19"/><path d="M5.2 14h7.6"/><path d="M17 11.5c.6-.8 1.5-1.2 2.4-1.2 1.6 0 2.6 1 2.6 2.6V19"/><path d="M22 15.4c-.9-.4-1.8-.5-2.7-.4-1.4.2-2.3 1-2.3 2.1 0 1.2 1 2 2.3 1.9 1.3-.1 2.2-1 2.7-2.1"/></svg>',
          entrypoint: new URL('./app.ts', import.meta.url),
        });
      },
    },
  };
}
