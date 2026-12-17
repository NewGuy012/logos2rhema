# Logos2Rhema Architecture Overview

Welcome to **Logos2Rhema** — a bilingual Bible reader (`ESV®` English + `개역한글` KRV 1961 Korean) built for reading Scripture side-by-side, listening with verse-level audio sync, and studying Korean vocabulary and grammar in context.

This document is an onboarding guide to how the repository fits together, where major responsibilities live, and the key invariants to keep in mind when contributing.

---

## 1. High-Level Architecture

Logos2Rhema is designed around a **static-first edge architecture** with **zero backend database** and **zero user accounts**:

- **Static Public Assets (`public/data/`)**: Public-domain Korean Scripture (`KRV 1961`), a compact biblical Korean lexicon, and per-verse audio timestamps are bundled and served directly as static JSON.
- **Cloudflare Worker Edge API (`src/worker/`)**: A single lightweight Worker serves the SPA assets (`dist/client/`) and intercepts `/api/*` requests to proxy live copyrighted English text/audio (`ESV®`), stream Korean MP3s from Cloudflare R2, and normalize third-party commentaries (`HelloAO`).
- **Browser Client (`src/react-app/`)**: A React 19 single-page app handles hash routing, verse alignment, client-side Korean morphological analysis, audio-to-verse synchronization, and persists all user state in `localStorage`.

```mermaid
flowchart LR
    subgraph Browser["Browser (React 19 SPA)"]
        UI["Views: Home, Reader, Memorize"]
        Morph["Korean Morphology + Lexicon Matcher"]
        Loader["bible-loader.ts (In-memory LRU / Compliance Caps)"]
        AudioHooks["Audio Sync (HTMLAudioElement + Web Speech)"]
        LS[("localStorage (Prefs, Bookmarks, Highlights, Words, Deck)")]
        UI --> Morph
        UI --> Loader
        UI --> AudioHooks
        UI <--> LS
    end

    subgraph Edge["Cloudflare Worker / Local Bun Dev Server"]
        Assets["Static Assets (dist/client/ or public/data/)"]
        API["Worker API Router (/api/*)"]
    end

    subgraph StorageAndAPIs["Storage & Upstream Services"]
        R2[("Cloudflare R2 (logos-krv-audio MP3s)")]
        ESV["Crossway ESV API (api.esv.org)"]
        HelloAO["HelloAO API (bible.helloao.org)"]
    end

    Loader -- "GET /data/bibles/krv/*.json, lexicon.json, timings/*.json" --> Assets
    Loader -- "GET /api/esv/*, /api/audio/*, /api/commentary/*" --> API
    AudioHooks -- "Stream /api/audio/krv/:usfm/:ch (Range)" --> API

    API -- "AUDIO_BUCKET binding" --> R2
    API -- "ESV_API_KEY" --> ESV
    API -- "Public JSON" --> HelloAO
```

> **Why this split?**
>
> 1. **Licensing & compliance**: KRV 1961 text and compiled lexicon data can ship statically, whereas Crossway `ESV®` text and audio must be streamed live (never committed or bundled as static files).
> 2. **Cost & latency**: Serving KRV text, lexicon, and timings from static edge assets plus R2 byte-range streaming keeps Worker compute minimal and eliminates the need for a database.

---

## 2. Repository Map

```text
logos2rhema/
├── index.html                  # SPA HTML shell & client entry
├── wrangler.json               # Cloudflare Worker, R2 bucket binding, and static asset config
├── package.json                # Bun scripts (dev, build, check, test, deploy, data/audio pipelines)
├── public/
│   ├── _headers                # Production security headers & CSP for static assets
│   └── data/
│       ├── bibles/krv/         # 66 bundled KRV 1961 book JSON files (GEN.json .. REV.json)
│       ├── timings/krv-supertonic/ # 66 verse-level audio timestamp JSON files
│       └── lexicon.json        # Compacted Korean-to-English lemma dictionary (~392 KB)
├── src/
│   ├── react-app/              # React 19 UI, hooks, CSS, and client persistence/loaders
│   │   ├── components/         # Page views, reader workspace, side rails, popovers, icons
│   │   ├── hooks/              # Data fetching, audio playback/sync, speech, layout/popover hooks
│   │   └── lib/                # Client loaders, caches, localStorage stores, clipboard/scroll helpers
│   ├── shared/                 # Isomorphic TypeScript shared by client, worker, scripts, and tests
│   └── worker/                 # Cloudflare Worker HTTP handlers and upstream parsers
├── scripts/                    # Dev server, client bundler, data builder, TTS & R2 upload pipelines
│   └── lib/                    # Shared CLI, SSH/rsync, Thunder Compute GPU, and sharding helpers
├── data-sources/               # Gitignored raw dictionary/Bible inputs downloaded by data:build
├── .cache/                     # Gitignored local ESV cache, generated MP3s, and upload checkpoints
└── tests/                      # Unit, Worker API, and Happy DOM React component tests
```

