// Atom feed at the same URL as the old Jekyll site's, so existing subscribers
// keep working. Imported posts keep their old entry ids (`feedId`).
import type { APIRoute } from 'astro';
import { getPosts, postExcerpt, postPath } from '../lib/posts';

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

export const GET: APIRoute = async ({ site }) => {
  const posts = await getPosts();
  const feedUrl = new URL('/feed.xml', site);
  // The Jekyll feed's id; readers that key on it keep treating this as the same feed.
  const feedId = 'https://www.jacklew.is/feed.xml';
  const updated = posts[0]?.data.date ?? new Date();

  const entries = posts.map((post) => {
    const url = new URL(postPath(post), site).href;
    const date = post.data.date.toISOString();
    return `  <entry>
    <title type="html">${escape(post.data.title)}</title>
    <link href="${url}" rel="alternate" type="text/html"/>
    <id>${escape(post.data.feedId ?? url)}</id>
    <published>${date}</published>
    <updated>${date}</updated>
    <summary type="html">${escape(postExcerpt(post))}</summary>
    <content type="html" xml:base="${url}">${escape(post.rendered?.html ?? '')}</content>
  </entry>`;
  });

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Jack Lewis</title>
  <link href="${feedUrl}" rel="self" type="application/atom+xml"/>
  <link href="${new URL('/blog/', site)}" rel="alternate" type="text/html"/>
  <id>${feedId}</id>
  <updated>${updated.toISOString()}</updated>
  <author><name>Jack Lewis</name></author>
${entries.join('\n')}
</feed>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } });
};
