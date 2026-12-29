import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  // Files are named YYYY-MM-DD-<slug>.md; the slug comes from the name, the date from front matter.
  loader: glob({ pattern: '*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    /** Optional summary for listings and meta tags; defaults to the first paragraph. */
    description: z.string().optional(),
    /** Old URLs that should redirect here, e.g. paths from the Jekyll site. */
    aliases: z.array(z.string().regex(/^\/.*\/$/, 'expected a path like /old-slug/')).default([]),
    /** Atom entry id to keep, so feed readers don't re-show imported posts as new. */
    feedId: z.url().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