---

## 3. Shared Domain Layer (`src/shared/`)

Because `src/shared/` has zero DOM or Worker-only dependencies, the same pure TypeScript modules power the React UI, the Cloudflare Worker, offline build scripts, and tests:

| Module                 | Responsibility                                                                                                                                             |
| :--------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`             | Core contracts (`BookMeta`, `VerseEntry`, `AlignedVerse`, `GlossToken`, `AudioTrackOption`, `ChapterCommentaryResponse`, `MemorizeCard`, etc.).            |
| `books.ts`             | Canonical 66-book catalog (`BIBLE_BOOKS`), genre groupings, USFM lookups, and bilingual passage reference parsing (`"John 3:16"`, `"요 3:16"`, `"시 23"`). |
| `translations.ts`      | Canonical translation metadata (`CANONICAL_BIBLES`: `esv` and `krv`).                                                                                      |
| `hangul.ts`            | Unicode Hangul syllable decomposition, 받침 (coda) checks, irregular stem helpers, and Revised Romanization (`romanizeHangul`).                            |
| `korean-morphology.ts` | Rule-based Korean tokenizer & morphological analyzer (`analyzeKoreanWord`, `analyzeKoreanVerse`, `analyzeKoreanChapter`).                                  |
| `biblical-glossary.ts` | Curated theological/archaic KRV 1961 glossary (`BIBLICAL_GLOSSARY`) and archaic KRV grammar pattern detectors (`detectKrvGrammarNotes`).                   |
| `audio-timings.ts`     | Supertonic 3 track constants and timestamp math (`resolveVerseAtTime`, `resolveTimeForVerse`, `resolveVerseSliceBounds`).                                  |
| `commentaries.ts`      | Commentary metadata (`tyndale`, `matthew-henry`), verse range indexing, search filtering, and preview truncation.                                          |
| `memorize-packs.ts`    | Curated starter pack passage references (`MEMORIZE_STARTER_PACKS`, references only—no ESV text).                                                           |
| `verse-of-the-day.ts`  | 366 curated daily bilingual verse references (`VERSE_OF_THE_DAY_SPECS`).                                                                                   |
| `url.ts`               | Strict HTTPS and audio source validation (`isSafeHttpsUrl`, `isSafeAudioSrc`).                                                                             |

### How Korean Word Lookup Works (Zero-Backend NLP)

Every Korean verse is tokenized and glossed in the browser when a chapter loads—no server round-trips or LLM calls are needed:

```mermaid
flowchart LR
    Verse["KRV Verse String"] --> Split["Tokenize Hangul + Punctuation"]
    Split --> Exact{"Exact match in Glossary or lexicon.json?"}
    Exact -- "Yes" --> Gloss["Emit GlossToken (lemma, gloss, hanja, pos)"]
    Exact -- "No" --> Strip["Strip Particles / Copulas / Verb Endings (korean-morphology.ts + hangul.ts)"]
    Strip --> Lookup["Lookup Candidate Stem in BIBLICAL_GLOSSARY then lexicon.json"]
    Lookup --> Gloss
    Gloss --> Chapter["Aggregate Chapter Footnotes + KRV Grammar Notes"]
```

`BIBLICAL_GLOSSARY` takes precedence over the general dictionary (`public/data/lexicon.json`) so archaic and theological KRV 1961 senses (e.g., `말씀`, `궁창`, `여호와`) are never shadowed by modern secular meanings.

---

## 4. Frontend Architecture (`src/react-app/`)

### Routing & Workspace Layout

`src/react-app/App.tsx` owns top-level hash routing, user preferences, and global state, switching between three views:

- `#/` → **`HomePage.tsx`**: Verse of the Day card, Continue Where You Left Off, Memorize launcher, Favorites/Highlights/Saved Words drawer, and a 5-tab **Browse** panel (`Scripture`, `Genres`, `Audio`, `Dictionary`, `Commentary`).
- `#/memorize` → **`MemorizePage.tsx`**: Bilingual memorization deck with **All** and **Flashcard** modes, multi-verse ranges, starter packs, bookmark import, and inline verse-sliced Korean audio (`useVerseAudio`).
- `#/{USFM}/{CHAPTER}[/{VERSE}]` → **Reader Workspace**:
  - **Desktop (`>= 1024px`)**: 3-column layout with collapsible/draggable/resizable left **`AudioControlRail`** and right **`StudyRightRail`** (`Dictionary` tab via `FootnotesGuide` + `Commentary` tab via `CommentaryPanel`).
  - **Mobile**: Single-column reader with **`FloatingBottomBar`** (compact audio controls + expandable bottom sheet for Dictionary/Commentary).
  - **Global Chrome**: **`TopBar`** (view switchers, Reading Ribbon jump, Favorites/Highlights/Saved Words popover, Display Settings, `⌘K` search) and **`PassagePicker`** modal.

