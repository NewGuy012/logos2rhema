import "./dom";

import { afterEach, describe, expect, it, mock } from "bun:test";

import { act } from "react";

import App from "../src/react-app/App";
import { HomePage } from "../src/react-app/components/HomePage";
import { MEMORIZE_CARDS_STORAGE_KEY } from "../src/react-app/lib/memorize";
import { getVerseOfTheDay } from "../src/react-app/lib/verse-of-the-day";
import { SUPERTONIC_COMPACT_BADGE, SUPERTONIC_TRACK_LABEL } from "../src/shared/audio-timings";
import { BIBLICAL_GLOSSARY, KRV_GRAMMAR_RULES } from "../src/shared/biblical-glossary";
import { formatVerseRefBilingual, getBookByNumber } from "../src/shared/books";
import {
	cleanupDom,
	createReaderFetchHandler,
	fireClick,
	fireHover,
	getButton,
	getByText,
	installMockAudio,
	installMockClipboard,
	makeBookResponse,
	makeChapterResponse,
	makeSupertonicTrack,
	mockMatchMedia,
	render,
	renderWithProviders,
	setInputValue,
	waitUntil,
	withMockFetch,
} from "./setup";

function setSelectValue(select: HTMLSelectElement, value: string): void {
	act(() => {
		select.value = value;
		select.dispatchEvent(new window.Event("change", { bubbles: true }));
	});
}

