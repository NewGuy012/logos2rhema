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

## macOS Menu Bar App

A lightweight native **Swift 6 / SwiftUI + AppKit** menu bar app (`macos/`, macOS 14+, zero third-party Swift dependencies, ~5.6 MB `.app`) for listening to and reading `개역한글` and `ESV®` directly from the macOS menu bar.

<div align="center">
<img src="docs/macos-menubar.png" alt="Logos2Rhema macOS menu bar app — expanded bilingual reader, audio-only mini-player, and passage picker" width="760" />
</div>

- **Audio-First Menu Bar Experience** — Switch between the drag-resizable bilingual reader and an audio-only Mini-Player, or pop out a pinnable floating window (`⌥⌘B` global shortcut, no Accessibility permission required).
- **Native macOS Media Integration** — Hardware media keys, Control Center / Now Playing metadata, `0.1x–2.0x` playback speed, sleep timer (`15–60 min` or End of Chapter), and Launch at Login.
- **Offline Korean + Live ESV®** — Bundles compressed `개역한글` (1961) text and verse-sync timings for instant offline reading, while streaming `ESV®` text and audio live under Crossway's non-commercial terms.

```bash
bun run macos:run      # build release bundle and open dist/macos/Logos2Rhema.app
bun run macos:install  # install to /Applications/Logos2Rhema.app (enables Launch at Login)
bun run macos:dmg      # package dist/macos/Logos2Rhema.dmg and .zip
bun run macos:test     # run Swift unit tests (Logos2RhemaCoreTests)
```

## Licensing & Attribution

See [Licensing.md](docs/Licensing.md) for full details, upstream sources, and build-time modifications.

| Component                                   | Attribution & Terms                                                                                                                                      |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Korean Scripture (`개역한글`, KRV 1961)** | **대한성서공회** (Korean Bible Society) — economic rights expired in South Korea (Dec 31, 2011; see Licensing.md for U.S. URAA notes); rendered verbatim |
| **Korean AI Audio (`Supertonic 3`)**        | **Supertone** (`MIT` SDK / `BigScience OpenRAIL-M` weights) — disclosed across the app as AI narration (`개역한글 · AI 낭독`)                            |
| **English Scripture & Audio (`ESV®`)**      | **Crossway** — streamed live under non-commercial [ESV API](https://api.esv.org/) terms ([ESV.org](https://www.esv.org))                                 |
| **Commentaries**                            | **Tyndale Open Study Notes** (`CC BY-SA 4.0`) and **Matthew Henry Commentary** (`Public Domain`) via [HelloAO](https://bible.helloao.org/)               |
| **Bundled Korean Lexicon**                  | Compiled from **KRDICT** (`CC BY-SA 2.0 KR`), **Korean Wiktionary / Kaikki.org** (`CC BY-SA 4.0` / `GFDL`), and **Kengdic** (`MPL 2.0` / `LGPL 2.0+`)    |