```mermaid
flowchart TB
    Main["main.tsx (ErrorBoundary)"] --> App["App.tsx (Hash Router + Global State)"]
    App --> TopBar["TopBar (Nav, Ribbon, Saved Items, Display Prefs)"]
    App --> Picker["PassagePicker Modal (Cmd/Ctrl+K)"]

    App -- "#/" --> Home["HomePage (VOTD, Continue, Browse Tabs)"]
    App -- "#/memorize" --> Memorize["MemorizePage (All / Flashcard + Verse Audio)"]
    App -- "#/USFM/CH" --> Reader["Reader Workspace"]

    Reader --> LeftRail["Left: AudioControlRail (Desktop) / FloatingBottomBar (Mobile)"]
    Reader --> Center["Center: VerseBlock -> KoreanToken + HighlightText"]
    Reader --> RightRail["Right: StudyRightRail (FootnotesGuide & CommentaryPanel)"]
```

### Data Loading & Client Caching (`src/react-app/lib/bible-loader.ts`)

`bible-loader.ts` coordinates all data fetching and enforces in-flight deduplication (`cachedFetch` with `AbortController` consumer counting) plus memory caches:

- **Static fetches**:
  - `/data/bibles/krv/{USFM}.json` → cached per book in `bundledBookCache`.
  - `/data/lexicon.json` → singleton `lexiconPromise`.
  - `/data/timings/krv-supertonic/{USFM}.json` → cached per book in `bundledTimingsCache`.
- **Dynamic API fetches**:
  - `/api/esv/{USFM}/{CHAPTER}` (or `/{verseStart-verseEnd}`) → cached in `esvCache` with **Crossway compliance bounds**: capped at `<= 400` verses total (`MAX_ESV_CACHED_VERSES`) and at most `floor(book.chapters / 2)` chapters per multi-chapter book.
  - `/api/commentary/{id}/{USFM}/{CHAPTER}` → LRU cache up to 50 entries (`MAX_COMMENTARY_CACHE_ENTRIES`).
  - `/api/audio/{USFM}/{CHAPTER}?lang=...` → merges track metadata with static Supertonic 3 verse timings.

### Audio Playback & Two-Way Verse Sync

1. **Chapter Narration (`useHumanAudio` + `useVisibleVerse`)**:
   - Plays either Supertonic 3 Korean audio or Crossway ESV English audio in a shared `HTMLAudioElement`.
   - When playing Korean audio with verse timings, `activeVerse` updates on `timeupdate` via `resolveVerseAtTime()` and auto-scrolls the active `VerseBlock` into view (unless the user manually scrolls, which pauses auto-follow until re-engaged).
   - Clicking a verse while playing seeks directly to that verse's timestamp (`jumpToVerse`), and switching languages preserves approximate verse position.
2. **Passage / Memorize Narration (`useVerseAudio`)**:
   - Used in `MemorizePage` to play a single verse or range (`startSec` to `stopAtSec`) out of the chapter MP3.
   - Falls back automatically to the browser's Web Speech API (`ko-KR` via `src/react-app/lib/speech.ts`) if Supertonic MP3 audio is unavailable.

### Client-Side Persistence (`localStorage`)

All user data stays in the browser, bounded and sanitized on read via `src/react-app/lib/storage.ts` (`MAX_STORED_ITEMS = 200` for collections):

