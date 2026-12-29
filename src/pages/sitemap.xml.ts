// Sitemap at the same URL as the old Jekyll site's.
import type { APIRoute } from 'astro';
import { cityPath, getCities, getPhotos, photoPath } from '../lib/photos';
import { getPosts, postPath } from '../lib/posts';

export const GET: APIRoute = async ({ site }) => {
  const posts = await getPosts();
  const pages = [
    '/',
    '/blog/',
    '/resume/',
    '/about/',
    '/projects/',
    '/photos/',
    '/photos/map/',
    ...posts.map(postPath),
    ...getCities().map(({ city }) => cityPath(city)),
    ...getPhotos().map(photoPath),
  ];
  const urls = pages.map((path) => `  <url><loc>${new URL(path, site)}</loc></url>`).join('\n');
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
