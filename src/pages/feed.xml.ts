// Atom feed at the same URL as the old Jekyll site's, so existing subscribers
// keep working. Imported posts keep their old entry ids (`feedId`).
import type { APIRoute } from 'astro';
import { getPosts, postExcerpt, postPath } from '../lib/posts';

function escapeXml(s: string): string {
  return s
    .replaceAll('&', '&amp;') // first, so it doesn't escape the entities added below
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export const GET: APIRoute = async ({ site }) => {
  const posts = await getPosts();
  const feedUrl = new URL('/feed.xml', site);
  // This is the id of the old Jekyll feed, so that feed readers treat this as the same feed.
  const feedId = 'https://www.jacklew.is/feed.xml';
  const updated = posts[0]?.data.date ?? new Date();

  const entries = posts.map((post) => {
    const url = new URL(postPath(post), site).href;
    const date = post.data.date.toISOString();
    return `  <entry>
    <title type="html">${escapeXml(post.data.title)}</title>
    <link href="${url}" rel="alternate" type="text/html"/>
    <id>${escapeXml(post.data.feedId ?? url)}</id>
    <published>${date}</published>
    <updated>${date}</updated>
    <summary type="html">${escapeXml(postExcerpt(post))}</summary>
    <content type="html" xml:base="${url}">${escapeXml(post.rendered?.html ?? '')}</content>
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