| `localStorage` Key              | Module                  | Purpose                                                                                                                               |
| :------------------------------ | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| `logos.reader.preferences.v1`   | `App.tsx`               | Last book/chapter/verse, stack order, theme (`paper`/`sepia`/`dark`), fonts, scale, weight, study mask, rail sizes, commentary source |
| `logos.reader.favorites.v1`     | `lib/favorites.ts`      | Bookmarked chapters and verses                                                                                                        |
| `logos.reader.readingRibbon.v1` | `lib/reading-ribbon.ts` | Single active reading-place marker (`bookNumber`, `chapter`, `verse`)                                                                 |
| `logos.reader.highlights.v1`    | `lib/highlights.ts`     | Character-offset text highlights (`⌘H`) per verse & language                                                                          |
| `logos.reader.savedWords.v1`    | `lib/saved-words.ts`    | Starred Korean vocabulary lemmas with glosses & passage origin                                                                        |
| `logos.memorize.cards.v1`       | `lib/memorize.ts`       | Saved verse/range cards in the Memorize deck                                                                                          |

---

## 5. Edge Worker API (`src/worker/`)

`wrangler.json` configures Cloudflare Workers with `assets.run_worker_first: ["/api/*"]`, meaning static files go straight to Cloudflare's asset edge while every `/api/*` request enters `createApp()` in `src/worker/index.ts`. Only `GET` and `HEAD` are permitted, and all API responses attach strict security headers (`Content-Security-Policy: default-src 'none'`, `X-Frame-Options: DENY`, `nosniff`, etc.).

| Route                            | Handler / Module                  | Upstream / Source                                                 | Caching & Notes                                                                           |
| :------------------------------- | :-------------------------------- | :---------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| `/api/esv/:usfm/:ch` & `/:range` | `handleEsvText` (`esv-text.ts`)   | `api.esv.org/v3/passage/html/` (or `localEsvLoader` in local dev) | `private, no-store`; custom HTML stack parser converts ESV HTML into clean `VerseEntry[]` |
| `/api/audio/:usfm/:ch`           | `handleAudioTracks`               | Combines R2/`AUDIO_BASE_URL` KRV URL + `esv-audio.ts`             | Optional `?lang=ko` or `en`; marks Korean track `isAiGenerated: true`                     |
| `/api/audio/krv/:usfm/:ch`       | `handleKrvAudio`                  | R2 `AUDIO_BUCKET` (`{USFM}/{CH}.mp3`)                             | Full HTTP byte-range (`206`), `ETag`/`304`, `HEAD`, and `416` handling                    |
| `/api/audio/esv/:usfm/:ch`       | `handleEsvAudio` (`esv-audio.ts`) | `api.esv.org/v3/passage/audio/`                                   | Returns `302` to verified `*.esv.org` HTTPS URL or streams audio                          |
| `/api/commentary/:id/:usfm/:ch`  | `handleCommentary` (`helloao.ts`) | `bible.helloao.org/api/c/...`                                     | Normalizes `tyndale` and `matthew-henry` JSON (`public, max-age=86400`)                   |

```mermaid
sequenceDiagram
    participant C as Client (Browser)
    participant W as Worker (src/worker/index.ts)
    participant E as Crossway ESV API
    participant R2 as Cloudflare R2 (AUDIO_BUCKET)

    C->>W: GET /api/esv/JHN/3
    W->>E: GET /v3/passage/html/?q=John+3 (Token auth)
    E-->>W: JSON containing ESV HTML
    W->>W: parseEsvPassageHtml() -> VerseEntry[]
    W-->>C: 200 JSON (Cache-Control: private, no-store)

    C->>W: GET /api/audio/krv/JHN/3 (Range: bytes=0-)
    W->>R2: bucket.get("JHN/3.mp3", range)
    R2-->>W: MP3 byte stream + ETag
    W-->>C: 206 Partial Content (Accept-Ranges: bytes)
```

---

## 6. Local Dev, Build, Data & Audio Pipelines (`scripts/`)

### Development & Preview (`scripts/dev-server.ts`)

`bun run dev` runs a single Bun HTTP server (`127.0.0.1:5173`) with HMR for `index.html`, static serving for `public/data/`, and the exact same Worker `createApp()` mounted at `/api/*`:

- **Local KRV audio**: If `.cache/krv-supertonic-audio/` exists and `AUDIO_BASE_URL` is unset, `dev-server.ts` mounts an R2-compatible local filesystem adapter (`createLocalAudioBucket`) so `/api/audio/krv/...` range requests work offline.
- **Local ESV text**: If `.cache/esv-local/` exists and `USE_LIVE_ESV !== "1"`, `dev-server.ts` injects `localEsvLoader` to avoid consuming live ESV API quota during UI development.
- `bun run preview` builds `dist/client/` and serves it on port `4173` using production headers from `public/_headers`.

### Offline Data Build (`bun run data:build`)