describe("HomePage Browse Sections (Audio, Commentary, Dictionary)", () => {
	afterEach(cleanupDom);
	it("browses chapter audio, plays synced audio, switches passages/languages, and opens reader", async () => {
		const mockAudio = installMockAudio({ emitTimeUpdateOnPlay: true });
		const onOpenPassage = mock(() => {});
		const fetchedUrls: string[] = [];

		try {
			await withMockFetch(
				(url) => {
					fetchedUrls.push(url);
					if (url.startsWith("/api/audio/")) {
						const parsed = new URL(url, "https://app.local");
						const lang = parsed.searchParams.get("lang");
						const refPath = parsed.pathname.replace("/api/audio/", "");
						const tracks = [];
						if (!lang || lang === "ko") {
							tracks.push(makeSupertonicTrack(`/api/audio/krv/${refPath}.mp3`));
						}
						if (!lang || lang === "en") {
							tracks.push({
								id: "esv-audio",
								label: "ESV Audio",
								language: "en" as const,
								url: `/api/audio/esv/${refPath}`,
							});
						}
						return Response.json({ tracks });
					}
					if (url.includes("/data/timings/krv-supertonic/")) {
						return Response.json({
							chapters: { "1": { "1": 0, "2": 8 }, "23": { "1": 0, "2": 5 } },
						});
					}
					return new Response(null, { status: 404 });
				},
				async () => {
					const { container } = renderWithProviders(<HomePage onOpenPassage={onOpenPassage} />);
					const browse = container.querySelector('section[aria-label="Browse"]') as ParentNode;
					expect(getButton(browse, "Browse").getAttribute("aria-expanded")).toBe("false");
					fireClick(getButton(browse, "Browse"));

					fireClick(getButton(browse, "Audio"));
					await waitUntil(() => {
						expect(getByText(browse, "Genesis 1")).toBeDefined();
						expect(getByText(browse, SUPERTONIC_COMPACT_BADGE)).toBeDefined();
						expect(getByText(browse, "Verse-synced")).toBeDefined();
						expect(browse.querySelector(".home-audio-track-label")?.textContent).toBe(
							SUPERTONIC_TRACK_LABEL,
						);
					});
					expect(fetchedUrls).toContain("/api/audio/GEN/1?lang=ko");
					expect(fetchedUrls).not.toContain("/api/audio/GEN/1?lang=en");
					expect(fetchedUrls).not.toContain("/api/audio/GEN/1");

					fireClick(getButton(browse, "Play audio"));
					await waitUntil(() => {
						expect(getButton(browse, "Pause audio")).toBeDefined();
						expect(getButton(browse, /Playing v\.1/)).toBeDefined();
					});

					fireClick(getButton(browse, "EN"));
					await waitUntil(() => {
						expect(fetchedUrls).toContain("/api/audio/GEN/1?lang=en");
						expect(getByText(browse, "ESV Audio")).toBeDefined();
					});
					expect(browse.querySelector(".home-audio-eyebrow")?.textContent).not.toContain(
						SUPERTONIC_COMPACT_BADGE,
					);
					expect(mockAudio.latest()?.src).toBe("/api/audio/esv/GEN/1");
					expect(mockAudio.latest()?.playCalls).toBeGreaterThan(0);

					// Switching back to 한 and EN on the same chapter reuses cached tracks without re-fetching
					fireClick(getButton(browse, "한"));
					fireClick(getButton(browse, "EN"));
					expect(fetchedUrls.filter((u) => u === "/api/audio/GEN/1?lang=en")).toHaveLength(1);

					const bookSelect = browse.querySelector(
						'select[aria-label="Select book"]',
					) as HTMLSelectElement;
					const chapterSelect = browse.querySelector(
						'select[aria-label="Select chapter"]',
					) as HTMLSelectElement;
					setSelectValue(bookSelect, "19");
					await waitUntil(() => expect(fetchedUrls).toContain("/api/audio/PSA/1"));
					setSelectValue(chapterSelect, "23");
					fireClick(getButton(browse, "한"));
					await waitUntil(() => {
						expect(getByText(browse, "Psalms 23")).toBeDefined();
						expect(getByText(browse, "Verse-synced")).toBeDefined();
					});

					fireClick(getButton(browse, "Open in Reader"));
					expect(onOpenPassage).toHaveBeenCalledWith(19, 23, undefined);
				},
			);
		} finally {
			mockAudio.restore();
		}
	});

	it("browses commentary, retries errors, filters notes, switches sources, and opens reader on commentary tab", async () => {
		const onOpenPassage = mock(() => {});
		let failFirst = true;

		await withMockFetch(
			(url) => {
				if (url === "/api/commentary/tyndale/GEN/1") {
					if (failFirst) {
						failFirst = false;
						return Response.json({ error: "Upstream unavailable" }, { status: 502 });
					}
					return Response.json({
						bookIntroduction: ["Genesis introduces creation and covenant."],
						entries: [
							{
								id: "tyndale:GEN:1:1",
								verseStart: 1,
								paragraphs: ["God created the heavens and the earth out of nothing."],
							},
							{
								id: "tyndale:GEN:1:3",
								verseStart: 3,
								paragraphs: ["God spoke light into existence."],
							},
						],
					});
				}
				if (url === "/api/commentary/matthew-henry/PSA/23") {
					return Response.json({
						entries: [
							{
								id: "matthew-henry:PSA:23:1",
								verseStart: 1,
								verseEnd: 6,
								heading: "The Lord Is My Shepherd",
								paragraphs: ["Grace and goodness follow the believer."],
							},
						],
					});
				}
				return Response.json({ entries: [] });
			},
			async () => {
				localStorage.setItem(
					"logos.reader.preferences.v1",
					JSON.stringify({ commentarySource: "tyndale" }),
				);
				const { container } = renderWithProviders(<HomePage onOpenPassage={onOpenPassage} />);
				const browse = container.querySelector('section[aria-label="Browse"]') as ParentNode;
				fireClick(getButton(browse, "Browse"));
				fireClick(getButton(browse, "Commentary"));
				await waitUntil(() => expect(getByText(browse, "Upstream unavailable")).toBeDefined());

				fireClick(getButton(browse, "Try again"));
				await waitUntil(() => expect(getByText(browse, /God created the heavens/)).toBeDefined());

				const searchInput = browse.querySelector("input[type='search']") as HTMLInputElement;
				setInputValue(searchInput, "v.3");
				expect(browse.querySelector('[data-commentary-id="tyndale:GEN:1:1"]')).toBeNull();
				expect(browse.querySelector('[data-commentary-id="tyndale:GEN:1:3"]')).not.toBeNull();
				fireClick(getButton(browse, "Clear commentary search"));

				fireClick(getButton(browse, "Matthew Henry"));
				setSelectValue(browse.querySelector('select[aria-label="Select book"]')!, "19");
				setSelectValue(browse.querySelector('select[aria-label="Select chapter"]')!, "23");
				await waitUntil(() => expect(getByText(browse, "The Lord Is My Shepherd")).toBeDefined());

				fireClick(getButton(browse, "v.1–6"));
				expect(onOpenPassage).toHaveBeenCalledWith(19, 23, 1, { rightRailTab: "commentary" });
				fireClick(getButton(browse, "Open in Reader"));
				expect(onOpenPassage).toHaveBeenCalledWith(19, 23, undefined, {
					rightRailTab: "commentary",
				});
			},
		);
	});

	it("browses dictionary glossary, lexicon search, chapter vocab, KRV grammar, and App commentary jump", async () => {
		const onOpenPassage = mock(() => {});
		const restoreMatchMedia = mockMatchMedia(true);

		try {
			await withMockFetch(
				createReaderFetchHandler({
					lexicon: {
						평안: { gloss: "peace / well-being", hanja: "平安", pos: "noun" },
						찬송가: { gloss: "hymnal / hymn", pos: "noun" },
					},
					esv: () =>
						makeChapterResponse("esv", 1, "GEN", 1, [{ verse: 1, text: "In the beginning." }]),
					krv: () =>
						makeBookResponse("krv", 1, "GEN", {
							"1": [{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" }],
						}),
					commentary: () =>
						Response.json({
							entries: [
								{
									id: "tyndale:GEN:1:1",
									verseStart: 1,
									paragraphs: ["Genesis 1:1 commentary note."],
								},
							],
						}),
				}),
				async () => {
					const { container, unmount } = renderWithProviders(
						<HomePage onOpenPassage={onOpenPassage} />,
					);
					const browse = container.querySelector('section[aria-label="Browse"]') as ParentNode;
					fireClick(getButton(browse, "Browse"));
					fireClick(getButton(browse, "Dictionary"));

					const expectedCount = (Object.keys(BIBLICAL_GLOSSARY).length + 1).toLocaleString();
					await waitUntil(() => expect(getByText(browse, `${expectedCount} words`)).toBeDefined());

					const dictSearch = browse.querySelector("input[type='search']") as HTMLInputElement;
					setInputValue(dictSearch, "taecho");
					expect(getByText(browse, "태초")).toBeDefined();
					setInputValue(dictSearch, "hymnal");
					expect(getByText(browse, "찬송가")).toBeDefined();
					fireClick(getButton(browse, "Clear dictionary search"));

					fireClick(getButton(browse, "Verbs"));
					expect(getByText(browse, "창조하다")).toBeDefined();
					expect(browse.textContent).not.toContain("찬송가");

					fireClick(getButton(browse, "By Chapter"));
					await waitUntil(() => expect(getByText(browse, "Genesis 1 Words")).toBeDefined());
					fireClick(getButton(browse, "v.1"));
					expect(onOpenPassage).toHaveBeenCalledWith(1, 1, 1, { rightRailTab: "dictionary" });

					fireClick(getButton(browse, "KRV Grammar"));
					expect(getByText(browse, KRV_GRAMMAR_RULES[0].pattern)).toBeDefined();

					// App integration: saving a word from Home Dictionary updates Favorites -> Saved Words,
					// and jumping from HomePage Commentary opens Reader on Commentary tab
					unmount();
					const app = render(<App />);
					const appBrowse = app.container.querySelector(
						'section[aria-label="Browse"]',
					) as ParentNode;
					fireClick(getButton(appBrowse, "Browse"));
					fireClick(getButton(appBrowse, "Dictionary"));
					const appDictSearch = appBrowse.querySelector("input[type='search']") as HTMLInputElement;
					setInputValue(appDictSearch, "taecho");
					await waitUntil(() =>
						expect(getButton(appBrowse, "Save 태초 to saved words")).toBeDefined(),
					);
					fireClick(getButton(appBrowse, "Save 태초 to saved words"));
					expect(getButton(appBrowse, "Remove 태초 from saved words")).toBeDefined();

					const appFavoritesSection = app.container.querySelector(
						".home-favorites-section",
					) as HTMLElement;
					expect(getButton(appFavoritesSection, /Favorites/)?.textContent).toContain("1");
					fireClick(getButton(appFavoritesSection, /Favorites/));
					expect(getByText(appFavoritesSection, "Saved Words (1)")).toBeDefined();
					expect(getByText(appFavoritesSection, "태초")).toBeDefined();

					fireClick(getButton(appBrowse, "Commentary"));
					await waitUntil(() =>
						expect(getByText(appBrowse, "Genesis 1:1 commentary note.")).toBeDefined(),
					);
					fireClick(getButton(appBrowse, "Open in Reader"));
					await waitUntil(() => {
						expect(window.location.hash).toBe("#/GEN/1");
						expect(app.container.querySelector("#footnotes .panel-title")?.textContent).toBe(
							"Commentary",
						);
						expect(getByText(app.container, "Genesis 1:1 commentary note.")).toBeDefined();
					});
				},
			);
		} finally {
			restoreMatchMedia();
		}
	});

	it("renders Verse of the Day in hero with day browse controls, clickable ref, disabled hover tooltips, ESV fallback retry, and Psalm 1:2 in About", async () => {
		const today = getVerseOfTheDay();
		const yesterday = getVerseOfTheDay(new Date(), -1);
		const nextDay = getVerseOfTheDay(new Date(), 1);
		const todayBook = getBookByNumber(today.ref.bookNumber)!;
		const yesterdayBook = getBookByNumber(yesterday.ref.bookNumber)!;
		const nextBook = getBookByNumber(nextDay.ref.bookNumber)!;

		const onOpenPassage = mock(() => {});
		const onOpenMemorize = mock(() => {});
		const mockClipboard = installMockClipboard();
		const mockAudio = installMockAudio({ emitTimeUpdateOnPlay: true });
		let failTodayEsv = true;
		const todayRange =
			today.ref.verseEnd && today.ref.verseEnd > today.ref.verseStart
				? `${today.ref.verseStart}-${today.ref.verseEnd}`
				: String(today.ref.verseStart);
		const todayAudioEnd = today.ref.verseEnd ?? today.ref.verseStart;

		try {
			await withMockFetch(
				createReaderFetchHandler({
					lexicon: {
						하나님: { gloss: "God", pos: "name" },
					},
					audio: (url) => {
						if (
							url ===
							`/api/audio/${todayBook.usfm}/${today.ref.chapter}?lang=en&verses=${todayRange}`
						) {
							return Response.json({
								tracks: [
									{
										id: `esv-api:${todayBook.usfm}:${today.ref.chapter}:${todayRange}`,
										label: "David Cochran Heath (ESV)",
										language: "en",
										url: "https://audio.esv.org/hw/votd-today.mp3",
									},
								],
							});
						}
						if (url === `/api/audio/${todayBook.usfm}/${today.ref.chapter}?lang=ko`) {
							return Response.json({
								tracks: [
									makeSupertonicTrack(`/api/audio/krv/${todayBook.usfm}/${today.ref.chapter}`),
								],
							});
						}
						return Response.json({ tracks: [] });
					},
					timings: (url) => {
						if (url === `/data/timings/krv-supertonic/${todayBook.usfm}.json`) {
							return Response.json({
								chapters: {
									[String(today.ref.chapter)]: {
										[String(today.ref.verseStart)]: 12.5,
										[String(todayAudioEnd + 1)]: 20.0,
									},
								},
							});
						}
						return new Response("Not Found", { status: 404 });
					},
					krv: (url) => {
						const matched = [today.ref, yesterday.ref, nextDay.ref].filter((ref) => {
							const book = getBookByNumber(ref.bookNumber)!;
							return url.endsWith(`/${book.usfm}.json`);
						});
						if (matched.length === 0) {
							return new Response("Not Found", { status: 404 });
						}
						const book = getBookByNumber(matched[0].bookNumber)!;
						const chapters: Record<string, Array<{ verse: number; text: string }>> = {};
						for (const ref of matched) {
							const key = String(ref.chapter);
							const list = (chapters[key] ??= []);
							const end = ref.verseEnd ?? ref.verseStart;
							for (let v = ref.verseStart; v <= end; v++) {
								if (list.some((item) => item.verse === v)) continue;
								list.push({
									verse: v,
									text:
										ref === today.ref
											? `하나님이 ${book.ko} ${ref.chapter}:${v}`
											: `${book.ko} ${ref.chapter}:${v}`,
								});
							}
						}
						return makeBookResponse("krv", book.number, book.usfm, chapters);
					},
					esv: (url) => {
						for (const [book, ref, text] of [
							[todayBook, today.ref, "Today ESV verse text."],
							[yesterdayBook, yesterday.ref, "Yesterday ESV verse text."],
							[nextBook, nextDay.ref, "Tomorrow ESV verse text."],
						] as const) {
							const range =
								ref.verseEnd && ref.verseEnd > ref.verseStart
									? `${ref.verseStart}-${ref.verseEnd}`
									: String(ref.verseStart);
							if (url !== `/api/esv/${book.usfm}/${ref.chapter}/${range}`) continue;
							if (ref === today.ref && failTodayEsv) {
								failTodayEsv = false;
								return Response.json({ error: "Rate limited" }, { status: 429 });
							}
							return makeChapterResponse("esv", book.number, book.usfm, ref.chapter, [
								{ verse: ref.verseStart, text },
							]);
						}
						return new Response("Not Found", { status: 404 });
					},
				}),
				async () => {
					localStorage.setItem(
						MEMORIZE_CARDS_STORAGE_KEY,
						JSON.stringify([
							{ id: "43:3:16", bookNumber: 43, chapter: 3, verseStart: 16, createdAt: 1 },
							{ id: "19:23:1", bookNumber: 19, chapter: 23, verseStart: 1, createdAt: 2 },
							{ id: "45:8:28", bookNumber: 45, chapter: 8, verseStart: 28, createdAt: 3 },
							{ id: "50:4:6", bookNumber: 50, chapter: 4, verseStart: 6, createdAt: 4 },
						]),
					);
					const { container } = renderWithProviders(
						<HomePage onOpenMemorize={onOpenMemorize} onOpenPassage={onOpenPassage} />,
					);

					const votd = container.querySelector(".votd-card") as HTMLElement;
					expect(votd).not.toBeNull();
					expect(getByText(votd, "Verse of the Day")).toBeDefined();
					expect(getByText(votd, today.displayDate)).toBeDefined();
					expect(getByText(votd, formatVerseRefBilingual(today.ref).refEn)).toBeDefined();
					expect(getByText(votd, formatVerseRefBilingual(today.ref).refKo)).toBeDefined();
					expect(votd.querySelectorAll(".votd-ref-link > .votd-ref-text")).toHaveLength(1);

					// About section displays the Psalm 1:2 motto
					const about = container.querySelector(
						'section[aria-label="About Logos2Rhema"]',
					) as HTMLElement;
					const motto = about.querySelector(".home-about-motto");
					expect(motto?.textContent).toContain("but his delight is in the law of the Lord");
					expect(motto?.textContent).toContain("Psalm 1:2");

					await waitUntil(() => {
						expect(getByText(votd, "하나님이")).toBeDefined();
						expect(getByText(votd, "English (ESV) unavailable")).toBeDefined();
					});

					// Retry loads ESV cleanly
					fireClick(getButton(votd, "Retry"));
					await waitUntil(() => expect(getByText(votd, /Today ESV verse text\./)).toBeDefined());

					// Quick copy on Verse of the Day copies bilingual text and canonical link
					fireClick(getButton(votd, "Copy bilingual verse"));
					await waitUntil(() =>
						expect(getButton(votd, "Copy bilingual verse").className).toContain("active"),
					);
					expect(mockClipboard.copied.at(-1)).toContain("Today ESV verse text.");
					expect(mockClipboard.copied.at(-1)).toContain(formatVerseRefBilingual(today.ref).refEn);
					expect(mockClipboard.copied.at(-1)).toContain("(ESV / 개역한글)");

					fireClick(getButton(votd, "Copy verse link"));
					await waitUntil(() =>
						expect(getButton(votd, "Copy verse link").className).toContain("active"),
					);
					expect(mockClipboard.copied.at(-1)).toContain(
						`#/${todayBook.usfm}/${today.ref.chapter}/${today.ref.verseStart}`,
					);

					// Hovering Korean text on Verse of the Day does not render interactive word buttons or tooltips
					expect(votd.querySelectorAll(".ko-word-btn")).toHaveLength(0);
					fireHover(getByText(votd, "하나님이"), true);
					expect(document.body.querySelector('[role="tooltip"]')).toBeNull();

					// Clicking the bilingual reference opens the passage in the reader
					fireClick(getButton(votd, formatVerseRefBilingual(today.ref).refEn));
					expect(onOpenPassage).toHaveBeenCalledWith(
						today.ref.bookNumber,
						today.ref.chapter,
						today.ref.verseStart,
					);

					// Play English (ESV) and Korean (Supertonic 3) icon-only audio buttons aligned beside each language
					const enAudioBtn = getButton(votd, /Listen to English verse/);
					const koAudioBtn = getButton(votd, /Listen to Korean verse/);
					expect(enAudioBtn.textContent).toBe("");
					expect(koAudioBtn.textContent).toBe("");
					expect(enAudioBtn.closest(".votd-footer")).toBeNull();
					expect(koAudioBtn.closest(".votd-footer")).toBeNull();
					expect(
						enAudioBtn.closest(".votd-line-wrap")?.querySelector(".votd-en-quote"),
					).not.toBeNull();
					expect(
						koAudioBtn.closest(".votd-line-wrap")?.querySelector(".votd-ko-quote"),
					).not.toBeNull();
					expect(enAudioBtn.closest(".votd-line-wrap")?.lastElementChild).toBe(enAudioBtn);
					expect(koAudioBtn.closest(".votd-line-wrap")?.lastElementChild).toBe(koAudioBtn);

					fireClick(enAudioBtn);
					await waitUntil(() => {
						const audio = mockAudio.latest();
						expect(audio?.src).toBe("https://audio.esv.org/hw/votd-today.mp3");
						expect(audio?.paused).toBe(false);
					});
					expect(getButton(votd, /Pause English verse/).getAttribute("aria-pressed")).toBe("true");

					// Switching to Korean audio slices Supertonic 3 to today's verse and auto-stops at boundary
					fireClick(koAudioBtn);
					await waitUntil(() => {
						const audio = mockAudio.latest();
						expect(audio?.src).toBe(`/api/audio/krv/${todayBook.usfm}/${today.ref.chapter}`);
						expect(audio?.currentTime).toBe(12.5);
						expect(audio?.paused).toBe(false);
					});
					expect(getButton(votd, /Pause Korean verse/).getAttribute("aria-pressed")).toBe("true");
					act(() => {
						mockAudio.latest().currentTime = 19.95;
						mockAudio.emit("timeupdate");
					});
					expect(mockAudio.latest()?.paused).toBe(true);

					// Restart audio, then verify browsing to Previous verse stops playback cleanly
					fireClick(getButton(votd, /Listen to English verse/));
					await waitUntil(() => expect(mockAudio.latest()?.paused).toBe(false));

					// Browse Previous / Next / Today
					fireClick(getButton(votd, "Previous verse"));
					await waitUntil(() => {
						expect(mockAudio.latest()?.paused).toBe(true);
						expect(getByText(votd, yesterday.displayDate)).toBeDefined();
						expect(getByText(votd, formatVerseRefBilingual(yesterday.ref).refEn)).toBeDefined();
						expect(getByText(votd, /Yesterday ESV verse text\./)).toBeDefined();
					});
					expect(getButton(votd, "Today")).toBeDefined();

					// Missing ESV audio track surfaces a clear status note without falling back to TTS
					fireClick(getButton(votd, /Listen to English verse/));
					await waitUntil(() =>
						expect(getByText(votd, "English (ESV) audio unavailable.")).toBeDefined(),
					);

					fireClick(getButton(votd, "Next verse"));
					fireClick(getButton(votd, "Next verse"));
					await waitUntil(() => {
						expect(getByText(votd, nextDay.displayDate)).toBeDefined();
						expect(getByText(votd, formatVerseRefBilingual(nextDay.ref).refEn)).toBeDefined();
						expect(getByText(votd, /Tomorrow ESV verse text\./)).toBeDefined();
					});

					fireClick(getButton(votd, "Today"));
					await waitUntil(() => {
						expect(getByText(votd, today.displayDate)).toBeDefined();
						expect(getByText(votd, formatVerseRefBilingual(today.ref).refEn)).toBeDefined();
						expect(getByText(votd, /Today ESV verse text\./)).toBeDefined();
					});
					expect(votd.querySelector(".votd-today-btn")).toBeNull();

					expect(
						Array.from(
							container.querySelectorAll("main.home-container > section.home-section"),
						).map((section) => section.getAttribute("aria-label")),
					).toEqual([
						"Continue Where You Left Off",
						"Browse",
						"Favorites",
						"Memorize",
						"About Logos2Rhema",
					]);

					// Collapsible Memorize section starts collapsed, then reveals Scripture Memorization card
					const studySection = container.querySelector(".home-study-section") as HTMLElement;
					const studyToggle = getButton(studySection, /Memorize/);
					expect(studyToggle.getAttribute("aria-expanded")).toBe("false");
					expect(container.querySelector(".home-memorize-card")).toBeNull();
					fireClick(studyToggle);
					expect(studyToggle.getAttribute("aria-expanded")).toBe("true");
					expect(studySection.querySelector(".home-continue-subtitle")?.textContent).toBe(
						"Scripture Memorization · 말씀 암송",
					);
					expect(getByText(container, /4 saved verses/)).toBeDefined();
					fireClick(getButton(container, "Open"));
					expect(onOpenMemorize).toHaveBeenCalledTimes(1);
				},
			);
		} finally {
			mockAudio.restore();
			mockClipboard.restore();
		}
	});
});
