# Logos2Rhema Architecture

**Logos2Rhema** is a bilingual Bible reader (`ESV®` English + `개역한글` KRV 1961 Korean) built for side-by-side reading, verse-synced audio, and in-context Korean vocabulary and grammar study.

## 1. System Overview

The app uses a **static-first edge architecture** with **no backend database** and **no user accounts**:

- **Static Assets (`public/data/`)**: Public-domain KRV 1961 Scripture, a compacted Korean lexicon, and verse-level audio timestamps ship as static JSON.
- **Edge Worker (`src/worker/`)**: Serves the built SPA (`dist/client/`) and handles `/api/*` routes to proxy live `ESV®` text/audio, stream Korean MP3s from Cloudflare R2, and normalize `HelloAO` commentaries.
- **Browser Client (`src/react-app/`)**: A React 19 SPA handles routing, verse alignment, client-side Korean word analysis, audio sync, and `localStorage` persistence.

```mermaid
flowchart LR
    Browser["Browser (React 19 SPA + localStorage)"]
    Static["Edge Static Assets (KRV, Lexicon, Timings)"]
    Worker["Edge Worker API (/api/*)"]
    R2[("Cloudflare R2 (KRV MP3s)")]
    ESV["Crossway ESV API"]
    HelloAO["HelloAO API"]

    Browser -- "/data/*" --> Static
    Browser -- "/api/*" --> Worker
    Worker -- "AUDIO_BUCKET" --> R2
    Worker -- "ESV_API_KEY" --> ESV
    Worker -- "Public JSON" --> HelloAO
```

**Why this split?** Crossway's `ESV®` license requires English text and audio to stream live rather than ship statically, while serving KRV text, dictionary data, and timestamps from static edge assets plus R2 byte-range audio avoids database overhead and keeps Worker compute minimal.

## 2. Repository Map

```text
logos2rhema/
├── index.html & wrangler.json      # SPA entry point & Cloudflare Worker/R2/asset config
├── public/
│   ├── _headers                    # Production security headers & CSP
│   └── data/
│       ├── bibles/krv/             # 66 bundled KRV 1961 book JSON files
│       ├── timings/krv-supertonic/ # 66 verse-start timestamp JSON files
│       └── lexicon.json            # Compacted Korean-to-English lemma dictionary (~354 KB)
├── src/
│   ├── react-app/                  # React 19 UI (components/, hooks/, lib/)
│   ├── shared/                     # Pure TypeScript shared by client, worker, scripts, tests
│   └── worker/                     # Cloudflare Worker API router & upstream adapters
├── scripts/                        # Dev/preview server, client bundler, data & TTS/R2 pipelines
├── tests/                          # Unit, Worker API, and Happy DOM React tests
├── data-sources/                   # Gitignored raw inputs for `bun run data:build`
└── .cache/                         # Gitignored local ESV cache, MP3s, and upload checkpoints
```

## 3. Core Layers

### Shared Domain (`src/shared/`)

Pure TypeScript with no DOM or Worker globals so the same logic runs in the browser, Worker, CLI scripts, and tests:

- **Canon & References** (`books.ts`, `translations.ts`, `types.ts`): 66-book catalog, bilingual passage parsing (`"John 3:16"`, `"요 3:16"`, `"시 23"`), and shared contracts.
- **Korean NLP & Glossary** (`hangul.ts`, `korean-morphology.ts`, `biblical-glossary.ts`): Hangul decomposition, rule-based suffix/particle stripping, curated KRV 1961 theological glosses, and archaic grammar detection.
- **Study & Timings** (`audio-timings.ts`, `commentaries.ts`, `memorize-packs.ts`, `verse-of-the-day.ts`): Verse timestamp lookup/slicing, commentary metadata, daily verses, and memorize starter packs.
- **Security** (`url.ts`): Strict HTTPS and audio source validation (`isSafeHttpsUrl`, `isSafeAudioSrc`).

**Zero-backend Korean lookup:** When a chapter loads, each KRV verse is tokenized into Hangul words, matched directly or via morphological stem stripping against `BIBLICAL_GLOSSARY` first and `public/data/lexicon.json` second (so theological terms like `말씀` and `궁창` keep their KRV sense), then aggregated into chapter footnotes and grammar notes.

### Frontend (`src/react-app/`)

