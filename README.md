<div align="center">

# Logos2Rhema

**Bilingual Bible reader (`ESV®` · `개역한글`) for reading, listening, and learning Korean side-by-side.**

### [Open Live App → logos2rhema.juyoung-m-yoo.workers.dev](https://logos2rhema.juyoung-m-yoo.workers.dev/)

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Edge_App-8b5a3c?style=flat-square&logo=cloudflareworkers&logoColor=white)](https://logos2rhema.juyoung-m-yoo.workers.dev/)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-runtime_%26_test-000000?style=flat-square&logo=bun&logoColor=white)

<br />

<img src="docs/home-page.png" alt="Logos2Rhema home page" width="760" />

</div>

---

## Features

- 📖 **Side-by-Side Scripture** — Read English (`ESV®`) and Korean (`개역한글`) verse by verse, flip stack order (`EN / 한` ↔ `한 / EN`), copy quotes or verse links, and practice recall with **Study Mode** blur.
- 🧠 **Verse of the Day & Memorize** — Daily bilingual verses on Home plus a dedicated **Memorize** flashcard view with multi-verse ranges, starter packs, and Korean audio.
- 🔎 **Korean Dictionary & Grammar** — Hover or tap any Korean word for stem analysis, Revised Romanization, Korean speech pronunciation, saved words, and a chapter **Dictionary** panel (Words & Grammar).
- 🎧 **Verse-Synced Audio** — Listen to **Supertonic 3** Korean AI narration (`개역한글 · AI 낭독`) with two-way verse sync, `0.1x–2.0x` speed, and `±10s` skip alongside **ESV®** audio.
- 📚 **Study Commentaries** — Switch between **Tyndale Open Study Notes** and **Matthew Henry Commentary** synced to your active verse, with search and book introductions.
- 🧭 **Fast Navigation & Personalization** — Jump via English or Korean references (`John 3:16`, `요 3:16`), mark a **Reading Ribbon**, manage bookmarks and highlights, and customize theme (`Paper` / `Sepia` / `Dark`), font, size, and weight.

## Keyboard Shortcuts

| Shortcut        | Action                                                                                    |
| :-------------- | :---------------------------------------------------------------------------------------- |
| `⌘K` / `Ctrl+K` | Open or close passage quick jump                                                          |
| `⌘H` / `Ctrl+H` | Toggle highlight on selected verse text                                                   |
| `←` / `→`       | Skip audio `±10s` while playing, switch chapters when paused, or step Memorize flashcards |

## Tech Stack

| Layer              | Technology                                                                                                                                    |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend**       | [React 19](https://react.dev/), modular editorial CSS (`Paper` / `Sepia` / `Dark`, code-split views)                                          |
| **Edge & Storage** | [Cloudflare Workers](https://workers.cloudflare.com/) + R2                                                                                    |
| **Tooling**        | [TypeScript](https://www.typescriptlang.org/), [Bun](https://bun.sh/), [Wrangler](https://developers.cloudflare.com/workers/wrangler/)        |
| **Data & Audio**   | Bundled KRV 1961 & Korean lexicon (`public/data/`), live [ESV API](https://api.esv.org/), [HelloAO](https://bible.helloao.org/), Supertonic 3 |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the architecture overview and data pipelines.

## Quick Start

```bash
bun install
cp .dev.vars.example .dev.vars   # add your free ESV_API_KEY from api.esv.org
bun run dev
```

Korean Scripture, the Korean lexicon, and HelloAO commentaries work out of the box; adding `ESV_API_KEY` enables live English `ESV®` text and audio.

### Scripts

| Command                             | Description                                            |
| :---------------------------------- | :----------------------------------------------------- |
| `bun run dev`                       | Start dev server with HMR and local Worker API         |
| `bun test`                          | Run unit, Worker API, React, and TTS/R2 pipeline tests |
| `bun run check`                     | Check formatting, lint rules, and TypeScript types     |
| `bun run lint`                      | Lint JavaScript and TypeScript (type-aware)            |
| `bun run format`                    | Format codebase                                        |
| `bun run build`                     | Typecheck and build client bundle into `dist/client/`  |
| `bun run preview`                   | Build and serve the production client locally          |
| `bun run deploy`                    | Build client bundle and deploy to Cloudflare Workers   |
| `bun run data:build`                | Rebuild bundled KRV chapters and Korean lexicon        |
| `bun run audio:generate-krv`        | Generate Supertonic 3 KRV audio and verse timings      |
| `bun run audio:generate-krv:remote` | Offload KRV audio generation to Thunder Compute        |
| `bun run audio:upload-krv`          | Upload KRV MP3s to Cloudflare R2 via Wrangler          |

## Licensing & Attribution

See [Licensing.md](docs/Licensing.md) for full details, upstream sources, and build-time modifications.

| Component                                   | Attribution & Terms                                                                                                                                      |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Korean Scripture (`개역한글`, KRV 1961)** | **대한성서공회** (Korean Bible Society) — economic rights expired in South Korea (Dec 31, 2011; see Licensing.md for U.S. URAA notes); rendered verbatim |
| **Korean AI Audio (`Supertonic 3`)**        | **Supertone** (`MIT` SDK / `BigScience OpenRAIL-M` weights) — disclosed across the app as AI narration (`개역한글 · AI 낭독`)                            |
| **English Scripture & Audio (`ESV®`)**      | **Crossway** — streamed live under non-commercial [ESV API](https://api.esv.org/) terms ([ESV.org](https://www.esv.org))                                 |
| **Commentaries**                            | **Tyndale Open Study Notes** (`CC BY-SA 4.0`) and **Matthew Henry Commentary** (`Public Domain`) via [HelloAO](https://bible.helloao.org/)               |
| **Bundled Korean Lexicon**                  | Compiled from **KRDICT** (`CC BY-SA 2.0 KR`), **Korean Wiktionary / Kaikki.org** (`CC BY-SA 4.0` / `GFDL`), and **Kengdic** (`MPL 2.0` / `LGPL 2.0+`)    |