`scripts/build-bible-data.ts` builds the static Korean Bible and compacted lexicon from upstream sources:

```mermaid
flowchart LR
    Sources["data-sources/: krv_1961.json, krdict-en.zip, kaikki-ko.jsonl.gz, kengdic.tsv, optional esv.spb"]
    Parse["Parse KRV + Extract & Clean Dictionary Candidates"]
    Score["Rank Glosses (Source Trust + Consensus + Optional ESV Parallel Co-occurrence)"]
    Compact["Run analyzeKoreanVerse() Across All 66 KRV Books -> Keep Used Lemmas Only"]
    Out["Outputs: public/data/bibles/krv/*.json, public/data/lexicon.json, gitignored .cache/esv-local/"]

    Sources --> Parse --> Score --> Compact --> Out
```

### Offline Supertonic 3 Audio Pipeline (`scripts/generate-krv-audio*`, `upload-krv-audio.ts`)

Korean chapter narration is generated offline using **Supertonic 3** (voice `Daniel` / `M5`) via `scripts/generate-krv-audio.py` (invoked with `uv`):

- **Local or Remote GPU**: `scripts/generate-krv-audio.ts` wraps the Python generator. Passing `--remote` (`bun run audio:generate-krv:remote`) delegates to `scripts/lib/remote-tts.ts`, which uses `thunder.ts`, `ssh-session.ts`, and `tts-plan.ts` to auto-provision/shard across Thunder Compute GPU VMs (`tnr`), stream synthesis, and pull back MP3s + timings.
- **Outputs**:
  - `.cache/krv-supertonic-audio/{USFM}/{CHAPTER}.mp3` (gitignored, uploaded to R2).
  - `public/data/timings/krv-supertonic/{USFM}.json` (committed static verse start timestamps).
- **Upload to R2**: `bun run audio:upload-krv` (`scripts/upload-krv-audio.ts`) uploads MP3s concurrently via `wrangler r2 object put` with a local resume checkpoint (`.cache/krv-r2-uploaded.json`).

### Client Build & Production Deploy (`bun run build`, `bun run deploy`)

- `scripts/build-client.ts` runs `Bun.build` on `index.html` into `dist/client/`, copies `public/`, and emits `.assetsignore`.
- As a hard safety check, `build-client.ts` **aborts the build** if `public/data/bibles/esv/` exists, preventing accidental bundling of copyrighted ESV text.
- `bun run deploy` runs `wrangler deploy` to publish the Worker (`src/worker/index.ts`), `dist/client/` assets, and R2 binding (`AUDIO_BUCKET`).

---

## 7. Key Invariants & Onboarding Checklist

### Critical Guardrails (Do Not Break)

1. **Never commit or bundle ESV content**: Keep `data-sources/esv.spb` and `.cache/esv-local/` local-only, keep `/api/esv/*` on `Cache-Control: private, no-store`, and preserve `bible-loader.ts` client cache limits (`<= 400` verses, `<= 1/2` chapters per book).
2. **Preserve KRV 1961 verbatim text & attributions**: Never alter displayed Korean verse strings; keep AI narration attribution (`AI 낭독 · Supertonic 3`) and `LegalFooter` notices intact.
3. **Keep `public/_headers` and `src/worker/index.ts` CSP aligned**: External media/connect origins (e.g., `AUDIO_BASE_URL` if used, or `https://*.esv.org` in `media-src`) must match the strict CSP rules and `src/shared/url.ts` allowlists.
4. **TypeScript project boundaries**: `tsconfig.json` splits typechecking across `tsconfig.app.json`, `tsconfig.worker.json`, `tsconfig.scripts.json`, and `tsconfig.tests.json`. Keep DOM globals out of `src/shared/` and `src/worker/`.

### Getting Started Locally

```bash
bun install
cp .dev.vars.example .dev.vars   # add your free ESV_API_KEY from api.esv.org
bun run dev                      # http://127.0.0.1:5173 with HMR + Worker API
```

### Verification Commands

| Command           | What it checks                                                                                                           |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------- |
| `bun test`        | Runs all unit, morphological, TTS/SPB script, Worker API, and React UI tests (`tests/`, Happy DOM + mocked fetch/audio). |
| `bun run check`   | Runs `bun fmt --check` (`bunfig.toml`: tabs, width 100, sorted imports) and `bun check -b` across all TS projects.       |
| `bun run build`   | Typechecks and builds the production client bundle into `dist/client/`.                                                  |
| `bun run preview` | Builds and serves the production bundle locally on `http://127.0.0.1:4173`.                                              |