- **Views & Layout (`App.tsx`)**: Hash routing switches between Home (`#/`), Memorize (`#/memorize`), and the Reader (`#/{USFM}/{CHAPTER}[/{VERSE}]`). Desktop (`>= 1024px`) renders a 3-column workspace (`AudioControlRail`, verses, `StudyRightRail`); mobile collapses rails into `FloatingBottomBar`. `TopBar` and `PassagePicker` (`⌘K`) provide global navigation.
- **Fetching & Caching (`lib/bible-loader.ts`)**: Deduplicates concurrent requests (`AbortController`), caches static KRV books, timings, and `lexicon.json`, keeps a 50-chapter commentary LRU, and caps cached ESV text (`<= 400` verses total; `<= floor(chapters / 2)` per multi-chapter book).
- **Audio & Sync**: `useHumanAudio` + `useVisibleVerse` keep chapter narration and the active `VerseBlock` in two-way sync (manual scrolling pauses auto-follow; clicking a verse seeks). `useVerseAudio` plays Memorize and Verse of the Day bilingual verse audio (Supertonic 3 KRV slices with `ko-KR` Web Speech fallback in `lib/speech.ts`, plus targeted Crossway ESV verse audio).
- **Browser Persistence (`lib/storage.ts`)**: Preferences, bookmarks, reading ribbon, highlights (`⌘H`), saved words, and memorize cards live in `localStorage` (`logos.reader.*`, `logos.memorize.cards.v1`), sanitized on read and capped at 200 items per collection (English ESV highlights are further capped at `<= 100` items and `<= 160` characters each).

### Edge Worker API (`src/worker/`)

`wrangler.json` sets `assets.run_worker_first: ["/api/*"]`, so static files serve directly from Cloudflare's edge while `/api/*` enters `createApp()` in `src/worker/index.ts`. Only `GET` and `HEAD` are allowed, and responses attach strict security headers (`CSP: default-src 'none'`, `X-Frame-Options: DENY`, `nosniff`).

| Route                                  | Source                                     | Behavior & Caching                                                                  |
| :------------------------------------- | :----------------------------------------- | :---------------------------------------------------------------------------------- |
| `/api/esv/:usfm/:ch` (`/:range`)       | `api.esv.org` (or `.cache/esv-local/` dev) | Parses ESV HTML into `VerseEntry[]`; `private, no-store`                            |
| `/api/audio/:usfm/:ch`                 | KRV R2/`AUDIO_BASE_URL` + ESV audio API    | Returns track metadata (`?lang=ko\|en`, optional `&verses=`), marks KRV as AI audio |
| `/api/audio/krv/:usfm/:ch`             | R2 `AUDIO_BUCKET` (`{USFM}/{CH}.mp3`)      | HTTP byte-range (`206`), `ETag`/`304`, `HEAD`, and `416` support                    |
| `/api/audio/esv/:usfm/:ch` (`/:range`) | `api.esv.org` audio endpoint               | `302` to verified `*.esv.org` HTTPS URL or direct stream                            |
| `/api/commentary/:id/:usfm/:ch`        | `bible.helloao.org`                        | Normalizes `tyndale` & `matthew-henry` (`public, max-age=86400`)                    |

## 4. Dev, Build & Offline Pipelines (`scripts/`)

- **Local Dev & Preview (`dev-server.ts`)**: `bun run dev` (`127.0.0.1:5173`) serves the HMR app, `public/data/`, and the Worker `createApp()` at `/api/*`, automatically mounting local `.cache/` adapters for KRV MP3s and ESV text (set `USE_LIVE_ESV=1` to hit Crossway's API). `bun run preview` serves `dist/client/` on `127.0.0.1:4173` with `public/_headers`.
- **Offline Data Build (`bun run data:build`)**: Compiles `public/data/bibles/krv/*.json` and a compacted `public/data/lexicon.json` (retaining only lemmas matched across all 66 KRV books) from `data-sources/`.
- **Korean Audio Pipeline (`audio:generate-krv*`, `audio:upload-krv`)**: Synthesizes Supertonic 3 (`Daniel` / `M5`) chapter MP3s into `.cache/krv-supertonic-audio/` and writes verse timestamps to `public/data/timings/krv-supertonic/` (supports `--remote` GPU sharding via Thunder Compute and checkpointed R2 uploads).
- **Client Build & Deploy (`bun run build`, `bun run deploy`)**: Bundles `index.html` and `public/` into `dist/client/`—aborting if `public/data/bibles/esv/` exists—then deploys the Worker, static assets, and R2 binding via Wrangler.

## 5. Key Guardrails & Local Setup

- **Never commit or bundle ESV content**: Keep `data-sources/esv.spb` and `.cache/esv-local/` local, keep `/api/esv/*` on `Cache-Control: private, no-store`, and preserve `bible-loader.ts` cache caps.
- **Preserve KRV 1961 text & attributions**: Render Korean verses verbatim and keep AI narration disclosures (`AI 낭독 · Supertonic 3`) and `LegalFooter` notices intact (see [Licensing.md](Licensing.md)).
- **Keep CSP & URL allowlists aligned**: Any origin change in `public/_headers` or `src/worker/index.ts` must stay consistent with `src/shared/url.ts`.
- **Respect TypeScript project boundaries**: `tsconfig.json` separates `app`, `worker`, `scripts`, and `tests`; never import DOM globals into `src/shared/` or `src/worker/`.

### Local Setup

```bash
bun install && cp .dev.vars.example .dev.vars   # add free ESV_API_KEY from api.esv.org
bun run dev                                     # http://127.0.0.1:5173
```

Run `bun test`, `bun run check`, `bun run build`, and `bun run preview` before pushing. See [README.md](../README.md) for the full script reference.
