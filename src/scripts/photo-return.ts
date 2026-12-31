// Remembers which photo listing (grid, city or map) a photo was opened from,
// so the photo page's Back link can return there at the same scroll position.
const KEY = 'photos:return';

interface Return {
  path: string;
  y: number;
  /** Whether the listing should restore its scroll position. Set by the Back link. */
  restore?: boolean;
}

function read(): Return | undefined {
  try {
    const saved = sessionStorage.getItem(KEY);
    return saved ? (JSON.parse(saved) as Return) : undefined;
  } catch {
    return undefined;
  }
}

function write(value: Return) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage can be blocked by the browser. The Back link then goes to the main photo grid.
  }
}

/**
 * Records this page and its scroll position when the visitor leaves, and restores the
 * scroll position if they come back with a photo's Back link. Call it on listing pages.
 */
export function trackListing() {
  const saved = read();
  if (saved?.restore && saved.path === location.pathname) {
    scrollTo(0, saved.y);
    write({ ...saved, restore: false });
  }
  addEventListener('pagehide', () => write({ path: location.pathname, y: scrollY }));
}

/** Points the Back link at the listing the visitor came from. Call it on photo pages. */
export function wireBackLink(link: HTMLAnchorElement) {
  const saved = read();
  if (saved) link.href = saved.path;
  link.addEventListener('click', () => {
    const current = read();
    if (current) write({ ...current, restore: true });
  });
}
