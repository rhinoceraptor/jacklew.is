// Remembers which photo listing (grid, city or map) a photo was opened from,
// so the photo page's Back link can return there at the same scroll position.
const KEY = 'photos:return';

interface Return {
  path: string;
  y: number;
  /** Set when leaving via Back, so the listing knows to restore its scroll. */
  restore?: boolean;
}

function read(): Return | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

function write(value: Return) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {}
}

/** Call on listing pages: records this page on leave, restores scroll on return. */
export function trackListing() {
  const saved = read();
  if (saved?.restore && saved.path === location.pathname) {
    scrollTo(0, saved.y);
    write({ ...saved, restore: false });
  }
  addEventListener('pagehide', () => write({ path: location.pathname, y: scrollY }));
}

/** Call on photo pages: points the Back link at the listing it came from. */
export function wireBackLink(link: HTMLAnchorElement) {
  const saved = read();
  if (saved) link.href = saved.path;
  link.addEventListener('click', () => {
    const current = read();
    if (current) write({ ...current, restore: true });
  });
}
