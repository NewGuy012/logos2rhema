import "./dom";

import { afterEach, describe, expect, it, mock } from "bun:test";

import { act, type ComponentProps, StrictMode } from "react";

import App from "../src/react-app/App";
import { AudioControlRail } from "../src/react-app/components/AudioControlRail";
import { FavoritesList } from "../src/react-app/components/FavoritesList";
import { FloatingBottomBar } from "../src/react-app/components/FloatingBottomBar";
import { HomePage } from "../src/react-app/components/HomePage";
import { PassagePicker } from "../src/react-app/components/PassagePicker";
import { StudyRightRail } from "../src/react-app/components/StudyRightRail";
import { TopBar } from "../src/react-app/components/TopBar";
import { VerseBlock } from "../src/react-app/components/VerseBlock";
import { useHumanAudio } from "../src/react-app/hooks/useHumanAudio";
import { useDismissListeners } from "../src/react-app/hooks/usePopover";
import { useVerseAudio } from "../src/react-app/hooks/useVerseAudio";
import { readStoredFavorites } from "../src/react-app/lib/favorites";
import { readStoredHighlights } from "../src/react-app/lib/highlights";
import {
	READING_RIBBON_STORAGE_KEY,
	readStoredReadingRibbon,
} from "../src/react-app/lib/reading-ribbon";
import { readStoredSavedWords, SAVED_WORDS_STORAGE_KEY } from "../src/react-app/lib/saved-words";
import { speakKoreanWord, stopKoreanSpeech } from "../src/react-app/lib/speech";
import {
	SUPERTONIC_LICENSE_NAME,
	SUPERTONIC_LICENSE_URL,
	SUPERTONIC_MOBILE_BADGE,
	SUPERTONIC_TRACK_ATTRIBUTION,
} from "../src/shared/audio-timings";
import { analyzeKoreanChapter } from "../src/shared/korean-morphology";
import type { AudioTrackOption } from "../src/shared/types";
import {
	abortAwareFetch,
	cleanupDom,
	createReaderFetchHandler,
	fireClick,
	fireDrag,
	fireHover,
	getButton,
	getByText,
	installMockAudio,
	installMockClipboard,
	makeBookResponse,
	makeChapterResponse,
	makeFallbackKrvBook,
	makeMockTimeStore,
	makeSupertonicTrack,
	makeSyntheticEsvResponse,
	mockMatchMedia,
	mockScrollIntoView,
	mockViewportSize,
	noop,
	render,
	renderHook,
	renderWithProviders,
	setInputValue,
	submitForm,
	waitUntil,
	withMockFetch,
} from "./setup";

