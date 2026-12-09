# Aether Organization Website

The official static website for Aether, maintained by the
[AetherKiri](https://github.com/AetherKiri) GitHub organization.

## Development

Requires Node.js 22 or newer.

```bash
npm install
npm run dev
```

The local development server uses the vinext app in `app/`.

## Builds

```bash
# Validate the Sites-compatible build
npm run build

# Generate the fully static GitHub Pages artifact
npm run build:pages
```

The static artifact is written to `dist-pages/`. The workflow in
`.github/workflows/pages.yml` publishes that artifact to GitHub Pages.

## Download page

The standalone `/download/` page shows only the latest public stable release
from [Aether](https://github.com/AetherKiri/Aether). Run `npm run sync:download`
to refresh `app/download-release.json` and `public/download/latest.json`.
The deployment workflow fetches the latest stable release on every push and
every hour, then validates, builds, and deploys the site automatically. Version
numbers, dates, asset links, sizes, and checksums require no manual edits.
GitHub may delay scheduled runs. A `repository_dispatch` event with type
`stable-release-published` can also trigger an immediate refresh.
Drafts, previews, and historical releases are not included. The iOS and macOS
tabs link to the [China mainland App Store](https://apps.apple.com/cn/app/aether-all-in-one-player/id6796580469)
for installation and updates. The other platform tabs use official GitHub
Release assets.

The homepage announcement uses the same stable release metadata. Bilingual
release summaries are maintained in `app/release-highlights.json`, with each
official release's date, URL, and Chinese / English highlights. Only published
stable releases belong in this history; exclude drafts and prereleases. Append
new stable summaries without replacing or removing earlier entries. The archive
covers all 25 stable releases from 0.2.0 through 1.1.1.
If a new stable release arrives before its summary is written, the homepage
links to its official notes while retaining the complete authored history.
`app/release-history.mjs` merges the latest metadata, filters out previews and
drafts, and orders entries by publication date. Download synchronization only
updates download metadata; it never rewrites this archive.

## Runtime support

`app/runtimes.ts` contains the bilingual runtime / player catalog and status
labels. The homepage count and scrolling names derive from this single list.
Its entries reflect the main repository's README and native build options, including the separate
Flash, TyranoScript and Ren’Py players and the WA2 / Minori availability notes.
Keep experimental, newly integrated and platform-specific support qualified;
the catalog describes main-branch progress, not a promise that every feature
ships in the current stable download. Verify new entries against the README
before changing the catalog.

## Game compatibility catalog

The bilingual `/games/` page groups the entries in `app/games-catalog.json` by
the engine used by the tested edition. The homepage count and featured games
use the same records. The catalog includes the complete [December 9 verified
list](https://github.com/AetherKiri/Aether/blob/918120ce/doc/verified_games.md)
and the [ten NeXAS macOS 1.2.4 checks](https://github.com/AetherKiri/Aether/pull/709).

For each game, record its original title, known localized titles, the tested
platforms for each verification level, and any edition requirement. Link to
an HTML resource listing for the matching edition. Preserve the source page
from the test when available. When the list covers several ports, specify which
one to choose. Use a null resource when the verified edition has no known
listing. Search covers titles, editions and engine names in both languages.

## Patch page

The `/patch/` page lists game companies, engines, game titles, and downloadable
scripts and archives. Add entries to `app/patches.ts` and put each game's file
in its own directory under `public/patch/`. The `script` field points to the
downloadable file; links preserve its actual filename, such as `xp3filter.tjs`,
`aether.lua` or `aether.zip`. Keep original bytes and encoding unchanged when
copying files. Chinese subtitles are optional; set `titleLanguage` for titles
that are not Japanese.

Both the vinext app and the static GitHub Pages build include this page.

## Deployment

This repository is intended to be named `AetherKiri.github.io` so the
organization website is published at
[https://aetherkiri.github.io/](https://aetherkiri.github.io/).

Open pull requests from branches in this repository get a GitHub Pages preview at `/previews/pr-<number>/`. The deployment builds the site root from `main` and includes previews for open pull requests alongside it. Closing a pull request removes its preview on the next deployment. Feedback previews show the synchronized form with submission disabled.

## Content sources

Product claims, platform requirements, architecture, and compatibility numbers
are based on the public
[Aether runtime repository](https://github.com/AetherKiri/Aether), its
[README](https://github.com/AetherKiri/Aether/blob/main/README.md),
[verified-game list](https://github.com/AetherKiri/Aether/blob/main/doc/verified_games.md),
and [official releases](https://github.com/AetherKiri/Aether/releases).

The website icon and favicon use the rounded PNG exports from
[Aether-Branding](https://github.com/AetherKiri/Aether-Branding/tree/main/Aether-Icon/png/app-rounded).
The rest of the site design and visual system are purpose-built for the
organization website.

## Feedback form

The `/forms/` page reads the Bug and Feature Request templates for Simplified Chinese and English from Aether's default branch during the Pages build, including the existing hourly deployment. Run `npm run sync:forms` to refresh the bundled snapshot locally, or set `FORMS_TEMPLATE_DIR` to an Aether checkout's `.github/ISSUE_TEMPLATE` directory to sync unpublished templates. If GitHub is unavailable or a template uses an unsupported field, the Pages build logs the error and reuses the last complete published snapshot or the bundled copy. The form supports Markdown instructions, text fields, single- and multi-select dropdowns, and checkboxes. Attachment fields take public HTTPS links, one per line.

The feedback API lives in `feedback-worker/`. Install its dependencies with `npm ci` from that directory. Create a D1 database named `aether-website-feedback` and apply the SQL in `feedback-worker/migrations/` with `cf d1 migrations apply <database-id> --dir migrations`. Configure a Turnstile widget for `aetherkiri.github.io` and set the Worker secrets `TURNSTILE_SECRET`, `FORMS_RUNNER_SECRET`, and `GITHUB_DISPATCH_TOKEN`. The dispatch credential needs **Actions: write** on `AetherKiri/Aether`. Deploy from `feedback-worker/` with `cf deploy`.

The Aether repository needs `website-feedback.yml` and its publish script on `main`. In that repository, set the Actions variable `FORMS_API_URL` to the deployed Worker origin and set the Actions secret `FORMS_RUNNER_SECRET` to the same value as the Worker secret. Set the website repository's Actions variables `FORMS_API_URL` and `FORMS_TURNSTILE_SITE_KEY` to enable submission on its next deployment. The Issue is public once published. The Worker removes the submission body from its queue after publication or exhausted retries and keeps the receipt for 30 days.
