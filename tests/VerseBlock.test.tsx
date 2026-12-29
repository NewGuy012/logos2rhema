import "./dom";

import { afterEach, describe, expect, it, mock } from "bun:test";

import { act, type ComponentProps } from "react";

import { StudyRightRail } from "../src/react-app/components/StudyRightRail";
import { VerseBlock } from "../src/react-app/components/VerseBlock";
import { analyzeKoreanChapter } from "../src/shared/korean-morphology";
import {
	cleanupDom,
	fireClick,
	fireHover,
	getButton,
	getByText,
	mockScrollIntoView,
	noop,
	render,
	renderWithProviders,
	selectTextRange,
	setInputValue,
	setupMockKoreanSpeech,
	waitUntil,
} from "./setup";

describe("VerseBlock, Korean Word Popover & Dictionary Rail", () => {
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

	it("handles VerseBlock order, selection filtering, and KoreanToken popover/speech/keyboard", async () => {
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
		const { spoken } = setupMockKoreanSpeech();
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
		act(() => {
			wordBtn.focus();
		});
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
		rerender(
			<StudyRightRail {...railProps} highlightedFootnoteId="vocab-창조하다" highlightSeq={1} />,
		);
		expect(dictSearch.value).toBe("");
		expect(scrollMock.ids.at(-1)).toBe("vocab-창조하다");
	});
});