function setupMockKoreanSpeech(options?: { autoComplete?: boolean }) {
	const autoComplete = options?.autoComplete ?? true;
	const spoken: Array<{ text: string; lang: string; rate: number }> = [];
	const origSynth = Object.getOwnPropertyDescriptor(window, "speechSynthesis");
	const origUtterance = Object.getOwnPropertyDescriptor(window, "SpeechSynthesisUtterance");
	let lastUtterance: MockUtterance | null = null;

	class MockUtterance {
		text: string;
		lang = "";
		rate = 1;
		voice: unknown = null;
		onstart: (() => void) | null = null;
		onend: (() => void) | null = null;
		onerror: ((e: { error: string }) => void) | null = null;
		constructor(text: string) {
			this.text = text;
		}
	}

	Object.defineProperty(window, "SpeechSynthesisUtterance", {
		configurable: true,
		value: MockUtterance,
	});
	Object.defineProperty(window, "speechSynthesis", {
		configurable: true,
		value: {
			cancel: noop,
			getVoices: () => (autoComplete ? [{ lang: "ko-KR", localService: true, name: "Yuna" }] : []),
			speak: (u: MockUtterance) => {
				lastUtterance = u;
				spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
				if (autoComplete) {
					u.onstart?.();
					u.onend?.();
				}
			},
		},
	});

	return {
		spoken,
		getLastUtterance: () => lastUtterance,
		restore: () => {
			if (origSynth) Object.defineProperty(window, "speechSynthesis", origSynth);
			else delete (window as { speechSynthesis?: unknown }).speechSynthesis;
			if (origUtterance) Object.defineProperty(window, "SpeechSynthesisUtterance", origUtterance);
			else delete (window as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
		},
	};
}

function selectTextRange(node: Node, start: number, end: number) {
	const range = document.createRange();
	range.setStart(node, start);
	range.setEnd(node, end);
	const sel = window.getSelection();
	sel?.removeAllRanges();
	sel?.addRange(range);
	return sel;
}

const baseAudioProps = {
	bookEn: "Genesis",
	bookKo: "창세기",
	chapter: 1,
	hasPrev: false,
	hasNext: true,
	tracks: [],
	preferredLang: "ko" as const,
	activeTrack: null,
	isPlaying: false,
	isLoading: false,
	timeStore: makeMockTimeStore(0, 120),
	playbackRate: 1,
	errorMessage: null,
	onPrevChapter: noop,
	onNextChapter: noop,
	onOpenPicker: noop,
	onTogglePlay: noop,
	onSeek: noop,
	onSkipBy: noop,
	onSelectLanguage: noop,
	onChangeSpeed: noop,
};

describe("Reader UI & Audio Hooks", () => {
	afterEach(cleanupDom);
	const analysis = analyzeKoreanChapter([
		{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" },
	]);
	const sampleVerse = {
		verse: 1,
		enText: "In the beginning, God created the heavens and the earth.",
		koText: "태초에 하나님이 천지를 창조하시니라",
		tokens: analysis.tokensByVerse.get(1) ?? [],
	};

	function makeVerseProps(
		overrides: Partial<ComponentProps<typeof VerseBlock>> = {},
	): ComponentProps<typeof VerseBlock> {
		return {
			verse: sampleVerse,
			stackOrder: "en-first",
			studyMask: "none",
			isSelected: false,
			isAudioActive: false,
			isFavorited: false,
			hasVerseTimestamps: false,
			onSelectVerse: noop,
			onToggleFavorite: noop,
			onSelectFootnote: noop,
			...overrides,
		};
	}

	it("handles VerseBlock order, selection filtering, and KoreanToken tooltip/speech", async () => {
		const onToggleRibbon = mock(() => {});
		const onToggleFavorite = mock(() => {});
		const onToggleSaveWord = mock(() => {});
		const onCopyVerse = mock(() => {});
		const onSelectFootnote = mock(() => {});
		const onSelectVerse = mock((_n: number) => {});
		const verseProps = makeVerseProps({
			bookNumber: 1,
			chapter: 1,
			verse: {
				...sampleVerse,
				heading: "The Creation",
				tokens: [
					...sampleVerse.tokens,
					{
						raw: "낯선말",
						leadPunct: "",
						word: "낯선말",
						trailPunct: "",
						lemma: "낯선말",
						gloss: "see aligned English verse",
						matched: false,
					},
				],
			},
			onToggleSaveWord,
			onToggleRibbon,
			onToggleFavorite,
			onCopyVerse,
			onSelectFootnote,
			onSelectVerse,
		});

		const { container, rerender } = renderWithProviders(<VerseBlock {...verseProps} />);
		expect(container.querySelector("#verse-1")?.className).not.toContain("ribbon-active");
		const ribbonBtn = getButton(container, "Place reading ribbon on verse 1");
		expect(ribbonBtn.getAttribute("aria-pressed")).toBe("false");
		fireClick(ribbonBtn);
		expect(onToggleRibbon).toHaveBeenCalledTimes(1);
		fireClick(getButton(container, "Bookmark verse 1"));
		expect(onToggleFavorite).toHaveBeenCalledTimes(1);
		fireClick(getButton(container, "Copy verse 1"));
		expect(onCopyVerse).toHaveBeenCalledTimes(1);
		expect(onSelectVerse).not.toHaveBeenCalled();

		// Clicking prose/heading selects verse; clicking during text selection does not
		fireClick(container.querySelector(".verse-en") as Element);
		fireClick(container.querySelector(".verse-heading") as Element);
		expect(onSelectVerse).toHaveBeenCalledTimes(2);

		const enLine = container.querySelector(".verse-en") as HTMLElement;
		const sel = selectTextRange(enLine.firstChild as Text, 7, 16);
		fireClick(enLine);
		expect(onSelectVerse).toHaveBeenCalledTimes(2);
		sel?.removeAllRanges();

		rerender(
			<VerseBlock {...verseProps} stackOrder="ko-first" isRibbon={true} isFavorited={true} />,
		);
		expect(container.querySelector("#verse-1")?.className).toContain("ribbon-active");
		expect(
			getButton(container, "Remove reading ribbon from verse 1").getAttribute("aria-pressed"),
		).toBe("true");
		expect(container.querySelectorAll(".verse-lines > p")[0]?.className).toContain("verse-ko");

		const wordBtn = getButton(container, "창조하시니라");
		const { spoken, restore } = setupMockKoreanSpeech();
		try {
			fireHover(wordBtn, true);
			const tooltip = document.body.querySelector(
				'[role="dialog"][aria-label*="dictionary entry"]',
			) as HTMLElement;
			expect(tooltip.textContent).toContain("to create");
			expect(tooltip.textContent).toContain("[chang-jo-ha-si-ni-ra]");
			expect(tooltip.querySelector(".ko-tooltip-word")?.getAttribute("lang")).toBe("ko");

			fireClick(getButton(tooltip, "Pronounce 창조하시니라"));
			fireClick(getButton(tooltip, "Pronounce root 창조하다"));
			expect(spoken.map((s) => s.text)).toEqual(["창조하시니라", "창조하다"]);

			// Saving a matched word from tooltip triggers callback without dismissing tooltip
			fireClick(getButton(tooltip, "Save 창조하다 to saved words"));
			expect(onToggleSaveWord).toHaveBeenCalledWith({
				lemma: "창조하다",
				gloss: "to create",
				hanja: "創造하다",
				pos: "verb",
				grammarNote: "-시니라 (-시- (hon.) + -니라 (declarative))",
				bookNumber: 1,
				chapter: 1,
				verse: 1,
			});
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).not.toBeNull();

			// Leaving the word enters a brief grace period so moving into the tooltip stays open,
			// then leaving the tooltip closes immediately
			fireHover(wordBtn, false);
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).not.toBeNull();
			fireHover(tooltip, true);
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).not.toBeNull();
			fireHover(tooltip, false);
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).toBeNull();

			// Hovering another Korean word immediately replaces any open tooltip, and leaving it closes promptly
			const otherWordBtn = getButton(container, "하나님이");
			fireHover(wordBtn, true);
			fireHover(otherWordBtn, true);
			const activeTooltips = document.body.querySelectorAll(
				'[role="dialog"][aria-label*="dictionary entry"]',
			);
			expect(activeTooltips.length).toBe(1);
			expect(activeTooltips[0]?.textContent).toContain("하나님이");
			fireHover(otherWordBtn, false);
			await waitUntil(() => {
				expect(
					document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
				).toBeNull();
			});

			fireClick(wordBtn);
			expect(onSelectFootnote).toHaveBeenCalledWith("vocab-창조하다");

			// Tab enters the popover dialog and Escape dismisses while restoring focus to the trigger word
			wordBtn.focus();
			fireHover(wordBtn, true);
			act(() => {
				document.dispatchEvent(
					new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
				);
			});
			const openDialog = document.body.querySelector(
				'[role="dialog"][aria-label*="dictionary entry"]',
			) as HTMLElement;
			expect(openDialog.contains(document.activeElement)).toBe(true);
			act(() => {
				openDialog.dispatchEvent(
					new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
				);
			});
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).toBeNull();
			expect(document.activeElement).toBe(wordBtn);

			// Unmatched fallback word tooltip omits Save star button
			fireHover(getButton(container, "낯선말"), true);
			const unmatchedTooltip = document.body.querySelector(
				'[role="dialog"][aria-label*="dictionary entry"]',
			) as HTMLElement;
			expect(unmatchedTooltip.querySelector(".ko-tooltip-save-btn")).toBeNull();
			fireHover(getButton(container, "낯선말"), false);

			// Turning wordTooltip off hides any open tooltip and blocks hover/focus tooltips while keeping click lookup
			fireHover(wordBtn, true);
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).not.toBeNull();
			rerender(<VerseBlock {...verseProps} wordTooltip={false} />);
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).toBeNull();
			fireHover(wordBtn, true);
			act(() => {
				wordBtn.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
			});
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).toBeNull();
			fireClick(getButton(container, "낯선말"));
			expect(
				document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
			).toBeNull();
			fireClick(wordBtn);
			expect(onSelectFootnote).toHaveBeenCalledWith("vocab-창조하다");
		} finally {
			restore();
		}
	});

	it("renders FootnotesGuide disclosures, multi-verse menu, search, and scroll highlight", () => {
		const onJump = mock(() => {});
		const onToggleSaveWord = mock(() => {});
		const footnotes = [
			...analysis.footnotes,
			{
				id: "vocab-여호와",
				lemma: "여호와",
				surfaceForms: ["여호와", "여호와께"],
				verses: [4, 5, 7, 8, 10],
				gloss: "the LORD (Yahweh)",
				pos: "name" as const,
			},
		];
		const railProps: ComponentProps<typeof StudyRightRail> = {
			activeTab: "dictionary",
			onChangeTab: noop,
			onMinimize: noop,
			bookNumber: 1,
			bookEn: "Genesis",
			bookKo: "창세기",
			chapter: 1,
			footnotes,
			grammarNotes: analysis.grammarNotes,
			highlightedFootnoteId: null,
			savedWordIds: new Set(["태초"]),
			onToggleSaveWord,
			commentarySource: "tyndale",
			commentaryData: null,
			commentaryLoading: false,
			commentaryError: null,
			selectedVerse: null,
			onChangeCommentarySource: noop,
			onRetryCommentary: noop,
			onJumpToVerse: onJump,
		};

		const { container, rerender } = render(<StudyRightRail {...railProps} />);
		expect(container.querySelector(".vocab-list")).toBeNull();
		fireClick(getButton(container, `Words (${footnotes.length})`));
		expect(getByText(container, "[chang-jo-ha-da]")).toBeDefined();

		expect(getButton(container, "Remove 태초 from saved words").getAttribute("aria-pressed")).toBe(
			"true",
		);
		fireClick(getButton(container, "Save 여호와 to saved words"));
		expect(onToggleSaveWord).toHaveBeenCalledWith({
			lemma: "여호와",
			gloss: "the LORD (Yahweh)",
			hanja: undefined,
			pos: "name",
			grammarNote: undefined,
			bookNumber: 1,
			chapter: 1,
			verse: 4,
		});

		// Multi-verse menu & jump
		const multiRow = container.querySelector('[data-footnote-id="vocab-여호와"]') as ParentNode;
		fireClick(getButton(multiRow, "여호와 verses: v.4 and 4 more"));
		const verseMenu = document.body.querySelector(".verse-ref-menu") as ParentNode;
		expect(verseMenu.querySelectorAll(".verse-ref-menu-item")).toHaveLength(5);
		fireClick(getButton(verseMenu, "v.8"));
		expect(onJump).toHaveBeenCalledWith(8);
		expect(document.body.querySelector(".verse-ref-menu")).toBeNull();

		// Search auto-filters, tapping verse word clears filter and scrolls into view
		const dictSearch = container.querySelector("input[type='search']") as HTMLInputElement;
		setInputValue(dictSearch, "태초");
		expect(container.querySelector('[data-footnote-id="vocab-창조하다"]')).toBeNull();

		const scrollMock = mockScrollIntoView((el) => el.dataset.footnoteId);
		try {
			rerender(
				<StudyRightRail {...railProps} highlightedFootnoteId="vocab-창조하다" highlightSeq={1} />,
			);
			expect(dictSearch.value).toBe("");
			expect(scrollMock.ids.at(-1)).toBe("vocab-창조하다");
		} finally {
			scrollMock.restore();
		}
	});

	it("handles TopBar, HomePage scripture/genres/search, PassagePicker, and FavoritesList", async () => {
		const onOpenPassage = mock(() => {});
		const onSelectSavedItem = mock(() => {});
		const onJumpToRibbon = mock(() => {});
		const onOpenSearch = mock(() => {});

		localStorage.setItem(
			"logos.reader.preferences.v1",
			JSON.stringify({ bookNumber: 8, chapter: 4, verse: 12 }),
		);
		const topBar = renderWithProviders(
			<TopBar
				lastBookNumber={8}
				lastChapter={4}
				onGoHome={noop}
				onJumpToRibbon={onJumpToRibbon}
				onOpenPassage={onOpenPassage}
				onOpenSearch={onOpenSearch}
			/>,
		);
		expect(topBar.container.querySelector(".top-ribbon-btn")).toBeNull();
		expect(topBar.container.querySelector(".top-search-btn")).toBeNull();
		fireClick(getButton(topBar.container, "Read"));
		expect(onOpenSearch).toHaveBeenCalledTimes(1);
		fireClick(getButton(topBar.container, "Switch to dark mode"));
		expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
		fireClick(getButton(topBar.container, "Reader appearance settings"));
		fireClick(getButton(topBar.container, /^\s*Sans\s*$/));
		expect(getButton(topBar.container, /^\s*Sans\s*$/).getAttribute("aria-pressed")).toBe("true");
		fireClick(getButton(topBar.container, /^\s*Bold\s*$/));
		expect(getButton(topBar.container, /^\s*Bold\s*$/).getAttribute("aria-pressed")).toBe("true");
		topBar.unmount();

		localStorage.setItem(
			"logos.reader.preferences.v1",
			JSON.stringify({ bookNumber: 8, chapter: 4, verse: 12, theme: "dark", lightTheme: "paper" }),
		);
		localStorage.setItem(
			READING_RIBBON_STORAGE_KEY,
			JSON.stringify({ bookNumber: 43, chapter: 3, verse: 16, updatedAt: 1 }),
		);
		const homeTopBar = renderWithProviders(
			<TopBar
				activeView="home"
				lastBookNumber={8}
				lastChapter={4}
				onGoHome={noop}
				onJumpToRibbon={onJumpToRibbon}
				onOpenPassage={onOpenPassage}
				onOpenSearch={onOpenSearch}
			/>,
		);
		fireClick(getButton(homeTopBar.container, "Reader appearance settings"));
		const homePopover = homeTopBar.container.querySelector(".settings-popover") as HTMLElement;
		expect(homePopover).not.toBeNull();
		expect(homePopover.textContent).toContain("Theme");
		expect(homePopover.textContent).toContain("Text Weight");
		expect(homePopover.textContent).toContain("Study Mode");
		const topRibbonBtn = getButton(homeTopBar.container, "Jump to Reading Ribbon: John 3:16");
		expect(topRibbonBtn.textContent).toContain("John 3:16");
		fireClick(topRibbonBtn);
		expect(onJumpToRibbon).toHaveBeenCalledTimes(1);
		expect(homeTopBar.container.querySelector(".settings-popover")).toBeNull();
		fireClick(getButton(homeTopBar.container, "Switch to light mode"));
		expect(document.documentElement.getAttribute("data-theme")).toBe("paper");

		await withMockFetch(
			() => new Response(null, { status: 404 }),
			async () => {
				localStorage.setItem(
					"logos.reader.preferences.v1",
					JSON.stringify({ bookNumber: 8, chapter: 4, verse: 12 }),
				);
				const home = renderWithProviders(<HomePage onOpenPassage={onOpenPassage} />);
				await waitUntil(() =>
					expect(getByText(home.container, "English (ESV) unavailable")).toBeDefined(),
				);
				const browse = home.container.querySelector('section[aria-label="Browse"]') as ParentNode;
				const browseToggle = getButton(browse, "Browse");
				expect(browseToggle.getAttribute("aria-expanded")).toBe("false");
				expect(browse.querySelector(".home-browse-content")).toBeNull();
				fireClick(browseToggle);
				expect(browseToggle.getAttribute("aria-expanded")).toBe("true");
				expect(browse.querySelector(".home-shortcut-hint")?.textContent).toContain("⌘K");
				expect(browse.querySelector(".home-shortcut-hint")?.textContent).toContain("Ctrl+K");
				expect(browse.querySelectorAll(".books-grid-vertical")).toHaveLength(2);

				// 3-step Scripture browse: Book -> Chapter -> Verse (with step-back and auto-scroll)
				const scrollSpy = mockScrollIntoView((el) => el.getAttribute("aria-label") ?? undefined);
				try {
					fireClick(getButton(browse, /Ruth/));
					expect(
						browse.querySelector('.chapters-grid[aria-label="Select chapter"]'),
					).not.toBeNull();
					expect(scrollSpy.ids).toEqual(["Browse"]);
					fireClick(getButton(browse, /^\s*4\s*$/));
					const ruthVerseGrid = browse.querySelector(
						'.chapters-grid[aria-label="Select verse"]',
					) as HTMLElement;
					expect(ruthVerseGrid).not.toBeNull();
					expect(ruthVerseGrid.querySelectorAll("button")).toHaveLength(22);
					expect(getButton(ruthVerseGrid, /^\s*12\s*$/).className).toContain("current");
					expect(scrollSpy.ids).toEqual(["Browse", "Browse"]);
					fireClick(getButton(browse, "Back to chapters"));
					expect(
						browse.querySelector('.chapters-grid[aria-label="Select chapter"]'),
					).not.toBeNull();
					expect(scrollSpy.ids).toEqual(["Browse", "Browse", "Browse"]);
					fireClick(getButton(browse, /^\s*4\s*$/));
					fireClick(getButton(browse, /^\s*16\s*$/));
					expect(onOpenPassage).toHaveBeenCalledWith(8, 4, 16);
					fireClick(getButton(browse, "Back to chapters"));
					const countBeforeAllBooks = scrollSpy.ids.length;
					fireClick(getButton(browse, "Back to all books"));
					expect(scrollSpy.ids).toHaveLength(countBeforeAllBooks);

					fireClick(getButton(browse, "Genres"));
					expect(browse.querySelectorAll(".home-genre-card")).toHaveLength(10);
					// Single-chapter book jumps straight to its verse grid and steps back to All Books
					fireClick(getButton(browse, /Obadiah/));
					expect(scrollSpy.ids).toHaveLength(countBeforeAllBooks + 1);
					const obadiahVerseGrid = browse.querySelector(
						'.chapters-grid[aria-label="Select verse"]',
					) as HTMLElement;
					expect(obadiahVerseGrid.querySelectorAll("button")).toHaveLength(21);
					fireClick(getButton(obadiahVerseGrid, /^\s*15\s*$/));
					expect(onOpenPassage).toHaveBeenCalledWith(31, 1, 15);
					fireClick(getButton(browse, "Back to all books"));
					expect(browse.querySelectorAll(".home-genre-card")).toHaveLength(10);
					expect(scrollSpy.ids).toHaveLength(countBeforeAllBooks + 1);
				} finally {
					scrollSpy.restore();
				}

				const homeInput = home.container.querySelector("input[type='search']") as HTMLInputElement;
				setInputValue(homeInput, "시 23");
				submitForm(homeInput.closest("form") as HTMLFormElement);
				expect(onOpenPassage).toHaveBeenCalledWith(19, 23, undefined);

				fireClick(browseToggle);
				expect(browseToggle.getAttribute("aria-expanded")).toBe("false");
				expect(browse.querySelector(".home-browse-content")).toBeNull();
			},
		);

		const onClosePicker = mock(() => {});
		const picker = render(
			<PassagePicker
				isOpen={true}
				currentBookNumber={1}
				currentChapter={1}
				currentVerse={3}
				onClose={onClosePicker}
				onNavigate={onOpenPassage}
			/>,
		);
		expect(picker.container.querySelector(".books-grid-vertical")).not.toBeNull();
		// 3-step modal browse: Book -> Chapter -> Verse (with step-back)
		fireClick(getButton(picker.container, /Genesis/));
		expect(
			picker.container.querySelector('.chapters-grid[aria-label="Select chapter"]'),
		).not.toBeNull();
		fireClick(getButton(picker.container, /^\s*1\s*$/));
		const genVerseGrid = picker.container.querySelector(
			'.chapters-grid[aria-label="Select verse"]',
		) as HTMLElement;
		expect(genVerseGrid).not.toBeNull();
		expect(genVerseGrid.querySelectorAll("button")).toHaveLength(31);
		expect(getButton(genVerseGrid, /^\s*3\s*$/).className).toContain("current");
		fireClick(getButton(picker.container, "Back to chapters"));
		expect(
			picker.container.querySelector('.chapters-grid[aria-label="Select chapter"]'),
		).not.toBeNull();
		fireClick(getButton(picker.container, /^\s*1\s*$/));
		fireClick(getButton(picker.container, /^\s*5\s*$/));
		expect(onOpenPassage).toHaveBeenCalledWith(1, 1, 5);
		expect(onClosePicker).toHaveBeenCalledTimes(1);

		const pickerInput = picker.container.querySelector("input[type='search']") as HTMLInputElement;
		setInputValue(pickerInput, "요 3:16");
		submitForm(pickerInput.closest("form") as HTMLFormElement);
		expect(onOpenPassage).toHaveBeenCalledWith(43, 3, 16);

		localStorage.setItem(
			"logos.reader.favorites.v1",
			JSON.stringify([{ id: "43:3:16", bookNumber: 43, chapter: 3, verse: 16, createdAt: 1 }]),
		);
		localStorage.setItem(
			"logos.reader.highlights.v1",
			JSON.stringify([
				{
					id: "1:1:1:en:0-5",
					bookNumber: 1,
					chapter: 1,
					verse: 1,
					lang: "en",
					start: 0,
					end: 5,
					text: "In th",
					createdAt: 1,
				},
			]),
		);
		localStorage.setItem(
			SAVED_WORDS_STORAGE_KEY,
			JSON.stringify([
				{
					id: "태초",
					lemma: "태초",
					gloss: "beginning",
					hanja: "太初",
					pos: "noun",
					bookNumber: 1,
					chapter: 1,
					verse: 1,
					createdAt: 2,
				},
				{
					id: "은혜",
					lemma: "은혜",
					gloss: "grace",
					createdAt: 1,
				},
			]),
		);
		const list = renderWithProviders(<FavoritesList onSelectFavorite={onSelectSavedItem} />);
		expect(getByText(list.container, "Saved Words (2)")).toBeDefined();
		expect(getByText(list.container, "[tae-cho]")).toBeDefined();
		fireClick(getButton(list.container, /태초.*Genesis 1:1/));
		expect(onSelectSavedItem).toHaveBeenCalledWith(1, 1, 1);
		fireClick(getButton(list.container, "Remove 은혜 from saved words"));
		expect(readStoredSavedWords().map((w) => w.id)).toEqual(["태초"]);
		fireClick(getButton(list.container, "Clear all favorites"));
		expect(readStoredFavorites()).toEqual([]);
		expect(readStoredHighlights()).toEqual([]);
		expect(readStoredSavedWords()).toEqual([]);
	});

	it("renders App reader end-to-end: settings, rails, bookmarks, highlights, ESV retry, audio follow, LegalFooter, and deep-link scroll", async () => {
		localStorage.setItem(
			"logos.reader.preferences.v1",
			JSON.stringify({ enFontStyle: "invalid", fontWeight: "invalid" }),
		);
		window.location.hash = "#/GEN/1/2";
		const restoreMatchMedia = mockMatchMedia(true);
		const mockAudio = installMockAudio({ initialTime: 1.5, emitTimeUpdateOnPlay: true });
		const mockClipboard = installMockClipboard();
		let esvCalls = 0;

		const scrollMock = mockScrollIntoView((el) => el.id || undefined);
		const scrolledIds = scrollMock.ids;

		try {
			await withMockFetch(
				createReaderFetchHandler({
					lexicon: {
						장로: { gloss: "elder", hanja: "長老", pos: "noun" },
					},
					krv: () =>
						makeBookResponse("krv", 1, "GEN", {
							"1": [
								{ verse: 1, text: "보아스가 성문에 올라가서 거기 앉았더니" },
								{ verse: 2, text: "장로 십 인을 청하여 가로되" },
							],
							"2": [{ verse: 1, text: "천지와 만물이 다 이루니라" }],
						}),
					esv: (url) => {
						esvCalls++;
						if (esvCalls === 1) {
							return Response.json({ error: "ESV API rate limit reached." }, { status: 429 });
						}
						return url.endsWith("/GEN/2")
							? makeChapterResponse("esv", 1, "GEN", 2, [
									{ verse: 1, text: "Thus the heavens and the earth were finished." },
								])
							: makeChapterResponse("esv", 1, "GEN", 1, [
									{ verse: 1, text: "In the beginning, God created." },
									{ verse: 2, text: "The earth was without form." },
								]);
					},
					audio: () =>
						Response.json({
							tracks: [makeSupertonicTrack("https://cdn.example.com/krv/GEN/1.mp3")],
						}),
					timings: () => Response.json({ chapters: { "1": { "1": 1.2, "2": 5.0 } } }),
				}),
				async () => {
					const { container } = render(<App />);

					// Deep-link #/GEN/1/2 waits for async chapter load then scrolls to #verse-2
					await waitUntil(() => {
						expect(getByText(container, "보아스가")).toBeDefined();
						expect(scrolledIds).toContain("verse-2");
						expect(getByText(container, "English (ESV) unavailable")).toBeDefined();
					});

					// Verify LegalFooter 3-line compliance once
					const footer = container.querySelector("footer.copyright-footer") as HTMLElement;
					const lines = Array.from(footer.querySelectorAll(".copyright-footer-line")).map((el) =>
						(el.textContent ?? "").trim(),
					);
					expect(lines).toHaveLength(3);
					expect(lines[0]).toContain("대한성서공회");
					expect(lines[1]).toContain("AI 낭독");
					expect(lines[2]).toContain("ESV® Bible");
					expect(footer.querySelector(`a[href="${SUPERTONIC_LICENSE_URL}"]`)?.textContent).toBe(
						SUPERTONIC_LICENSE_NAME,
					);
					expect(footer.querySelector('a[href="https://www.esv.org"]')).not.toBeNull();

					// Retry ESV 429 error
					fireClick(getButton(container, "Retry"));
					await waitUntil(() => {
						expect(getByText(container, "In the beginning, God created.")).toBeDefined();
						expect(container.querySelector(".en-load-banner")).toBeNull();
					});

					// Default theme is light (paper); appearance settings and topbar toggle stay in sync
					expect(document.documentElement.getAttribute("data-theme")).toBe("paper");
					fireClick(getButton(container, "Switch to dark mode"));
					expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

					const appShell = container.querySelector(".app-shell") as HTMLElement;
					expect(appShell.getAttribute("data-en-font")).toBe("serif");
					expect(appShell.getAttribute("data-font-weight")).toBe("regular");
					fireClick(getButton(container, "Reader appearance settings"));
					fireClick(getButton(container.querySelector(".settings-popover")!, "Sepia"));
					expect(document.documentElement.getAttribute("data-theme")).toBe("sepia");
					fireClick(getButton(container.querySelector(".settings-popover")!, /^\s*Sans\s*$/));
					expect(appShell.getAttribute("data-en-font")).toBe("sans");
					fireClick(getButton(container.querySelector(".settings-popover")!, /^\s*Bold\s*$/));
					expect(appShell.getAttribute("data-font-weight")).toBe("bold");
					act(() => {
						window.dispatchEvent(new window.Event("pagehide"));
					});
					const storedPrefs = localStorage.getItem("logos.reader.preferences.v1");
					expect(storedPrefs).toContain('"enFontStyle":"sans"');
					expect(storedPrefs).toContain('"fontWeight":"bold"');
					fireClick(getButton(container, "Reader appearance settings"));

					// Toggling from Sepia -> Dark -> Light preserves Sepia as preferred light theme
					fireClick(getButton(container, "Switch to dark mode"));
					expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
					fireClick(getButton(container, "Switch to light mode"));
					expect(document.documentElement.getAttribute("data-theme")).toBe("sepia");
					fireClick(getButton(container, "Switch to dark mode"));
					expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

					// Rail drag z-order & snap-back
					const audioPanel = container.querySelector(".audio-rail") as HTMLElement;
					const dictPanel = container.querySelector("#footnotes") as HTMLElement;
					fireDrag(audioPanel.querySelector(".rail-panel-header")!, [20, 20], [200, 140]);
					fireDrag(dictPanel.querySelector(".dict-panel-header")!, [20, 20], [320, 180]);
					expect(dictPanel.style.zIndex).toBe("46");
					expect(audioPanel.style.zIndex).toBe("45");
					fireClick(getButton(container, "Reset audio to original position and size"));
					fireClick(getButton(container, "Reset dictionary to original position and size"));

					// Bookmarks & text highlight via ⌘H
					fireClick(getButton(container, "Bookmark Genesis 1"));
					fireClick(getButton(container, "Bookmark verse 1"));
					expect(readStoredFavorites()).toHaveLength(2);

					// Save Korean word from inline tooltip, review in Favorites, and toggle wordTooltip preference in Dictionary
					const elderWordBtn = getButton(container, "장로");
					fireHover(elderWordBtn, true);
					const elderTooltip = document.body.querySelector(
						'[role="dialog"][aria-label*="dictionary entry"]',
					) as HTMLElement;
					fireClick(getButton(elderTooltip, "Save 장로 to saved words"));
					expect(getButton(elderTooltip, "Remove 장로 from saved words")).toBeDefined();
					expect(readStoredSavedWords().map((w) => w.lemma)).toEqual(["장로"]);

					const tooltipSwitch = getButton(dictPanel, "Toggle word translation tooltips");
					expect(tooltipSwitch.getAttribute("aria-checked")).toBe("true");
					fireClick(tooltipSwitch);
					expect(tooltipSwitch.getAttribute("aria-checked")).toBe("false");
					expect(
						document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
					).toBeNull();
					act(() => {
						window.dispatchEvent(new window.Event("pagehide"));
					});
					expect(localStorage.getItem("logos.reader.preferences.v1")).toContain(
						'"wordTooltip":false',
					);
					fireHover(elderWordBtn, true);
					expect(
						document.body.querySelector('[role="dialog"][aria-label*="dictionary entry"]'),
					).toBeNull();
					fireClick(elderWordBtn);
					expect(dictPanel.querySelector('[data-footnote-id="vocab-장로"]')).not.toBeNull();
					fireClick(tooltipSwitch);
					expect(tooltipSwitch.getAttribute("aria-checked")).toBe("true");

					const topNav = container.querySelector(".top-nav")!;
					const topNavLabels = Array.from(
						topNav.querySelectorAll(":scope > button, :scope > .popover-anchor > button"),
					).map((btn) => btn.textContent?.replace(/\d+$/, "").trim());
					expect(topNavLabels.slice(0, 4)).toEqual(["Home", "Read", "Favorites", "Memorize"]);
					const topFavBtn = getButton(topNav, /Favorites/);
					fireClick(topFavBtn);
					const favPopover = container.querySelector(".top-favorites-popover") as HTMLElement;
					expect(getByText(favPopover, "Saved Words (1)")).toBeDefined();
					expect(getByText(favPopover, "elder")).toBeDefined();
					fireClick(topFavBtn);

					// Quick copy: chapter link, verse gutter copy, and selection toolbar Copy/Link
					fireClick(getButton(container, "Copy link to Genesis 1"));
					await waitUntil(() =>
						expect(getButton(container, "Copied link to Genesis 1")).toBeDefined(),
					);
					expect(mockClipboard.copied.at(-1)).toMatch(/#\/GEN\/1$/);

					fireClick(getButton(container, "Copy verse 1"));
					await waitUntil(() => expect(getButton(container, "Copied verse 1")).toBeDefined());
					expect(mockClipboard.copied.at(-1)).toBe(
						"In the beginning, God created.\n보아스가 성문에 올라가서 거기 앉았더니\n— Genesis 1:1 · 창세기 1장 1절 (ESV / 개역한글)",
					);

					const enLine = container.querySelector('.verse-en[data-verse="1"]') as HTMLElement;
					selectTextRange(enLine.firstChild as Text, 7, 16);
					act(() => {
						document.dispatchEvent(new window.MouseEvent("mouseup", { bubbles: true }));
					});
					const toolbar = container.querySelector(".selection-highlight-bar") as HTMLElement;
					expect(toolbar).not.toBeNull();
					fireClick(getButton(toolbar, "Copy verse 1"));
					await waitUntil(() => expect(getByText(toolbar, "Copied")).toBeDefined());
					expect(mockClipboard.copied.at(-1)).toBe(
						"In the beginning, God created.\n보아스가 성문에 올라가서 거기 앉았더니\n— Genesis 1:1 · 창세기 1장 1절 (ESV / 개역한글)",
					);
					fireClick(getButton(toolbar, "Copy link to verse 1"));
					await waitUntil(() =>
						expect(getButton(toolbar, "Copy link to verse 1").textContent).toBe("Copied"),
					);
					expect(mockClipboard.copied.at(-1)).toMatch(/#\/GEN\/1\/1$/);

					act(() => {
						window.dispatchEvent(
							new window.KeyboardEvent("keydown", { key: "h", metaKey: true, bubbles: true }),
						);
					});
					expect(enLine.querySelector("mark.verse-highlight")?.textContent).toBe("beginning");
					expect(readStoredHighlights()).toHaveLength(1);

					// Shift+ArrowRight extends selection and must not navigate chapters
					act(() => {
						window.dispatchEvent(
							new window.KeyboardEvent("keydown", {
								key: "ArrowRight",
								shiftKey: true,
								bubbles: true,
							}),
						);
					});
					expect(window.location.hash).toBe("#/GEN/1/2");

					// Audio follow ignores sidebar/popover wheel, pauses on reader wheel
					fireClick(getButton(audioPanel, "Play audio"));
					await waitUntil(() =>
						expect(container.querySelector("#verse-1")?.className).toContain("audio-active"),
					);
					act(() => {
						container
							.querySelector(".dict-sidebar-wrap")
							?.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 120, bubbles: true }));
					});
					expect(container.querySelector(".rail-follow-btn")).toBeNull();
					act(() => {
						container
							.querySelector("#verse-1")
							?.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 120, bubbles: true }));
					});
					fireClick(getButton(container, "Follow Audio (v.1)"));
					expect(container.querySelector(".rail-follow-btn")).toBeNull();
				},
			);
		} finally {
			scrollMock.restore();
			mockClipboard.restore();
			mockAudio.restore();
			restoreMatchMedia();
		}
	});

	it("defers ESV audio API fetch until EN is selected, preserves autoplay on swap, and keeps KO fallback", async () => {
		window.location.hash = "#/GEN/1";
		const restoreMatchMedia = mockMatchMedia(true);
		const mockAudio = installMockAudio({ initialTime: 1.0, emitTimeUpdateOnPlay: true });
		const audioUrls: string[] = [];
		let resolveDeferredEn: ((res: Response) => void) | null = null;

		try {
			await withMockFetch(
				createReaderFetchHandler({
					lexicon: {
						장로: { gloss: "elder", hanja: "長老", pos: "noun" },
					},
					krv: () =>
						makeBookResponse("krv", 1, "GEN", {
							"1": [{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" }],
							"2": [{ verse: 1, text: "천지와 만물이 다 이루니라" }],
						}),
					esv: (url) =>
						makeChapterResponse("esv", 1, "GEN", url.endsWith("/2") ? 2 : 1, [
							{ verse: 1, text: "In the beginning." },
						]),
					audio: (url) => {
						audioUrls.push(url);
						const parsed = new URL(url, "https://app.local");
						const lang = parsed.searchParams.get("lang");
						if (parsed.pathname === "/api/audio/GEN/1" && lang === "en") {
							return new Promise<Response>((resolve) => {
								resolveDeferredEn = resolve;
							});
						}
						if (parsed.pathname === "/api/audio/GEN/2" && lang === "en") {
							return Response.json({ tracks: [] });
						}
						return Response.json({
							tracks: [makeSupertonicTrack(`/api/audio/krv/${parsed.pathname.slice(11)}`)],
						});
					},
				}),
				async () => {
					const { container } = render(<App />);

					await waitUntil(() => {
						expect(getByText(container, "태초에")).toBeDefined();
						expect(audioUrls).toEqual(["/api/audio/GEN/1?lang=ko"]);
					});

					// Play KO audio, then click EN -> shows loading without unavailable flash, then auto-plays ESV track
					const audioPanel = container.querySelector(".audio-rail") as HTMLElement;
					fireClick(getButton(audioPanel, "Play audio"));
					await waitUntil(() => expect(getButton(audioPanel, "Pause audio")).toBeDefined());

					fireClick(getButton(audioPanel, "EN"));
					await waitUntil(() => {
						expect(audioUrls).toEqual(["/api/audio/GEN/1?lang=ko", "/api/audio/GEN/1?lang=en"]);
						expect(getByText(audioPanel, "Checking available audio tracks...")).toBeDefined();
					});
					expect(audioPanel.textContent).not.toContain("No ESV audio for this chapter.");
					expect(container.querySelector(".quick-strip-unavailable")).toBeNull();

					resolveDeferredEn!(
						Response.json({
							tracks: [
								{
									id: "esv-api:GEN:1",
									label: "David Cochran Heath (ESV)",
									language: "en",
									url: "https://audio.esv.org/hw/gen1.mp3",
								},
							],
						}),
					);
					await waitUntil(() => {
						expect(getByText(audioPanel, "David Cochran Heath (ESV)")).toBeDefined();
						expect(mockAudio.latest()?.src).toBe("https://audio.esv.org/hw/gen1.mp3");
						expect(getButton(audioPanel, "Pause audio")).toBeDefined();
					});

					// Toggling 한 -> EN on the same chapter does not re-fetch lang=en
					fireClick(getButton(audioPanel, "한"));
					fireClick(getButton(audioPanel, "EN"));
					expect(audioUrls.filter((u) => u === "/api/audio/GEN/1?lang=en")).toHaveLength(1);

					// Switching back to 한 before navigating keeps GEN 2 KO-only; clicking EN on GEN 2 keeps KO fallback if ESV returns []
					fireClick(getButton(audioPanel, "한"));
					fireClick(getButton(container, "Next Chapter"));
					await waitUntil(() => {
						expect(audioUrls).toContain("/api/audio/GEN/2?lang=ko");
						expect(getByText(container, "천지와 만물이 다 이루니라")).toBeDefined();
						expect(getByText(audioPanel, SUPERTONIC_TRACK_ATTRIBUTION)).toBeDefined();
					});
					expect(
						audioUrls.some((u) => u.startsWith("/api/audio/GEN/2") && !u.includes("lang=ko")),
					).toBe(false);

					fireClick(getButton(audioPanel, "EN"));
					await waitUntil(() => {
						expect(audioUrls).toContain("/api/audio/GEN/2?lang=en");
						expect(getByText(audioPanel, "No ESV audio for this chapter.")).toBeDefined();
						expect(getButton(audioPanel, "Use 개역한글 Audio")).toBeDefined();
					});
				},
			);
		} finally {
			mockAudio.restore();
			restoreMatchMedia();
		}
	});

	it("renders audio controls/speed menu and verifies useHumanAudio auto-advance, active-lang stability, deferred seek, and URL safety", () => {
		const onChangeSpeed = mock((_r: number) => {});
		const onSkipBy = mock((_d: number) => {});
		const track = makeSupertonicTrack("/api/audio/krv/JHN/3", { 1: 2.3, 12: 34.5, 16: 48.2 });

		const bar = render(
			<FloatingBottomBar
				{...baseAudioProps}
				tracks={[track]}
				activeTrack={track}
				isPlaying={true}
				timeStore={makeMockTimeStore(15, 120)}
				dictionaryOpen={false}
				onToggleDictionary={noop}
				onSkipBy={onSkipBy}
			/>,
		);
		expect(bar.container.querySelector(".quick-strip-ai-badge")?.textContent).toBe(
			SUPERTONIC_MOBILE_BADGE,
		);
		const barPlayLabel = bar.container.querySelector(".pill-audio-btn .audio-btn-label");
		expect(barPlayLabel?.getAttribute("data-sizer")).toBe("Listen");
		expect(barPlayLabel?.textContent).toBe("Pause");
		fireClick(getButton(bar.container, "Rewind 10 seconds"));
		fireClick(getButton(bar.container, "Forward 10 seconds"));
		expect(onSkipBy).toHaveBeenNthCalledWith(1, -10);
		expect(onSkipBy).toHaveBeenNthCalledWith(2, 10);

		const railProps = {
			...baseAudioProps,
			tracks: [track],
			activeTrack: track,
			timeStore: makeMockTimeStore(35, 120),
			visibleVerse: 16,
			activeVerse: 12,
			autoSync: true,
			isFollowingAudio: false,
			onChangeSpeed,
			onToggleAutoSync: noop,
			onSyncToVisibleVerse: noop,
			onFollowActiveVerse: noop,
		};
		const rail = render(<AudioControlRail {...railProps} isPlaying={false} />);
		const railPlayLabel = rail.container.querySelector(".rail-play-btn .audio-btn-label");
		expect(railPlayLabel?.getAttribute("data-sizer")).toBe("Pause");
		expect(railPlayLabel?.textContent).toBe("Play");
		rail.rerender(<AudioControlRail {...railProps} isPlaying={true} />);
		expect(railPlayLabel?.getAttribute("data-sizer")).toBe("Pause");
		expect(railPlayLabel?.textContent).toBe("Pause");
		expect(rail.container.querySelector(".rail-track-name")?.textContent).toBe(
			SUPERTONIC_TRACK_ATTRIBUTION,
		);
		fireClick(getButton(rail.container, "Playback speed"));
		const speedMenu = document.body.querySelector('.speed-menu[role="dialog"]') as ParentNode;
		const speedInput = speedMenu.querySelector(
			'input[aria-label="Custom playback speed (0.1 to 2.0)"]',
		) as HTMLInputElement;
		setInputValue(speedInput, "0.05");
		submitForm(speedMenu.querySelector("form.speed-menu-custom")!);
		expect(speedInput.getAttribute("aria-invalid")).toBe("true");
		setInputValue(speedInput, "0.85");
		submitForm(speedMenu.querySelector("form.speed-menu-custom")!);
		expect(onChangeSpeed).toHaveBeenCalledWith(0.85);

		// Hook regressions: active-language re-click doesn't reset time, auto-advance survives isLoadingTracks
		const mockAudio = installMockAudio();
		try {
			const nextTrack = makeSupertonicTrack("/api/audio/krv/JHN/4", { 1: 1.0 });
			const hook = renderHook(
				(props: { tracks: AudioTrackOption[]; isLoadingTracks: boolean }) =>
					useHumanAudio({
						tracks: props.tracks,
						isLoadingTracks: props.isLoadingTracks,
						visibleVerse: 16,
						autoSync: true,
						onChapterEnded: () => true,
					}),
				{ tracks: [track] as AudioTrackOption[], isLoadingTracks: false },
			);

			act(() => {
				hook.result.current.togglePlay();
			});
			expect(mockAudio.getCurrentTime()).toBe(48.2);

			// Clicking already-active language ("ko") must NOT reset currentTime or stall
			act(() => {
				hook.result.current.selectLanguage("ko");
			});
			expect(mockAudio.getCurrentTime()).toBe(48.2);
			expect(hook.result.current.isPlaying).toBe(true);

			// Chapter ended -> tracks momentarily empty while loading -> new chapter arrives -> auto-plays!
			const playsBeforeAdvance = mockAudio.latest().playCalls;
			act(() => {
				mockAudio.emit("ended");
			});
			hook.rerender({ tracks: [], isLoadingTracks: true });
			hook.rerender({ tracks: [nextTrack], isLoadingTracks: false });
			expect(mockAudio.latest().playCalls).toBeGreaterThan(playsBeforeAdvance);
			expect(mockAudio.latest().src).toBe("/api/audio/krv/JHN/4");

			// Switching timed KO -> untimed EN with autoSync must NOT freeze timeupdate at 0:00
			const enTrack = {
				id: "esv-api:JHN:4",
				label: "ESV",
				language: "en" as const,
				url: "https://audio.esv.org/hw/jhn4.mp3",
			};
			hook.rerender({ tracks: [nextTrack, enTrack], isLoadingTracks: false });
			act(() => {
				hook.result.current.selectLanguage("en");
			});
			act(() => {
				mockAudio.latest().currentTime = 12.5;
				mockAudio.emit("timeupdate");
			});
			expect(hook.result.current.currentTime).toBe(12.5);

			// jumpToVerse reloads an errored media element before retrying playback, and surfaces renderer errors accurately
			act(() => {
				hook.result.current.selectLanguage("ko");
			});
			act(() => {
				hook.result.current.pause();
				mockAudio.latest().error = {
					code: 3,
					message: "PipelineStatus::AUDIO_RENDERER_ERROR: audio render error",
				};
				mockAudio.emit("error");
			});
			expect(hook.result.current.errorMessage).toBe(
				"Audio output failed. Check system sound and tap Play to retry.",
			);
			act(() => {
				mockAudio.latest().error = { code: 2 };
				mockAudio.emit("error");
			});
			expect(hook.result.current.errorMessage).toBe(
				"Audio stream could not be loaded for this chapter.",
			);
			const loadsBeforeJump = mockAudio.latest().loadCalls;
			act(() => {
				expect(hook.result.current.jumpToVerse(1)).toBe(true);
			});
			expect(mockAudio.latest().loadCalls).toBe(loadsBeforeJump + 1);
			expect(mockAudio.latest().error).toBeNull();

			// Rejects unsafe track URL
			const unsafe = renderHook(() =>
				useHumanAudio({
					tracks: [{ id: "bad", label: "Bad", language: "ko", url: "javascript:alert(1)" }],
				}),
			);
			expect(unsafe.result.current.errorMessage).toBe("Audio stream URL was rejected.");

			// Deferred seek when readyState === 0
			mockAudio.restore();
			const deferred = installMockAudio({ readyState: 0 });
			try {
				const dHook = renderHook(() =>
					useHumanAudio({ tracks: [track], visibleVerse: 16, autoSync: true }),
				);
				act(() => {
					dHook.result.current.togglePlay();
				});
				expect(deferred.getCurrentTime()).toBe(0);
				act(() => {
					deferred.emit("loadedmetadata");
				});
				expect(deferred.getCurrentTime()).toBe(48.2);
			} finally {
				deferred.restore();
			}
		} finally {
			mockAudio.restore();
		}
	});

	it("loads ESV chapter and commentary cleanly under React StrictMode double-effect mounts", async () => {
		window.location.hash = "#/GEN/1";
		const restoreMatchMedia = mockMatchMedia(true);
		const rawHandler = createReaderFetchHandler({
			krv: () =>
				makeBookResponse("krv", 1, "GEN", {
					"1": [{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" }],
				}),
			esv: () =>
				makeChapterResponse("esv", 1, "GEN", 1, [
					{ verse: 1, text: "In the beginning, God created the heavens and the earth." },
				]),
			commentary: () =>
				Response.json({
					entries: [
						{
							id: "tyndale:GEN:1:1",
							verseStart: 1,
							paragraphs: ["StrictMode commentary loaded."],
						},
					],
				}),
		});

		try {
			await withMockFetch(
				(url, init) => abortAwareFetch(init, queueMicrotask, () => rawHandler(url)),
				async () => {
					const { container } = render(
						<StrictMode>
							<App />
						</StrictMode>,
					);

					await waitUntil(() => {
						expect(
							getByText(container, "In the beginning, God created the heavens and the earth."),
						).toBeDefined();
						expect(getByText(container, "태초에")).toBeDefined();
						expect(container.querySelector(".en-load-banner")).toBeNull();
					});

					fireClick(getButton(container, "Commentary"));
					await waitUntil(() => {
						expect(getByText(container, "StrictMode commentary loaded.")).toBeDefined();
					});
				},
			);
		} finally {
			restoreMatchMedia();
		}
	});

	it("resizes Audio and Dictionary rails in width and height, updates grid CSS variables, persists, clamps, and resets", async () => {
		window.location.hash = "#/GEN/1";
		const restoreViewport = mockViewportSize(1440, 900);
		const restoreMatchMedia = mockMatchMedia(true);

		try {
			await withMockFetch(
				createReaderFetchHandler({
					lexicon: {
						장로: { gloss: "elder", hanja: "長老", pos: "noun" },
					},
					krv: () =>
						makeBookResponse("krv", 1, "GEN", {
							"1": [{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" }],
							"2": [{ verse: 1, text: "천지와 만물이 다 이루니라" }],
						}),
					esv: () =>
						makeChapterResponse("esv", 1, "GEN", 1, [
							{ verse: 1, text: "In the beginning, God created the heavens and the earth." },
						]),
				}),
				async () => {
					const firstMount = render(<App />);

					await waitUntil(() => {
						expect(getByText(firstMount.container, "태초에")).toBeDefined();
					});

					const workspace = firstMount.container.querySelector(".reader-workspace") as HTMLElement;
					const audioPanel = firstMount.container.querySelector(".audio-rail") as HTMLElement;
					const dictPanel = firstMount.container.querySelector("#footnotes") as HTMLElement;

					// Audio exposes bottom-right corner only; Dictionary exposes bottom-left corner only
					expect(audioPanel.querySelector('[data-resize-handle="bottom-left"]')).toBeNull();
					expect(dictPanel.querySelector('[data-resize-handle="bottom-right"]')).toBeNull();
					const audioHandle = audioPanel.querySelector(
						'[data-resize-handle="bottom-right"]',
					) as HTMLElement;
					const dictHandle = dictPanel.querySelector(
						'[data-resize-handle="bottom-left"]',
					) as HTMLElement;
					expect(audioHandle.getAttribute("aria-label")).toBe("Resize audio panel");
					expect(dictHandle.getAttribute("aria-label")).toBe("Resize dictionary panel");

					// Drag Audio bottom-right corner (+90, +110) & Dictionary bottom-left corner (-150, +160)
					fireDrag(audioHandle, [240, 320], [330, 430]);
					expect(audioPanel.style.width).toBe("320px");
					expect(audioPanel.style.height).toBe("430px");
					expect(audioPanel.className).toContain("has-custom-height");
					expect(workspace.style.getPropertyValue("--audio-rail-width")).toBe("320px");
					fireClick(getButton(audioPanel, "Settings"));
					expect(audioPanel.querySelector(".rail-settings-open")).not.toBeNull();
					fireClick(getButton(audioPanel, "Settings"));
					expect(audioPanel.querySelector(".rail-settings-open")).toBeNull();

					fireDrag(dictHandle, [1180, 320], [1030, 480]);
					expect(dictPanel.style.width).toBe("380px");
					expect(dictPanel.style.height).toBe("480px");
					expect(dictPanel.className).toContain("has-custom-height");
					expect(workspace.style.getPropertyValue("--dict-rail-width")).toBe("380px");

					// Keyboard ArrowRight / ArrowDown on separator resizes without triggering chapter navigation
					act(() => {
						audioHandle.dispatchEvent(
							new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
						);
						audioHandle.dispatchEvent(
							new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
						);
					});
					expect(audioPanel.style.width).toBe("336px");
					expect(audioPanel.style.height).toBe("446px");
					expect(window.location.hash).toBe("#/GEN/1");

					// Dragging Audio into floating removes --audio-rail-width grid override while keeping panel size and a single reset button
					fireDrag(audioPanel.querySelector(".rail-panel-header")!, [20, 20], [120, 140]);
					expect(audioPanel.className).toContain("floating");
					expect(audioPanel.style.width).toBe("336px");
					expect(audioPanel.style.height).toBe("446px");
					expect(workspace.style.getPropertyValue("--audio-rail-width")).toBe("");
					expect(audioPanel.querySelectorAll(".panel-reset-btn")).toHaveLength(1);
					expect(getButton(audioPanel, "Reset audio to original position and size")).toBeDefined();

					// Floating Audio resizes width & height from its bottom-right corner while keeping left anchored
					fireDrag(audioHandle, [436, 586], [466, 626]);
					expect(audioPanel.style.width).toBe("366px");
					expect(audioPanel.style.height).toBe("486px");
					expect(audioPanel.style.left).toBe("100px");

					// Single reset button resets both floating position and width/height, then re-resize docked for viewport clamp checks
					fireClick(getButton(firstMount.container, "Reset audio to original position and size"));
					expect(audioPanel.className).not.toContain("floating");
					expect(audioPanel.style.width).toBe("");
					expect(audioPanel.style.height).toBe("");
					expect(workspace.style.getPropertyValue("--audio-rail-width")).toBe("");

					fireDrag(audioHandle, [240, 320], [376, 486]);
					expect(audioPanel.style.width).toBe("366px");
					expect(audioPanel.style.height).toBe("486px");
					expect(workspace.style.getPropertyValue("--audio-rail-width")).toBe("366px");

					act(() => {
						window.dispatchEvent(new window.Event("pagehide"));
					});
					const savedPrefs = localStorage.getItem("logos.reader.preferences.v1") ?? "";
					expect(savedPrefs).toContain('"audioRailWidth":366');
					expect(savedPrefs).toContain('"audioRailHeight":486');
					expect(savedPrefs).toContain('"dictRailWidth":380');
					expect(savedPrefs).toContain('"dictRailHeight":480');

					// Re-mounting App restores saved widths and heights from localStorage
					firstMount.unmount();
					const secondMount = render(<App />);
					await waitUntil(() => {
						expect(getByText(secondMount.container, "태초에")).toBeDefined();
					});
					const restoredAudio = secondMount.container.querySelector(".audio-rail") as HTMLElement;
					const restoredDict = secondMount.container.querySelector("#footnotes") as HTMLElement;
					expect(restoredAudio.style.width).toBe("366px");
					expect(restoredAudio.style.height).toBe("486px");
					expect(restoredDict.style.width).toBe("380px");
					expect(restoredDict.style.height).toBe("480px");

					// Header reset buttons restore both position and width/height to default
					fireClick(getButton(restoredAudio, "Reset audio to original position and size"));
					expect(restoredAudio.style.width).toBe("");
					expect(restoredAudio.style.height).toBe("");
					act(() => {
						window.dispatchEvent(new window.Event("pagehide"));
					});
					expect(localStorage.getItem("logos.reader.preferences.v1")).toContain(
						'"audioRailWidth":null',
					);
					expect(localStorage.getItem("logos.reader.preferences.v1")).toContain(
						'"audioRailHeight":null',
					);

					fireClick(getButton(restoredDict, "Reset dictionary to original position and size"));
					expect(restoredDict.style.width).toBe("");
					expect(restoredDict.style.height).toBe("");
					act(() => {
						window.dispatchEvent(new window.Event("pagehide"));
					});
					expect(localStorage.getItem("logos.reader.preferences.v1")).toContain(
						'"dictRailWidth":null',
					);
					expect(localStorage.getItem("logos.reader.preferences.v1")).toContain(
						'"dictRailHeight":null',
					);
				},
			);
		} finally {
			restoreViewport();
			restoreMatchMedia();
		}
	});

	it("defaults to light mode across views, toggles between light and dark mode, applies study mode on Home VOTD, and persists preference", async () => {
		localStorage.setItem("logos.reader.preferences.v1", JSON.stringify({ theme: "invalid" }));

		await withMockFetch(
			createReaderFetchHandler({
				krv: (url) => makeFallbackKrvBook(url.split("/").pop()?.replace(".json", "") ?? "GEN"),
				esv: (url) => makeSyntheticEsvResponse(url, (_usfm, _ch, v) => `Today ESV verse ${v}.`),
			}),
			async () => {
				const firstMount = render(<App />);

				// Home defaults to light mode (paper)
				expect(document.documentElement.getAttribute("data-theme")).toBe("paper");
				await waitUntil(() => {
					expect(firstMount.container.querySelector(".votd-en-quote")).not.toBeNull();
					expect(firstMount.container.querySelector(".votd-ko-quote")).not.toBeNull();
				});

				// Study mode applies to Verse of the Day on Home
				fireClick(getButton(firstMount.container, "Reader appearance settings"));
				const homePopover = firstMount.container.querySelector(".settings-popover") as HTMLElement;
				expect(homePopover.textContent).toContain("Study Mode");
				fireClick(getButton(homePopover, "Blur EN"));
				expect(firstMount.container.querySelector(".votd-en-quote")?.className).toContain(
					"study-masked",
				);
				expect(firstMount.container.querySelector(".votd-ko-quote")?.className).not.toContain(
					"study-masked",
				);
				fireClick(getButton(homePopover, "Blur KO"));
				expect(firstMount.container.querySelector(".votd-en-quote")?.className).not.toContain(
					"study-masked",
				);
				expect(firstMount.container.querySelector(".votd-ko-quote")?.className).toContain(
					"study-masked",
				);
				fireClick(getButton(homePopover, "Both"));
				expect(firstMount.container.querySelector(".votd-ko-quote")?.className).not.toContain(
					"study-masked",
				);
				fireClick(getButton(firstMount.container, "Reader appearance settings"));

				fireClick(getButton(firstMount.container, "Switch to dark mode"));
				expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
				act(() => {
					window.dispatchEvent(new window.Event("pagehide"));
				});
				expect(localStorage.getItem("logos.reader.preferences.v1")).toContain('"theme":"dark"');

				// Toggle works on Memorize too and remembers dark/light state across remount
				fireClick(getButton(firstMount.container, "Memorize"));
				await waitUntil(() => expect(window.location.hash).toBe("#/memorize"));
				expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
				fireClick(getButton(firstMount.container, "Switch to light mode"));
				expect(document.documentElement.getAttribute("data-theme")).toBe("paper");
				fireClick(getButton(firstMount.container, "Switch to dark mode"));
				expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

				firstMount.unmount();
				document.documentElement.removeAttribute("data-theme");
				const secondMount = render(<App />);
				await act(async () => {
					await Promise.resolve();
				});
				expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
				fireClick(getButton(secondMount.container, "Switch to light mode"));
				expect(document.documentElement.getAttribute("data-theme")).toBe("paper");
				act(() => {
					window.dispatchEvent(new window.Event("pagehide"));
				});
				expect(localStorage.getItem("logos.reader.preferences.v1")).toContain('"theme":"paper"');
			},
		);
	});

	it("supports single-verse Reading Ribbon placement, replacement, TopBar jump, persistence, and removal independent of Favorites and Continue Reading", async () => {
		window.location.hash = "#/GEN/1";
		const restoreMatchMedia = mockMatchMedia(true);
		const scrollMock = mockScrollIntoView((el) => el.id || undefined);
		const scrolledIds = scrollMock.ids;

		try {
			await withMockFetch(
				createReaderFetchHandler({
					krv: () =>
						makeBookResponse("krv", 1, "GEN", {
							"1": [
								{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" },
								{ verse: 2, text: "땅이 혼돈하고 공허하며" },
							],
							"2": [{ verse: 1, text: "천지와 만물이 다 이루니라" }],
						}),
					esv: (url) =>
						url.endsWith("/GEN/2")
							? makeChapterResponse("esv", 1, "GEN", 2, [
									{ verse: 1, text: "Thus the heavens and the earth were finished." },
								])
							: makeChapterResponse("esv", 1, "GEN", 1, [
									{ verse: 1, text: "In the beginning, God created the heavens and the earth." },
									{ verse: 2, text: "The earth was without form and void." },
								]),
				}),
				async () => {
					const firstMount = render(<App />);
					await waitUntil(() => {
						expect(getByText(firstMount.container, "In the beginning, God created")).toBeDefined();
					});

					// Hidden in TopBar until placed
					expect(firstMount.container.querySelector(".top-ribbon-btn")).toBeNull();
					expect(readStoredReadingRibbon()).toBeNull();

					// Bookmark verse 1 to Favorites, then place Reading Ribbon on verse 1
					fireClick(getButton(firstMount.container, "Bookmark verse 1"));
					fireClick(getButton(firstMount.container, "Place reading ribbon on verse 1"));
					expect(firstMount.container.querySelector("#verse-1")?.className).toContain(
						"ribbon-active",
					);
					expect(
						getButton(firstMount.container, "Jump to Reading Ribbon: Genesis 1:1").textContent,
					).toContain("Gen 1:1");
					expect(readStoredReadingRibbon()).toMatchObject({ bookNumber: 1, chapter: 1, verse: 1 });

					// Moving ribbon to verse 2 removes it from verse 1 while leaving Favorites untouched
					fireClick(getButton(firstMount.container, "Place reading ribbon on verse 2"));
					expect(firstMount.container.querySelector("#verse-1")?.className).not.toContain(
						"ribbon-active",
					);
					expect(firstMount.container.querySelector("#verse-2")?.className).toContain(
						"ribbon-active",
					);
					expect(
						getButton(firstMount.container, "Jump to Reading Ribbon: Genesis 1:2").textContent,
					).toContain("Gen 1:2");
					expect(readStoredFavorites()).toHaveLength(1);
					expect(readStoredReadingRibbon()).toMatchObject({ bookNumber: 1, chapter: 1, verse: 2 });

					// Browsing to Genesis 2 and Home keeps Continue Where You Left Off independent of Ribbon
					fireClick(
						getButton(firstMount.container.querySelector(".chapter-nav-header")!, "Next Chapter"),
					);
					await waitUntil(() => {
						expect(
							getByText(firstMount.container, "Thus the heavens and the earth were finished."),
						).toBeDefined();
					});
					fireClick(getButton(firstMount.container.querySelector(".top-nav")!, "Home"));
					await waitUntil(() => {
						const continueCard = firstMount.container.querySelector(".home-continue-card");
						expect(continueCard?.textContent).toContain("Genesis 2:1");
					});

					// TopBar Reading Ribbon jumps directly back to Genesis 1:2 and scrolls to #verse-2
					scrolledIds.length = 0;
					fireClick(getButton(firstMount.container, "Jump to Reading Ribbon: Genesis 1:2"));
					await waitUntil(() => {
						expect(window.location.hash).toBe("#/GEN/1/2");
						expect(firstMount.container.querySelector("#verse-2")?.className).toContain(
							"ribbon-active",
						);
						expect(scrolledIds).toContain("verse-2");
					});

					// Removing the ribbon clears UI state and deletes the localStorage entry (null -> set -> null)
					fireClick(getButton(firstMount.container, "Remove reading ribbon from verse 2"));
					expect(firstMount.container.querySelector("#verse-2")?.className).not.toContain(
						"ribbon-active",
					);
					expect(firstMount.container.querySelector(".top-ribbon-btn")).toBeNull();
					expect(localStorage.getItem(READING_RIBBON_STORAGE_KEY)).toBeNull();
					expect(readStoredReadingRibbon()).toBeNull();

					// Place ribbon again, remount App, and confirm persistence across reload
					fireClick(getButton(firstMount.container, "Place reading ribbon on verse 1"));
					expect(readStoredReadingRibbon()).toMatchObject({ bookNumber: 1, chapter: 1, verse: 1 });

					firstMount.unmount();
					window.location.hash = "#/GEN/1";
					const secondMount = render(<App />);
					await waitUntil(() => {
						expect(secondMount.container.querySelector("#verse-1")?.className).toContain(
							"ribbon-active",
						);
					});
					expect(
						getButton(secondMount.container, "Jump to Reading Ribbon: Genesis 1:1").textContent,
					).toContain("Gen 1:1");

					// Removing on remounted App also persists cleared state across another remount
					fireClick(getButton(secondMount.container, "Remove reading ribbon from verse 1"));
					expect(localStorage.getItem(READING_RIBBON_STORAGE_KEY)).toBeNull();

					secondMount.unmount();
					const thirdMount = render(<App />);
					await waitUntil(() => {
						expect(getByText(thirdMount.container, "In the beginning, God created")).toBeDefined();
					});
					expect(thirdMount.container.querySelector(".top-ribbon-btn")).toBeNull();
					expect(thirdMount.container.querySelector("#verse-1")?.className).not.toContain(
						"ribbon-active",
					);
				},
			);
		} finally {
			scrollMock.restore();
			restoreMatchMedia();
		}
	});

	it("handles window resize dismiss, speech supersede/canceled events, and useVerseAudio error recovery", async () => {
		const onDismiss = mock(() => {});
		renderHook(() => {
			useDismissListeners(true, { onDismiss, onResize: true });
		});
		act(() => {
			window.dispatchEvent(new window.Event("resize"));
		});
		expect(onDismiss).toHaveBeenCalledTimes(1);

		const speech = setupMockKoreanSpeech({ autoComplete: false });
		try {
			const firstEnd = mock(() => {});
			const secondEnd = mock(() => {});
			const secondErr = mock(() => {});
			speakKoreanWord("태초", { onEnd: firstEnd });
			speakKoreanWord("빛", { onEnd: secondEnd, onError: secondErr });
			expect(firstEnd).toHaveBeenCalledTimes(1);
			speech.getLastUtterance()!.onerror?.({ error: "canceled" });
			expect(secondErr).not.toHaveBeenCalled();
			expect(secondEnd).toHaveBeenCalledTimes(1);
			stopKoreanSpeech();
		} finally {
			speech.restore();
		}

		// useVerseAudio reloads an errored media element on same-chapter retry
		const mockAudio = installMockAudio();
		try {
			await withMockFetch(
				createReaderFetchHandler({
					audio: () =>
						Response.json({
							tracks: [makeSupertonicTrack("/api/audio/krv/JHN/3", { 16: 12.0, 17: 20.0 })],
						}),
				}),
				async () => {
					const hook = renderHook(() => useVerseAudio());
					act(() => {
						hook.result.current.togglePlay({ usfm: "JHN", chapter: 3, verseStart: 16 });
					});
					await waitUntil(() => expect(mockAudio.latest()?.paused).toBe(false));
					const loadsAfterFirst = mockAudio.latest().loadCalls;
					act(() => {
						mockAudio.latest().error = { code: 2 };
						hook.result.current.stop();
						hook.result.current.togglePlay({ usfm: "JHN", chapter: 3, verseStart: 16 });
					});
					await waitUntil(() => expect(mockAudio.latest().loadCalls).toBe(loadsAfterFirst + 1));
					expect(mockAudio.latest().error).toBeNull();
				},
			);
		} finally {
			mockAudio.restore();
		}
	});
});
