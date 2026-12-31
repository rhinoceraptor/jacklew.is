// Dev toolbar app for trying free fonts in each role (headings, text, labels,
// mono). Fonts load from Google Fonts on demand. Choices are saved to
// localStorage and re-applied before first paint by the inline script in
// Base.astro, so they survive navigation and reloads.
import { defineToolbarApp } from 'astro/toolbar';
import { fontStack, roles, STORAGE_KEY, stylesheetUrl } from './fonts';

function readSaved(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function save(saved: Record<string, string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    // Save the stylesheet URL too, so Base.astro's inline script doesn't have to rebuild it.
    localStorage.setItem(`${STORAGE_KEY}-href`, stylesheetUrl(Object.values(saved)));
  } catch {
    // Storage can be blocked by the browser. The fonts just won't be remembered.
  }
}

/** Loads the picked families from Google Fonts, or removes the stylesheet if there are none. */
function loadStylesheet(saved: Record<string, string>) {
  let link = document.getElementById('dev-fonts') as HTMLLinkElement | null;
  const stacks = Object.values(saved);
  if (stacks.length === 0) {
    link?.remove();
    return;
  }
  if (!link) {
    link = Object.assign(document.createElement('link'), { id: 'dev-fonts', rel: 'stylesheet' });
    document.head.append(link);
  }
  link.href = stylesheetUrl(stacks);
}

export default defineToolbarApp({
  init(canvas, app) {
    const root = document.documentElement;
    const saved = readSaved();
    // Save again in case the stored stylesheet URL is missing or was built by an older
    // version of the picker.
    if (Object.keys(saved).length > 0) {
      save(saved);
      loadStylesheet(saved);
    }
    const notify = () => app.toggleNotification({ state: Object.keys(saved).length > 0 });
    notify();

    const win = document.createElement('astro-dev-toolbar-window');
    win.innerHTML = `
      <style>
        header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; }
        h1 { font-size: 18px; font-weight: 600; margin: 0; color: #fff; }
        p { margin: 8px 0 0; color: rgba(191, 193, 201, 1); font-size: 13px; }
        .rows { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px 14px; align-items: center; margin-top: 14px; }
        label { color: rgba(191, 193, 201, 1); font-size: 14px; }
        astro-dev-toolbar-select { min-width: 0; }
      </style>
      <header>
        <h1>Fonts</h1>
        <astro-dev-toolbar-button button-style="gray" size="small" id="reset">Reset</astro-dev-toolbar-button>
      </header>
      <p>Free fonts, loaded from Google Fonts in dev only.</p>
      <div class="rows"></div>
    `;
    canvas.append(win);

    const rows = win.querySelector<HTMLElement>('.rows')!;
    const selects: { prop: string; select: HTMLSelectElement }[] = [];
    for (const role of roles) {
      const id = `font-${role.prop.slice(2)}`;
      const label = document.createElement('label');
      label.htmlFor = id;
      label.textContent = role.label;

      // The toolbar's select wraps a native <select> in its shadow root.
      const wrapper = document.createElement('astro-dev-toolbar-select');
      const select = wrapper.element;
      select.id = id;
      select.style.width = '100%';
      select.append(new Option('Default', ''));
      for (const group of role.groups) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.label;
        for (const font of group.fonts) {
          optgroup.append(new Option(`${font.family} — ${font.note}`, fontStack(font.family, group)));
        }
        select.append(optgroup);
      }
      select.value = saved[role.prop] ?? '';
      select.addEventListener('change', () => apply(role.prop, select.value));

      rows.append(label, wrapper);
      selects.push({ prop: role.prop, select });
    }

    function apply(prop: string, value: string) {
      if (value) {
        root.style.setProperty(prop, value);
        saved[prop] = value;
      } else {
        root.style.removeProperty(prop);
        delete saved[prop];
      }
      save(saved);
      loadStylesheet(saved);
      notify();
    }

    win.querySelector('#reset')!.addEventListener('click', () => {
      for (const { prop, select } of selects) {
        select.value = '';
        apply(prop, '');
      }
    });
  },
});
