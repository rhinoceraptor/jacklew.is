import { getImage } from 'astro:assets';
import { type CollectionEntry, getCollection } from 'astro:content';

// Post images live next to the posts (src/content/posts/images/<slug>/...).
const postImages = import.meta.glob<{ default: ImageMetadata }>('/src/content/posts/images/**/*.{jpg,jpeg,png,webp}', {
  eager: true,
});

export type Post = CollectionEntry<'posts'>;

/** Published posts, newest first. Drafts show up in dev only. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', (p) => import.meta.env.DEV || !p.data.draft);
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

export function postSlug(post: Post): string {
  return post.id.replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

/** Canonical path: /YYYY/MM/<slug>/ */
export function postPath(post: Post): string {
  const { date } = post.data;
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `/${date.getUTCFullYear()}/${month}/${postSlug(post)}/`;
}

/** The post's first image as a JPEG for link previews (social sites want JPEG/PNG). */
export async function postImage(post: Post): Promise<{ src: string; alt: string } | undefined> {
  const match = (post.body ?? '').match(/!\[([^\]]*)\]\(([^)\s]+)/);
  if (!match) return undefined;
  const [, alt, src] = match;
  if (/^https?:/.test(src)) return { src, alt };
  // Relative paths start from the posts folder, e.g. ./images/<slug>/photo.jpg.
  const local = postImages[`/src/content/posts/${src.replace(/^\.\//, '')}`]?.default;
  if (!local) return undefined;
  const image = await getImage({ src: local, width: 1200, format: 'jpg' });
  return { src: image.src, alt };
}

/** The post's description, or its first paragraph of prose as plain text. */
export function postExcerpt(post: Post, maxLength = 220): string {
  if (post.data.description) return post.data.description;
  const withoutCodeBlocks = (post.body ?? '').replace(/^```[\s\S]*?^```/gm, '');
  // Skip headings, images, code and lists.
  const paragraph =
    withoutCodeBlocks
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find((p) => p && !/^(#|!\[|```|[-*] |\d+\. )/.test(p)) ?? '';
  const text = paragraph
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links, keeping their text
    .replace(/[`*_]/g, '') // code and emphasis markers
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLength) return text;
  // Cut at the last space that fits, so words stay whole.
  const truncated = text.slice(0, text.lastIndexOf(' ', maxLength));
  return truncated.replace(/[,;:]$/, '') + '…';
}
