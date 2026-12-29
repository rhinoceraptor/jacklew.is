export const navItems = [
  { href: '/', label: 'Home' },
  { href: '/blog/', label: 'Blog' },
  { href: '/photos/', label: 'Photos' },
  { href: '/projects/', label: 'Projects' },
  { href: '/resume/', label: 'Resume' },
  { href: '/about/', label: 'About' },
] as const;

/**
 * Whether a nav item is the current section. Blog also covers post pages,
 * which live under /YYYY/MM/; Photos covers everything under /photos/.
 */
export function isCurrent(pathname: string, href: string): boolean {
  const path = pathname.replace(/\/?$/, '/');
  if (href === '/blog/' && /^\/\d{4}\/\d{2}\//.test(path)) return true;
  if (href === '/photos/' && path.startsWith('/photos/')) return true;
  return path === href;
}
