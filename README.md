# jacklew.is

Jack's blog, built with [Astro](https://astro.build) as a static site.

## Development

Uses [Nix](https://nixos.org), `nix develop` gives a shell with Node 26, pnpm and Chromium
(pinned by `flake.lock`), with [direnv](https://direnv.net). Run `direnv allow` once and you get
them whenever you `cd` into the repo. Without Nix, install Node 26, pnpm (versions are in
`package.json`) and Chromium yourself.

```sh
pnpm install
pnpm dev        # dev server at http://localhost:4321
pnpm build      # static site in dist/
pnpm preview    # serve dist/ locally
pnpm check      # type-check .astro and .ts files
pnpm lint       # find likely mistakes with ESLint
pnpm format     # format the code with Prettier
```

`pnpm install` also sets up a Git pre-commit hook (`.githooks/pre-commit`) that runs
`pnpm check`, `pnpm lint` and `pnpm format:check`, which are the same checks CI runs before deploying.
To commit without it, use `git commit --no-verify`.

`nix build` builds the site into `result/` the way CI does, in a sandbox with no network.
`nix flake check` also runs the type check, ESLint and the formatting check. When `pnpm-lock.yaml` changes, the `hash` of
`pnpmDeps` in `flake.nix` has to change too: set it to `lib.fakeHash`, run `nix build`, and
paste in the hash from the error.

## Layout

| Path | What's there |
| --- | --- |
| `src/pages/` | Routes: home, `/blog/`, posts at `/YYYY/MM/<slug>/`, `/photos/…`, `/resume/`, feed, sitemap |
| `src/layouts/Base.astro` | Page shell: head metadata, top bar, footer |
| `src/components/` | Resume, photo and shared components |
| `src/styles/` | Design tokens (`tokens.css`), base styles, blog prose, print styles |
| `src/data/resume.yaml` | Resume content (validated by `src/lib/resume.ts`) |
| `src/content/posts/` | Blog posts, with their images in `images/<slug>/` |
| `src/data/photos.yaml` | Your notes on each photo: title, alt text, city, location |
| `src/data/photos.generated.json` | Photo metadata from the import script, don't edit |
| `public/photos/` | Resized photos from the import script |

## Resume

Edit `src/data/resume.yaml`. Each role's `highlights` show on the page and when printed.
`details` are web-only, behind "More detail". Dates are a month (`2015-05`) or a season
(`Fall 2012`). Leave out `end` for "Present". Profiles with `print: false` are left off the
printed copy. `pnpm build` prints the page to `dist/JackLewisResume.pdf` with headless Chromium
(`chromium` on your PATH, or set `CHROMIUM_PATH`) and fails if it runs past one Letter page.
`pnpm dev` serves a fresh one at `/JackLewisResume.pdf`.

## Cover letters

Cover letters share the resume's masthead, fonts and print styles, but their text stays out of
this public repo: they're read from a separate private one, `../cover-letters` by default (set
`COVER_LETTERS_DIR` in `.env` to use another folder). Add `YYYY-MM-DD-<name>.md` there:

```md
---
company: Acme Corp
role: Senior Software Engineer # optional
recipient: | # optional, defaults to the company
  Hiring Team
  Acme Corp
greeting: Dear Hiring Manager, # optional, this is the default
closing: Sincerely, # optional, this is the default
---

The letter in Markdown.
```

`pnpm dev` previews them at `/cover-letters/`, those routes exist only in the dev server, so
letters are never built or deployed. `pnpm letter <name>` (any unique part of the file name) saves
the PDF next to the Markdown file, commit both there to keep a copy of what you sent.

## Blog posts

Add `src/content/posts/YYYY-MM-DD-<slug>.md`:

```md
---
title: My post
date: 2026-10-21
description: Optional summary, defaults to the first paragraph.
draft: true # optional, drafts only show in `pnpm dev`
---

![Alt text](./images/<slug>/photo.jpg)
```

Put images in `src/content/posts/images/<slug>/`. They're resized and converted at build time.
Code blocks whose lines start with `$ ` or `# ` get a Copy button that copies just the commands.
`aliases` and `feedId` exist for posts imported from the old Jekyll site, to keep their old URLs
and feed entries working.

## Photos

```sh
pnpm photos:import [folder]   # default: ~/Downloads/blog
```

Reads each JPEG's EXIF (camera, lens, settings, time, GPS), writes resized AVIF/JPEG copies with
all metadata stripped to `public/photos/<id>/`, and looks up the city/state/country for photos
with a location (OpenStreetMap Nominatim, cached). Originals never go in the repo. Re-running
re-encodes only photos whose pixels changed. Flags:

- `--force` re-encodes every photo
- `--no-geocode` skips place lookups
- `--no-maps` skips rendering the map images for photo pages (these need Chromium, like the resume PDF)
- `--prune` removes photos whose originals are no longer in the folder

Then fill in `src/data/photos.yaml`: `title`, `alt` (describe the photo), `city` (overrides the
looked-up one), `location: { lat, lon }` (sets or coarsens the camera's GPS, re-run the import to
look up its city) and `hidden: true`.

To add or update photos from Apple Photos, select them and use File → Export → Export N Photos
with JPEG, Size: Full Size, File Name: Use File Name, and Include: Title, Keywords, and Caption
plus Location Information. Then save into the same folder (replacing the existing files) and
re-run the import. Only photos whose pixels changed get re-encoded. A photo's Title and Caption
in Photos fill in its `title` and `alt` until you edit its entry in `photos.yaml`. Changing a
photo's date or file name gives it a new id, so its old entry turns up as orphaned.

## Fonts

The site uses Adobe's Source family: Source Serif for all text and Source Code Pro for code and
tech stacks. Both are open source (SIL Open Font License), installed from their Fontsource npm
packages and set up in the `fonts` section of `astro.config.mjs`. Astro self-hosts them with
metric-matched fallbacks. The families used by each role are set in `src/styles/tokens.css`.

To try other fonts, open **Fonts** in the dev toolbar (`pnpm dev` only). It lists free
candidates for headings, text, labels and mono, loads them from Google Fonts on demand, and
remembers your picks in the browser. `/demo` (dev only) shows sample text in every role. The list
is in `src/dev/font-picker/fonts.ts`. To make a pick permanent, install its Fontsource package and add it to
`fonts` in `astro.config.mjs`.

## Analytics

Google Analytics (`src/components/Analytics.astro`) is off unless `PUBLIC_GA_MEASUREMENT_ID` is
set at build time, and never loads in `pnpm dev`. To turn it on:

1. In Google Analytics, open (or create) the property for jacklew.is, go to Admin → Data
   streams → Web, and copy the **Measurement ID** (`G-XXXXXXXXXX`). The old Jekyll site used
   `G-L6QHCH2VGW`. Reuse it to keep your history in one place.
2. Give the build the ID (it fails if the ID doesn't start with `G-`):
   - Locally: put `PUBLIC_GA_MEASUREMENT_ID=G-XXXXXXXXXX` in `.env` (gitignored), then
     `pnpm build && pnpm preview`.
   - With Nix: `PUBLIC_GA_MEASUREMENT_ID=G-XXXXXXXXXX nix build --impure` (a pure build
     can't read the environment, so it always leaves analytics off).
   - GitHub Pages: in the repo's Settings → Secrets and variables → Actions → Variables, add
     `PUBLIC_GA_MEASUREMENT_ID`. The deploy workflow already passes it to the build.
3. Deploy, open the live site, and check Reports → Realtime in GA for your visit (ad blockers
   hide it, so try a private window without extensions).
4. GA sets cookies. With EU/UK visitors you may need a consent banner or GA's consent mode,
   or a cookieless tool instead (Plausible, GoatCounter, Cloudflare Web Analytics), which
   would replace that one component.

## Deployment

On every push to `main`, `.github/workflows/deploy.yml` type-checks and lints the site (`nix build .#check`)
and builds it (`nix build .#site`) in separate jobs, and publishes it to GitHub Pages if both
succeed. To update Node, pnpm and Chromium, run
`nix flake update` (and bump `packageManager`/`engines` in `package.json` to match).
In the repo's Settings → Pages, set the source to "GitHub Actions" and the custom domain to
`jacklew.is`. Old URLs from the Jekyll site redirect to their new homes.
