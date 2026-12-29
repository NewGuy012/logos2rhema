import {
	type CSSProperties,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { hasVerseTimings } from "../shared/audio-timings";
import {
	clampChapter,
	formatPassageHash,
	getAdjacentChapter,
	getBookByUsfm,
	getBookOrDefault,
	resolveBookChapter,
} from "../shared/books";
import { DEFAULT_COMMENTARY_ID, isCommentaryId } from "../shared/commentaries";
import { CANONICAL_BIBLES } from "../shared/translations";
import type {
	AlignedVerse,
	CommentaryId,
	FavoriteItem,
	HighlightItem,
	MemorizeCard,
	ReadingRibbon,
	RightRailTab,
	SavedWordItem,
	SaveWordInput,
	TranslationLanguage,
	VerseEntry,
	VerseRef,
} from "../shared/types";
import { AudioControlRail } from "./components/AudioControlRail";
import { useChapterCommentary } from "./components/CommentaryPanel";
import { FloatingBottomBar } from "./components/FloatingBottomBar";
import { HomePage } from "./components/HomePage";
import {
	Bookmark,
	BookOpen,
	BookText,
	Check,
	ChevronLeft,
	ChevronRight,
	Copy,
	Headphones,
	Highlighter,
	Link2,
} from "./components/Icons";
import { LegalFooter } from "./components/LegalFooter";
import { MemorizePage } from "./components/MemorizePage";
import { PassagePicker } from "./components/PassagePicker";
import { PanelStatus } from "./components/RailShared";
import { StudyRightRail } from "./components/StudyRightRail";
import { TopBar, type TopBarDisplayPrefs } from "./components/TopBar";
import { VerseBlock } from "./components/VerseBlock";
import { useLexicon } from "./hooks/useAsyncResource";
import { useCopyFeedback } from "./hooks/useCopyFeedback";
import type { PanelPosition } from "./hooks/useDraggablePanel";
import { useChapterAudioTracks, useHumanAudio } from "./hooks/useHumanAudio";
import { useKoreanNlp } from "./hooks/useKoreanNlp";
import { useIsDesktopLayout } from "./hooks/useMediaQuery";
import { anchorPosStyle, computeAnchorPos } from "./hooks/usePopover";
import {
	DEFAULT_MAX_AUDIO_RAIL_WIDTH,
	DEFAULT_MAX_DICT_RAIL_WIDTH,
	DEFAULT_MAX_RAIL_HEIGHT,
	DEFAULT_MIN_AUDIO_HEIGHT,
	DEFAULT_MIN_DICT_HEIGHT,
	DEFAULT_MIN_RAIL_WIDTH,
	type PanelSize,
	parseStoredRailDimension,
} from "./hooks/useResizablePanel";
import { useVisibleVerse } from "./hooks/useVisibleVerse";
import { alignChapterVerses, loadTranslationChapter } from "./lib/bible-loader";
import { buildPassageShareUrl, formatBilingualCopyText } from "./lib/copy";
import {
	makeFavoriteId,
	readStoredFavorites,
	toggleFavoriteItem,
	writeStoredFavorites,
} from "./lib/favorites";
import {
	areSpansHighlighted,
	extractVerseSelectionSpans,
	getVerseTextForLang,
	readStoredHighlights,
	toggleHighlightSpans,
	writeStoredHighlights,
} from "./lib/highlights";
import {
	addMemorizeCard,
	addStarterPackToDeck,
	importBookmarksToDeck,
	makeMemorizeCardId,
	readStoredMemorizeCards,
	removeMemorizeCard,
	toggleMemorizeCard,
	writeStoredMemorizeCards,
} from "./lib/memorize";
import type { MemorizeStarterPack } from "./lib/memorize-packs";
import {
	isReadingRibbonAt,
	readStoredReadingRibbon,
	toggleReadingRibbon,
	writeStoredReadingRibbon,
} from "./lib/reading-ribbon";
import {
	readStoredSavedWords,
	removeSavedWord,
	toggleSavedWord,
	writeStoredSavedWords,
} from "./lib/saved-words";
import {
	parseStoredBookChapter,
	parseStoredVerse,
	readJsonStorage,
	writeJsonStorage,
} from "./lib/storage";

const STORAGE_KEY = "logos.reader.preferences.v1";
const FONT_SCALES = [0.9, 1, 1.12, 1.24] as const;

function useSyncOnChange<T>(value: T, sync: (next: T) => void) {
	const initialRef = useRef(value);
	const hasChangedRef = useRef(false);
	useEffect(() => {
		if (hasChangedRef.current || value !== initialRef.current) {
			hasChangedRef.current = true;
			sync(value);
		}
	}, [value, sync]);
}

interface DisplayPrefs extends TopBarDisplayPrefs {
	autoSync: boolean;
	wordTooltip: boolean;
	rightRailTab: RightRailTab;
	commentarySource: CommentaryId;
	audioRailWidth: number | null;
	audioRailHeight: number | null;
	dictRailWidth: number | null;
	dictRailHeight: number | null;
}

interface StoredPrefs extends DisplayPrefs {
	bookNumber: number;
	chapter: number;
	verse: number;
}

const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
	stackOrder: "en-first",
	theme: "paper",
	lightTheme: "paper",
	fontScale: 1,
	fontWeight: "regular",
	enFontStyle: "serif",
	koFontStyle: "serif",
	studyMask: "none",
	autoSync: true,
	wordTooltip: true,
	rightRailTab: "dictionary",
	commentarySource: DEFAULT_COMMENTARY_ID,
	audioRailWidth: null,
	audioRailHeight: null,
	dictRailWidth: null,
	dictRailHeight: null,
};

const DEFAULT_PREFS: StoredPrefs = {
	bookNumber: 1,
	chapter: 1,
	verse: 1,
	...DEFAULT_DISPLAY_PREFS,
};

type AppRoute =
	| { view: "home" }
	| { view: "memorize" }
	| { view: "reader"; bookNumber: number; chapter: number; verse?: number };

function getNormalizedHash(): string {
	if (typeof window === "undefined") return "";
	return window.location.hash.replace(/^#\/?/, "").trim();
}

function parseLocationHash(): AppRoute {
	const hash = getNormalizedHash();
	if (!hash) return { view: "home" };
	if (hash.toLowerCase() === "memorize") return { view: "memorize" };
	const match = hash.match(/^([A-Za-z0-9]+)\/(\d+)(?:\/(\d+))?$/);
	if (!match) return { view: "home" };
	const book = getBookByUsfm(match[1]);
	const chapter = Number.parseInt(match[2], 10);
	const verse = match[3] ? Number.parseInt(match[3], 10) : undefined;
	if (!book || !Number.isSafeInteger(chapter)) return { view: "home" };
	return {
		view: "reader",
		bookNumber: book.number,
		chapter: clampChapter(book, chapter),
		verse: verse !== undefined ? parseStoredVerse(verse) : undefined,
	};
}

function isOneOf<T extends string>(val: unknown, allowed: readonly T[]): val is T {
	return typeof val === "string" && (allowed as readonly string[]).includes(val);
}

function readStoredPrefs(): StoredPrefs {
	const raw = readJsonStorage(STORAGE_KEY);
	if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
	const parsed = raw as Record<string, unknown>;
	const ref = parseStoredBookChapter(parsed);
	const verse = parseStoredVerse(parsed.verse) ?? DEFAULT_PREFS.verse;
	const theme = isOneOf(parsed.theme, ["paper", "sepia", "dark"])
		? parsed.theme
		: DEFAULT_PREFS.theme;
	const lightTheme = isOneOf(parsed.lightTheme, ["paper", "sepia"])
		? parsed.lightTheme
		: theme === "paper" || theme === "sepia"
			? theme
			: DEFAULT_PREFS.lightTheme;
	return {
		bookNumber: ref ? ref.book.number : DEFAULT_PREFS.bookNumber,
		chapter: ref ? ref.chapter : DEFAULT_PREFS.chapter,
		verse,
		stackOrder: isOneOf(parsed.stackOrder, ["en-first", "ko-first"])
			? parsed.stackOrder
			: DEFAULT_PREFS.stackOrder,
		theme,
		lightTheme,
		fontScale:
			typeof parsed.fontScale === "number" &&
			(FONT_SCALES as readonly number[]).includes(parsed.fontScale)
				? parsed.fontScale
				: DEFAULT_PREFS.fontScale,
		fontWeight: isOneOf(parsed.fontWeight, ["regular", "bold"])
			? parsed.fontWeight
			: DEFAULT_PREFS.fontWeight,
		enFontStyle:
			parsed.enFontStyle === "sans" || parsed.enFontStyle === "inter"
				? "sans"
				: DEFAULT_PREFS.enFontStyle,
		koFontStyle: isOneOf(parsed.koFontStyle, ["serif", "sans"])
			? parsed.koFontStyle
			: DEFAULT_PREFS.koFontStyle,
		studyMask: isOneOf(parsed.studyMask, ["none", "mask-en", "mask-ko"])
			? parsed.studyMask
			: DEFAULT_PREFS.studyMask,
		autoSync: typeof parsed.autoSync === "boolean" ? parsed.autoSync : DEFAULT_PREFS.autoSync,
		wordTooltip:
			typeof parsed.wordTooltip === "boolean" ? parsed.wordTooltip : DEFAULT_PREFS.wordTooltip,
		rightRailTab: isOneOf(parsed.rightRailTab, ["dictionary", "commentary"])
			? parsed.rightRailTab
			: DEFAULT_PREFS.rightRailTab,
		commentarySource: isCommentaryId(parsed.commentarySource)
			? parsed.commentarySource
			: DEFAULT_PREFS.commentarySource,
		audioRailWidth: parseStoredRailDimension(
			parsed.audioRailWidth,
			DEFAULT_MIN_RAIL_WIDTH,
			DEFAULT_MAX_AUDIO_RAIL_WIDTH,
		),
		audioRailHeight: parseStoredRailDimension(
			parsed.audioRailHeight,
			DEFAULT_MIN_AUDIO_HEIGHT,
			DEFAULT_MAX_RAIL_HEIGHT,
		),
		dictRailWidth: parseStoredRailDimension(
			parsed.dictRailWidth,
			DEFAULT_MIN_RAIL_WIDTH,
			DEFAULT_MAX_DICT_RAIL_WIDTH,
		),
		dictRailHeight: parseStoredRailDimension(
			parsed.dictRailHeight,
			DEFAULT_MIN_DICT_HEIGHT,
			DEFAULT_MAX_RAIL_HEIGHT,
		),
	};
}

const SCROLL_FOLLOW_IGNORED_SELECTOR =
	".dict-sidebar-wrap, .audio-rail-wrap, .dict-sheet-wrap, .popover-card, .modal-backdrop, .modal-panel, .verse-ref-menu, .speed-menu";

function getReaderVerticalBounds(): { topInset: number; bottomLimit: number } {
	const viewportHeight = window.innerHeight || 0;
	const topBarBottom = document.querySelector(".top-bar")?.getBoundingClientRect().bottom ?? 56;
	const topInset = Math.max(56, topBarBottom) + 14;
	const dockTop = document.querySelector(".floating-dock")?.getBoundingClientRect().top;
	const bottomLimit =
		dockTop && dockTop > topInset + 80
			? Math.min(viewportHeight - 20, dockTop - 14)
			: viewportHeight - 28;
	return { topInset, bottomLimit };
}

function scrollToVerse(verseNum: number, mode: "jump" | "follow" = "jump"): void {
	const el = document.getElementById(`verse-${verseNum}`);
	if (!el) return;

	if (
		mode === "follow" &&
		typeof window !== "undefined" &&
		typeof window.scrollTo === "function" &&
		typeof el.getBoundingClientRect === "function"
	) {
		const rect = el.getBoundingClientRect();
		const viewportHeight = window.innerHeight || 0;
		if (rect.height > 0 && viewportHeight > 0) {
			const { topInset, bottomLimit } = getReaderVerticalBounds();
			const usableHeight = Math.max(120, bottomLimit - topInset);
			const bandBottom = topInset + usableHeight * 0.72;
			const fitsComfortably =
				rect.top >= topInset &&
				rect.top <= bandBottom &&
				(rect.bottom <= bottomLimit || rect.top <= topInset + 72);
			if (fitsComfortably) return;

			const desiredTop = topInset + Math.min(44, usableHeight * 0.14);
			const targetScrollY = Math.max(0, window.scrollY + rect.top - desiredTop);
			window.scrollTo({ top: targetScrollY, behavior: "smooth" });
			return;
		}
	}

	if (typeof el.scrollIntoView === "function") {
		el.scrollIntoView({ behavior: "smooth", block: mode === "follow" ? "nearest" : "start" });
	}
}

export default function App() {
	const {
		bookNumber: initBookNumber,
		chapter: initChapter,
		verse: initVerse,
		...initialDisplayPrefs
	} = useMemo(() => readStoredPrefs(), []);
	const initialRoute = useMemo(() => parseLocationHash(), []);
	const isDesktop = useIsDesktopLayout();

	const [view, setView] = useState<"home" | "reader" | "memorize">(initialRoute.view);
	const [bookNumber, setBookNumber] = useState(
		initialRoute.view === "reader" ? initialRoute.bookNumber : initBookNumber,
	);
	const [chapter, setChapter] = useState(
		initialRoute.view === "reader" ? initialRoute.chapter : initChapter,
	);
	const [lastVerse, setLastVerse] = useState(() =>
		initialRoute.view === "reader" ? (initialRoute.verse ?? 1) : initVerse,
	);
	const [prefs, setPrefs] = useState<DisplayPrefs>(initialDisplayPrefs);

	const patchPrefs = useCallback((patch: Partial<DisplayPrefs>) => {
		setPrefs((prev) => {
			const nextPatch =
				patch.theme === "paper" || patch.theme === "sepia"
					? { ...patch, lightTheme: patch.theme }
					: patch;
			for (const key of Object.keys(nextPatch) as Array<keyof DisplayPrefs>) {
				if (nextPatch[key] !== undefined && prev[key] !== nextPatch[key]) {
					return { ...prev, ...nextPatch };
				}
			}
			return prev;
		});
	}, []);

	const { lexicon, loading: lexiconLoading } = useLexicon(view !== "home");
	const { nlp } = useKoreanNlp(view !== "home");
	const [rawEnVerses, setRawEnVerses] = useState<VerseEntry[]>([]);
	const [rawKoVerses, setRawKoVerses] = useState<VerseEntry[]>([]);
	const [loadedChapterKey, setLoadedChapterKey] = useState<string | null>(null);
	const [loadingChapter, setLoadingChapter] = useState(false);
	const [chapterError, setChapterError] = useState<string | null>(null);
	const [enChapterError, setEnChapterError] = useState<string | null>(null);
	const [chapterRetrySeq, setChapterRetrySeq] = useState(0);

	const [audioRailOpen, setAudioRailOpen] = useState(true);
	const [sidebarOpen, setSidebarOpen] = useState(true);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [audioFloatingPos, setAudioFloatingPos] = useState<PanelPosition | null>(null);
	const [dictFloatingPos, setDictFloatingPos] = useState<PanelPosition | null>(null);
	const [activeFloatingPanel, setActiveFloatingPanel] = useState<"audio" | "dictionary" | null>(
		null,
	);
	const lastRouteHashRef = useRef(getNormalizedHash());

	const [pickerOpen, setPickerOpen] = useState(false);
	const [selectedVerse, setSelectedVerse] = useState<number | null>(
		initialRoute.view === "reader" ? (initialRoute.verse ?? null) : null,
	);
	const [favorites, setFavorites] = useState<FavoriteItem[]>(() => readStoredFavorites());
	const [readingRibbon, setReadingRibbon] = useState<ReadingRibbon | null>(() =>
		readStoredReadingRibbon(),
	);
	const [highlights, setHighlights] = useState<HighlightItem[]>(() => readStoredHighlights());
	const [savedWords, setSavedWords] = useState<SavedWordItem[]>(() => readStoredSavedWords());
	const [memorizeCards, setMemorizeCards] = useState<MemorizeCard[]>(() =>
		readStoredMemorizeCards(),
	);
	const versesListRef = useRef<HTMLElement | null>(null);
	const [selectionToolbar, setSelectionToolbar] = useState<{
		left: number;
		top: number;
		placeBelow: boolean;
		alreadyHighlighted: boolean;
		verseStart: number;
		verseEnd: number;
	} | null>(null);
	const { copiedKey, copy: copyWithFeedback, resetCopied } = useCopyFeedback<string>();
	const [highlightedFootnoteId, setHighlightedFootnoteId] = useState<string | null>(null);
	const [highlightSeq, setHighlightSeq] = useState(0);
	const highlightTimerRef = useRef<number | null>(null);
	const [pendingScrollVerse, setPendingScrollVerse] = useState<number | null>(
		initialRoute.view === "reader" ? (initialRoute.verse ?? null) : null,
	);

	const currentBook = useMemo(() => getBookOrDefault(bookNumber), [bookNumber]);
	const prevChapterTarget = useMemo(
		() => getAdjacentChapter(bookNumber, chapter, -1),
		[bookNumber, chapter],
	);
	const nextChapterTarget = useMemo(
		() => getAdjacentChapter(bookNumber, chapter, 1),
		[bookNumber, chapter],
	);

	const { aligned: alignedVerses, analysis } = useMemo(
		() => alignChapterVerses(rawEnVerses, rawKoVerses, lexicon, true, nlp?.analyzeKoreanChapter),
		[rawEnVerses, rawKoVerses, lexicon, nlp],
	);

	const verseNumbers = useMemo(() => alignedVerses.map((v) => v.verse), [alignedVerses]);
	const { visibleVerse } = useVisibleVerse({
		enabled: view === "reader" && !loadingChapter && verseNumbers.length > 0,
		verseNumbers,
		resetKey: `${currentBook.usfm}:${chapter}`,
	});

	const prevVisibleVerseRef = useRef(visibleVerse);
	useEffect(() => {
		if (view !== "reader" || loadingChapter || verseNumbers.length === 0) {
			prevVisibleVerseRef.current = visibleVerse;
			return;
		}
		if (visibleVerse !== prevVisibleVerseRef.current) {
			prevVisibleVerseRef.current = visibleVerse;
			if (pendingScrollVerse === null) {
				setLastVerse(visibleVerse);
			}
		}
	}, [view, loadingChapter, verseNumbers.length, visibleVerse, pendingScrollVerse]);

	const storedPrefs = useMemo<StoredPrefs>(
		() => ({ bookNumber, chapter, verse: lastVerse, ...prefs }),
		[bookNumber, chapter, lastVerse, prefs],
	);
	const syncStoredPrefs = useCallback(
		(next: StoredPrefs) => writeJsonStorage(STORAGE_KEY, next),
		[],
	);
	useSyncOnChange(storedPrefs, syncStoredPrefs);
	useSyncOnChange(favorites, writeStoredFavorites);
	useSyncOnChange(readingRibbon, writeStoredReadingRibbon);
	useSyncOnChange(highlights, writeStoredHighlights);
	useSyncOnChange(savedWords, writeStoredSavedWords);
	useSyncOnChange(memorizeCards, writeStoredMemorizeCards);

	const memorizeCardsRef = useRef(memorizeCards);
	memorizeCardsRef.current = memorizeCards;

	const favoriteIds = useMemo(() => new Set(favorites.map((item) => item.id)), [favorites]);
	const isChapterFavorited = favoriteIds.has(makeFavoriteId(bookNumber, chapter));
	const savedWordIds = useMemo(() => new Set(savedWords.map((item) => item.id)), [savedWords]);
	const memorizeCardIds = useMemo(
		() => new Set(memorizeCards.map((card) => card.id)),
		[memorizeCards],
	);

	const handleToggleChapterFavorite = useCallback(() => {
		setFavorites((prev) => toggleFavoriteItem(prev, { bookNumber, chapter }));
	}, [bookNumber, chapter]);

	const handleToggleVerseFavorite = useCallback(
		(verse: AlignedVerse) => {
			setFavorites((prev) =>
				toggleFavoriteItem(prev, {
					bookNumber,
					chapter,
					verse: verse.verse,
					koText: verse.koText,
				}),
			);
		},
		[bookNumber, chapter],
	);

	const handleToggleReadingRibbon = useCallback(
		(verse: AlignedVerse) => {
			setReadingRibbon((prev) =>
				toggleReadingRibbon(prev, {
					bookNumber,
					chapter,
					verse: verse.verse,
				}),
			);
		},
		[bookNumber, chapter],
	);

	const commitMemorizeCards = useCallback((next: MemorizeCard[]) => {
		memorizeCardsRef.current = next;
		setMemorizeCards(next);
	}, []);

	const handleToggleReaderVerseMemorize = useCallback(
		(verse: AlignedVerse) => {
			commitMemorizeCards(
				toggleMemorizeCard(memorizeCardsRef.current, {
					bookNumber,
					chapter,
					verseStart: verse.verse,
				}).cards,
			);
		},
		[bookNumber, chapter, commitMemorizeCards],
	);

	const handleAddMemorizeCard = useCallback(
		(input: VerseRef) => {
			const result = addMemorizeCard(memorizeCardsRef.current, input);
			commitMemorizeCards(result.cards);
			return { added: result.added, card: result.card };
		},
		[commitMemorizeCards],
	);

	const handleRemoveMemorizeCard = useCallback(
		(id: string) => {
			commitMemorizeCards(removeMemorizeCard(memorizeCardsRef.current, id));
		},
		[commitMemorizeCards],
	);

	const handleAddStarterPack = useCallback(
		(pack: MemorizeStarterPack) => {
			const res = addStarterPackToDeck(memorizeCardsRef.current, pack);
			commitMemorizeCards(res.cards);
			return res.addedCount;
		},
		[commitMemorizeCards],
	);

	const handleImportBookmarksToDeck = useCallback(() => {
		const res = importBookmarksToDeck(memorizeCardsRef.current, favorites);
		commitMemorizeCards(res.cards);
		return res.addedCount;
	}, [commitMemorizeCards, favorites]);

	const handleClearMemorizeDeck = useCallback(() => {
		commitMemorizeCards([]);
	}, [commitMemorizeCards]);

	const handleRemoveFavorite = useCallback((id: string) => {
		setFavorites((prev) => prev.filter((item) => item.id !== id));
	}, []);
	const handleClearFavorites = useCallback(() => setFavorites([]), []);
	const handleRemoveHighlight = useCallback((id: string) => {
		setHighlights((prev) => prev.filter((item) => item.id !== id));
	}, []);
	const handleClearHighlights = useCallback(() => setHighlights([]), []);
	const handleToggleSaveWord = useCallback((input: SaveWordInput) => {
		setSavedWords((prev) => toggleSavedWord(prev, input).items);
	}, []);
	const handleRemoveSavedWord = useCallback((id: string) => {
		setSavedWords((prev) => removeSavedWord(prev, id));
	}, []);
	const handleClearSavedWords = useCallback(() => setSavedWords([]), []);

	const alignedVerseMap = useMemo(
		() => new Map(alignedVerses.map((v) => [v.verse, v])),
		[alignedVerses],
	);

	const chapterHighlightsByVerse = useMemo(() => {
		const map = new Map<number, { en: HighlightItem[]; ko: HighlightItem[] }>();
		for (const item of highlights) {
			if (item.bookNumber !== bookNumber || item.chapter !== chapter) continue;
			let bucket = map.get(item.verse);
			if (!bucket) {
				bucket = { en: [], ko: [] };
				map.set(item.verse, bucket);
			}
			bucket[item.lang].push(item);
		}
		for (const bucket of map.values()) {
			bucket.en.sort((a, b) => a.start - b.start);
			bucket.ko.sort((a, b) => a.start - b.start);
		}
		return map;
	}, [highlights, bookNumber, chapter]);

	const applySelectionHighlight = useCallback((): boolean => {
		if (view !== "reader" || loadingChapter || !versesListRef.current) return false;
		const selection = typeof window !== "undefined" ? window.getSelection() : null;
		const spans = extractVerseSelectionSpans(selection, versesListRef.current);
		if (spans.length === 0) return false;

		setHighlights((prev) => {
			const { next } = toggleHighlightSpans(prev, bookNumber, chapter, spans, (v, lang) => {
				const verse = alignedVerseMap.get(v);
				return verse ? getVerseTextForLang(verse, lang) : "";
			});
			return next;
		});
		selection?.removeAllRanges?.();
		setSelectionToolbar(null);
		return true;
	}, [view, loadingChapter, bookNumber, chapter, alignedVerseMap]);

	const syncSelectionToolbar = useCallback(() => {
		if (view !== "reader" || loadingChapter || !versesListRef.current) {
			setSelectionToolbar(null);
			return;
		}
		const selection = typeof window !== "undefined" ? window.getSelection() : null;
		const spans = extractVerseSelectionSpans(selection, versesListRef.current);
		if (spans.length === 0 || !selection || selection.rangeCount === 0) {
			setSelectionToolbar(null);
			return;
		}
		const pos = computeAnchorPos(selection.getRangeAt(0).getBoundingClientRect(), {
			minSpace: 110,
			halfWidth: 155,
			gap: 8,
			prefer: "above",
		});
		let verseStart = spans[0].verse;
		let verseEnd = spans[0].verse;
		for (const span of spans) {
			if (span.verse < verseStart) verseStart = span.verse;
			if (span.verse > verseEnd) verseEnd = span.verse;
		}
		setSelectionToolbar({
			...pos,
			alreadyHighlighted: areSpansHighlighted(highlights, bookNumber, chapter, spans),
			verseStart,
			verseEnd,
		});
	}, [view, loadingChapter, highlights, bookNumber, chapter]);

	useEffect(() => {
		resetCopied();
	}, [view, bookNumber, chapter, resetCopied]);

	const handleCopyVerse = useCallback(
		(verse: AlignedVerse) => {
			const text = formatBilingualCopyText({
				bookNumber,
				chapter,
				verses: [verse],
				stackOrder: prefs.stackOrder,
			});
			if (text) void copyWithFeedback(text, `verse-${verse.verse}`);
		},
		[bookNumber, chapter, prefs.stackOrder, copyWithFeedback],
	);

	const handleCopySelectionVerses = useCallback(() => {
		if (!selectionToolbar) return;
		const verses = alignedVerses.filter(
			(v) => v.verse >= selectionToolbar.verseStart && v.verse <= selectionToolbar.verseEnd,
		);
		const text = formatBilingualCopyText({
			bookNumber,
			chapter,
			verses,
			stackOrder: prefs.stackOrder,
		});
		if (text) void copyWithFeedback(text, "selection-copy");
	}, [selectionToolbar, alignedVerses, bookNumber, chapter, prefs.stackOrder, copyWithFeedback]);

	const handleCopySelectionLink = useCallback(() => {
		if (!selectionToolbar) return;
		void copyWithFeedback(
			buildPassageShareUrl(bookNumber, chapter, selectionToolbar.verseStart),
			"selection-link",
		);
	}, [selectionToolbar, bookNumber, chapter, copyWithFeedback]);

	useEffect(() => {
		if (view !== "reader") {
			setSelectionToolbar(null);
			return;
		}
		const handlePointerStart = (e: MouseEvent) => {
			if (!(e.target instanceof Element) || !e.target.closest(".selection-highlight-bar")) {
				setSelectionToolbar(null);
			}
		};
		const handleSelectionChange = () => {
			const selection = typeof window !== "undefined" ? window.getSelection() : null;
			if (!selection || selection.isCollapsed) setSelectionToolbar(null);
		};
		const handleScroll = () => setSelectionToolbar(null);

		document.addEventListener("mousedown", handlePointerStart);
		document.addEventListener("mouseup", syncSelectionToolbar);
		document.addEventListener("touchend", syncSelectionToolbar);
		document.addEventListener("keyup", syncSelectionToolbar);
		document.addEventListener("selectionchange", handleSelectionChange);
		window.addEventListener("scroll", handleScroll, { passive: true });
		return () => {
			document.removeEventListener("mousedown", handlePointerStart);
			document.removeEventListener("mouseup", syncSelectionToolbar);
			document.removeEventListener("touchend", syncSelectionToolbar);
			document.removeEventListener("keyup", syncSelectionToolbar);
			document.removeEventListener("selectionchange", handleSelectionChange);
			window.removeEventListener("scroll", handleScroll);
		};
	}, [view, syncSelectionToolbar]);

	useLayoutEffect(() => {
		document.documentElement.setAttribute("data-theme", prefs.theme);
	}, [prefs.theme]);

	const openReaderRoute = useCallback(
		(targetBook: number, targetChapter: number, verse?: number) => {
			setView("reader");
			setBookNumber(targetBook);
			setChapter(targetChapter);
			setLastVerse(verse ?? 1);
			setSelectedVerse(verse ?? null);
			setHighlightedFootnoteId(null);
			setSelectionToolbar(null);
			setPendingScrollVerse(verse ?? null);
			if (!verse) {
				window.scrollTo({ top: 0, behavior: "smooth" });
			}
		},
		[],
	);

	useEffect(() => {
		const syncFromLocation = () => {
			const nextHash = getNormalizedHash();
			if (nextHash === lastRouteHashRef.current) return;
			lastRouteHashRef.current = nextHash;
			const route = parseLocationHash();
			if (route.view === "home") {
				setView("home");
				return;
			}
			if (route.view === "memorize") {
				setView("memorize");
				window.scrollTo({ top: 0, behavior: "smooth" });
				return;
			}
			openReaderRoute(route.bookNumber, route.chapter, route.verse);
		};
		window.addEventListener("hashchange", syncFromLocation);
		window.addEventListener("popstate", syncFromLocation);
		return () => {
			window.removeEventListener("hashchange", syncFromLocation);
			window.removeEventListener("popstate", syncFromLocation);
		};
	}, [openReaderRoute]);

	const chapterKey = `${bookNumber}:${chapter}`;

	useEffect(() => {
		if (view !== "reader") return;
		const controller = new AbortController();
		setRawEnVerses([]);
		setRawKoVerses([]);
		setLoadedChapterKey(null);
		setLoadingChapter(true);
		setChapterError(null);
		setEnChapterError(null);

		let koDone = false;
		let enDone = false;
		let koFailed = false;
		let koErr: string | null = null;
		let enFailed = false;
		let enErr: string | null = null;

		const maybeFinalizeError = () => {
			if (koDone && enDone && koFailed && enFailed) {
				setChapterError(koErr ?? enErr ?? "Could not load chapter.");
				setEnChapterError(null);
				setLoadingChapter(false);
			}
		};

		void loadTranslationChapter(CANONICAL_BIBLES.ko.id, bookNumber, chapter, controller.signal)
			.then((koVerses) => {
				if (controller.signal.aborted) return;
				koDone = true;
				setRawKoVerses(koVerses);
				setLoadedChapterKey(chapterKey);
				setLoadingChapter(false);
			})
			.catch((reason: unknown) => {
				if (controller.signal.aborted) return;
				koDone = true;
				koFailed = true;
				koErr = reason instanceof Error ? reason.message : "Could not load Korean text.";
				setChapterError(koErr);
				maybeFinalizeError();
			});

		void loadTranslationChapter(CANONICAL_BIBLES.en.id, bookNumber, chapter, controller.signal)
			.then((enVerses) => {
				if (controller.signal.aborted) return;
				enDone = true;
				setRawEnVerses(enVerses);
				setEnChapterError(null);
				if (koFailed) {
					setLoadedChapterKey(chapterKey);
					setLoadingChapter(false);
				}
			})
			.catch((reason: unknown) => {
				if (controller.signal.aborted) return;
				enDone = true;
				enFailed = true;
				enErr = reason instanceof Error ? reason.message : "Could not load English (ESV) text.";
				setRawEnVerses([]);
				setEnChapterError(enErr);
				maybeFinalizeError();
			});

		return () => controller.abort();
	}, [view, bookNumber, chapter, chapterKey, chapterRetrySeq]);

	const [audioLang, setAudioLang] = useState<TranslationLanguage>("ko");
	const { tracks: audioTracks, loadingTracks } = useChapterAudioTracks(
		currentBook.usfm,
		chapter,
		view === "reader",
		audioLang,
	);

	const pushRouteHash = useCallback((targetHash: string) => {
		lastRouteHashRef.current = targetHash.replace(/^#\/?/, "");
		if (
			window.location.hash !== targetHash &&
			(targetHash !== "#/" || window.location.hash !== "")
		) {
			window.history.pushState(null, "", targetHash);
		}
	}, []);

	const navigateTo = useCallback(
		(targetBook: number, targetChapter: number, verse?: number) => {
			const validVerse = parseStoredVerse(verse);
			const { book, chapter: clampedChapter } = resolveBookChapter(targetBook, targetChapter);
			pushRouteHash(formatPassageHash(book.number, clampedChapter, validVerse));
			openReaderRoute(book.number, clampedChapter, validVerse);
		},
		[pushRouteHash, openReaderRoute],
	);

	useEffect(() => {
		if (!pendingScrollVerse || loadingChapter || loadedChapterKey !== chapterKey) return;
		scrollToVerse(pendingScrollVerse);
		setPendingScrollVerse(null);
	}, [pendingScrollVerse, loadingChapter, loadedChapterKey, chapterKey]);

	const handleChapterEnded = useCallback(() => {
		if (!nextChapterTarget) return false;
		navigateTo(nextChapterTarget.bookNumber, nextChapterTarget.chapter);
		return true;
	}, [nextChapterTarget, navigateTo]);

	const audio = useHumanAudio({
		tracks: audioTracks,
		isLoadingTracks: loadingTracks,
		preferredLang: audioLang,
		onPreferredLangChange: setAudioLang,
		visibleVerse,
		autoSync: prefs.autoSync,
		onChapterEnded: handleChapterEnded,
	});
	const {
		isPlaying,
		activeVerse,
		isFollowingAudio,
		pause,
		skipBy,
		jumpToVerse,
		setIsFollowingAudio,
	} = audio;

	useEffect(() => {
		if (view !== "reader") pause();
	}, [view, pause]);

	const goHome = useCallback(() => {
		pause();
		pushRouteHash("#/");
		setView("home");
		window.scrollTo({ top: 0, behavior: "smooth" });
	}, [pause, pushRouteHash]);

	const openMemorize = useCallback(() => {
		pause();
		pushRouteHash("#/memorize");
		setView("memorize");
		window.scrollTo({ top: 0, behavior: "smooth" });
	}, [pause, pushRouteHash]);

	const handleJumpToReadingRibbon = useCallback(() => {
		if (!readingRibbon) return;
		setIsFollowingAudio(false);
		navigateTo(readingRibbon.bookNumber, readingRibbon.chapter, readingRibbon.verse);
	}, [readingRibbon, setIsFollowingAudio, navigateTo]);

	const hasAudioTimings = hasVerseTimings(audio.activeTrack?.verseTimings);

	// Pause auto-scroll follow when user manually scrolls the reader via wheel/touch while audio plays.
	useEffect(() => {
		if (
			!isPlaying ||
			!prefs.autoSync ||
			!hasAudioTimings ||
			!isFollowingAudio ||
			view !== "reader"
		) {
			return;
		}
		let touchStartY: number | null = null;
		let touchIgnored = false;
		const isIgnoredTarget = (target: EventTarget | null) =>
			Boolean(target instanceof Element && target.closest(SCROLL_FOLLOW_IGNORED_SELECTOR));

		const handleWheel = (e: WheelEvent) => {
			if (Math.abs(e.deltaY) < 4 || isIgnoredTarget(e.target)) return;
			setIsFollowingAudio(false);
		};
		const handleTouchStart = (e: TouchEvent) => {
			touchIgnored = isIgnoredTarget(e.target);
			touchStartY = touchIgnored ? null : (e.touches?.[0]?.clientY ?? null);
		};
		const handleTouchMove = (e: TouchEvent) => {
			if (touchIgnored || isIgnoredTarget(e.target)) return;
			const currentY = e.touches?.[0]?.clientY;
			if (touchStartY !== null && currentY !== undefined && Math.abs(currentY - touchStartY) < 8) {
				return;
			}
			setIsFollowingAudio(false);
		};
		const handleTouchEnd = () => {
			touchStartY = null;
			touchIgnored = false;
		};

		window.addEventListener("wheel", handleWheel, { passive: true });
		window.addEventListener("touchstart", handleTouchStart, { passive: true });
		window.addEventListener("touchmove", handleTouchMove, { passive: true });
		window.addEventListener("touchend", handleTouchEnd, { passive: true });
		return () => {
			window.removeEventListener("wheel", handleWheel);
			window.removeEventListener("touchstart", handleTouchStart);
			window.removeEventListener("touchmove", handleTouchMove);
			window.removeEventListener("touchend", handleTouchEnd);
		};
	}, [isPlaying, prefs.autoSync, hasAudioTimings, isFollowingAudio, view, setIsFollowingAudio]);

	useEffect(() => {
		if (activeVerse) setLastVerse(activeVerse);
	}, [activeVerse]);

	useEffect(() => {
		if (
			view !== "reader" ||
			loadingChapter ||
			!activeVerse ||
			!prefs.autoSync ||
			!isFollowingAudio
		) {
			return;
		}
		scrollToVerse(activeVerse, "follow");
	}, [view, loadingChapter, activeVerse, prefs.autoSync, isFollowingAudio]);

	const handleFollowActiveVerse = useCallback(() => {
		setIsFollowingAudio(true);
		if (activeVerse) scrollToVerse(activeVerse, "jump");
	}, [activeVerse, setIsFollowingAudio]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			const target = e.target as HTMLElement | null;
			const tag = target?.tagName;
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setPickerOpen((prev) => !prev);
				return;
			}
			if (
				pickerOpen ||
				view !== "reader" ||
				tag === "INPUT" ||
				tag === "TEXTAREA" ||
				tag === "SELECT" ||
				target?.isContentEditable ||
				(target instanceof Element && target.getAttribute("role") === "separator")
			) {
				return;
			}
			if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "h") {
				if (applySelectionHighlight()) e.preventDefault();
				return;
			}
			if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
			if (e.key === "ArrowLeft") {
				if (isPlaying) {
					e.preventDefault();
					skipBy(-10);
				} else if (prevChapterTarget) {
					navigateTo(prevChapterTarget.bookNumber, prevChapterTarget.chapter);
				}
			} else if (e.key === "ArrowRight") {
				if (isPlaying) {
					e.preventDefault();
					skipBy(10);
				} else if (nextChapterTarget) {
					navigateTo(nextChapterTarget.bookNumber, nextChapterTarget.chapter);
				}
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		pickerOpen,
		view,
		prevChapterTarget,
		nextChapterTarget,
		navigateTo,
		isPlaying,
		skipBy,
		applySelectionHighlight,
	]);

	const handleSelectVerse = useCallback(
		(verseNum: number) => {
			setSelectedVerse((prev) => (prev === verseNum ? null : verseNum));
			setLastVerse(verseNum);
			if (isPlaying) jumpToVerse(verseNum);
		},
		[isPlaying, jumpToVerse],
	);

	const handleToggleAudioRail = useCallback(() => setAudioRailOpen((prev) => !prev), []);
	const handleToggleDictionary = useCallback(() => {
		if (isDesktop) setSidebarOpen((prev) => !prev);
		else setSheetOpen((prev) => !prev);
	}, [isDesktop]);
	const handleAudioFloatingPosChange = useCallback((pos: PanelPosition | null) => {
		setAudioFloatingPos(pos);
		if (pos) setActiveFloatingPanel("audio");
	}, []);
	const handleDictFloatingPosChange = useCallback((pos: PanelPosition | null) => {
		setDictFloatingPos(pos);
		if (pos) setActiveFloatingPanel("dictionary");
	}, []);
	const handleAudioRailSizeChange = useCallback(
		(size: PanelSize) => patchPrefs({ audioRailWidth: size.width, audioRailHeight: size.height }),
		[patchPrefs],
	);
	const handleDictRailSizeChange = useCallback(
		(size: PanelSize) => patchPrefs({ dictRailWidth: size.width, dictRailHeight: size.height }),
		[patchPrefs],
	);

	useEffect(() => {
		return () => {
			if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
		};
	}, []);

	const handleSelectFootnote = useCallback(
		(footnoteId: string) => {
			setHighlightedFootnoteId(footnoteId);
			setHighlightSeq((seq) => seq + 1);
			patchPrefs({ rightRailTab: "dictionary" });
			if (isDesktop) setSidebarOpen(true);
			else setSheetOpen(true);
			if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
			highlightTimerRef.current = window.setTimeout(() => {
				highlightTimerRef.current = null;
				setHighlightedFootnoteId((cur) => (cur === footnoteId ? null : cur));
			}, 3200);
		},
		[isDesktop, patchPrefs],
	);

	const handleJumpFromFootnote = useCallback((verseNum: number) => {
		setSelectedVerse(verseNum);
		setLastVerse(verseNum);
		scrollToVerse(verseNum);
	}, []);

	const handleRetryChapter = useCallback(() => setChapterRetrySeq((seq) => seq + 1), []);

	const dictionaryOpen = isDesktop ? sidebarOpen : sheetOpen;
	const showDictionary = !loadingChapter && !chapterError;
	const audioDockedOpen =
		view === "reader" && isDesktop && audioRailOpen && audioFloatingPos === null;
	const dictDockedOpen =
		view === "reader" && isDesktop && showDictionary && sidebarOpen && dictFloatingPos === null;
	const workspaceStyle =
		isDesktop &&
		((audioDockedOpen && prefs.audioRailWidth !== null) ||
			(dictDockedOpen && prefs.dictRailWidth !== null))
			? ({
					...(audioDockedOpen && prefs.audioRailWidth !== null
						? { "--audio-rail-width": `${prefs.audioRailWidth}px` }
						: {}),
					...(dictDockedOpen && prefs.dictRailWidth !== null
						? { "--dict-rail-width": `${prefs.dictRailWidth}px` }
						: {}),
				} as CSSProperties)
			: undefined;

	const {
		data: commentaryData,
		loading: commentaryLoading,
		error: commentaryError,
		retry: retryCommentary,
	} = useChapterCommentary({
		commentaryId: prefs.commentarySource,
		usfm: currentBook.usfm,
		chapter,
		enabled: view === "reader" && dictionaryOpen && prefs.rightRailTab === "commentary",
	});

	const openPrevChapter = () =>
		prevChapterTarget && navigateTo(prevChapterTarget.bookNumber, prevChapterTarget.chapter);
	const openNextChapter = () =>
		nextChapterTarget && navigateTo(nextChapterTarget.bookNumber, nextChapterTarget.chapter);

	const renderChapterNav = (placement: "header" | "footer") => (
		<nav
			className={placement === "header" ? "chapter-nav-header" : "chapter-nav-footer"}
			aria-label={placement === "header" ? "Top chapter navigation" : "Bottom chapter navigation"}
		>
			<button
				type="button"
				className={`nav-chapter-btn ${placement === "header" ? "nav-chapter-btn-compact" : ""}`.trim()}
				disabled={!prevChapterTarget}
				onClick={openPrevChapter}
			>
				<ChevronLeft size={placement === "header" ? 15 : 16} />
				<span>Previous Chapter</span>
			</button>
			<button
				type="button"
				className={`nav-chapter-btn ${placement === "header" ? "nav-chapter-btn-compact" : ""}`.trim()}
				disabled={!nextChapterTarget}
				onClick={openNextChapter}
			>
				<span>Next Chapter</span>
				<ChevronRight size={placement === "header" ? 15 : 16} />
			</button>
		</nav>
	);

	const sharedAudioControls = {
		bookEn: currentBook.en,
		bookKo: currentBook.ko,
		chapter,
		tracks: audioTracks,
		preferredLang: audio.preferredLang,
		activeTrack: audio.activeTrack,
		isPlaying,
		isLoading: audio.isLoading,
		isLoadingTracks: loadingTracks,
		currentTime: audio.currentTime,
		duration: audio.duration,
		playbackRate: audio.playbackRate,
		errorMessage: audio.errorMessage,
		onTogglePlay: audio.togglePlay,
		onSeek: audio.seekTo,
		onSkipBy: skipBy,
		onSelectLanguage: audio.selectLanguage,
		onChangeSpeed: audio.setPlaybackRate,
	};

	const maxVerseInChapter = alignedVerses[alignedVerses.length - 1]?.verse;

	useEffect(() => {
		if (
			view !== "reader" ||
			loadingChapter ||
			loadedChapterKey !== chapterKey ||
			!maxVerseInChapter
		) {
			return;
		}
		setLastVerse((prev) => (prev > maxVerseInChapter ? maxVerseInChapter : prev));
	}, [view, loadingChapter, loadedChapterKey, chapterKey, maxVerseInChapter]);

	const handleOpenFromHome = useCallback(
		(
			targetBook: number,
			targetChapter: number,
			verse?: number,
			options?: { rightRailTab?: RightRailTab },
		) => {
			if (options?.rightRailTab) {
				patchPrefs({ rightRailTab: options.rightRailTab });
				if (isDesktop) setSidebarOpen(true);
			}
			navigateTo(targetBook, targetChapter, verse);
		},
		[isDesktop, navigateTo, patchPrefs],
	);

	const savedItemsProps = {
		favorites,
		highlights,
		savedWords,
		onOpenPassage: navigateTo,
		onRemoveFavorite: handleRemoveFavorite,
		onRemoveHighlight: handleRemoveHighlight,
		onRemoveSavedWord: handleRemoveSavedWord,
		onClearFavorites: handleClearFavorites,
		onClearHighlights: handleClearHighlights,
		onClearSavedWords: handleClearSavedWords,
	};

	const renderRightRail = (variant: "sidebar" | "sheet", onMinimize: () => void) => (
		<StudyRightRail
			activeTab={prefs.rightRailTab}
			onChangeTab={(rightRailTab) => patchPrefs({ rightRailTab })}
			variant={variant}
			onMinimize={onMinimize}
			floatingPosition={dictFloatingPos}
			onFloatingPositionChange={handleDictFloatingPosChange}
			isActiveFloating={activeFloatingPanel === "dictionary"}
			onActivateFloating={() => setActiveFloatingPanel("dictionary")}
			railSize={{ width: prefs.dictRailWidth, height: prefs.dictRailHeight }}
			onRailSizeChange={handleDictRailSizeChange}
			bookNumber={bookNumber}
			bookEn={currentBook.en}
			bookKo={currentBook.ko}
			chapter={chapter}
			footnotes={analysis.footnotes}
			grammarNotes={analysis.grammarNotes}
			highlightedFootnoteId={highlightedFootnoteId}
			highlightSeq={highlightSeq}
			wordTooltip={prefs.wordTooltip}
			savedWordIds={savedWordIds}
			onToggleSaveWord={handleToggleSaveWord}
			onToggleWordTooltip={() => patchPrefs({ wordTooltip: !prefs.wordTooltip })}
			commentarySource={prefs.commentarySource}
			commentaryData={commentaryData}
			commentaryLoading={commentaryLoading}
			commentaryError={commentaryError}
			maxVerseInChapter={maxVerseInChapter}
			selectedVerse={selectedVerse}
			onChangeCommentarySource={(commentarySource) => patchPrefs({ commentarySource })}
			onRetryCommentary={retryCommentary}
			onJumpToVerse={handleJumpFromFootnote}
		/>
	);

	return (
		<div
			className="app-shell"
			data-font-scale={prefs.fontScale}
			data-font-weight={prefs.fontWeight}
			data-en-font={prefs.enFontStyle}
			data-ko-font={prefs.koFontStyle}
		>
			<TopBar
				activeView={view}
				lastBookNumber={bookNumber}
				lastChapter={chapter}
				memorizeCount={memorizeCards.length}
				readingRibbon={readingRibbon}
				{...savedItemsProps}
				prefs={prefs}
				onGoHome={goHome}
				onJumpToRibbon={handleJumpToReadingRibbon}
				onOpenMemorize={openMemorize}
				onChangePref={patchPrefs}
				onOpenSearch={() => setPickerOpen(true)}
			/>

			{view === "home" ? (
				<HomePage
					lastBookNumber={bookNumber}
					lastChapter={chapter}
					lastVerse={lastVerse}
					commentarySource={prefs.commentarySource}
					stackOrder={prefs.stackOrder}
					studyMask={prefs.studyMask}
					lexicon={lexiconLoading ? undefined : lexicon}
					savedWordIds={savedWordIds}
					memorizeTotalCount={memorizeCards.length}
					onToggleSaveWord={handleToggleSaveWord}
					onChangeCommentarySource={(commentarySource) => patchPrefs({ commentarySource })}
					onOpenMemorize={openMemorize}
					{...savedItemsProps}
					onOpenPassage={handleOpenFromHome}
				/>
			) : view === "memorize" ? (
				<MemorizePage
					cards={memorizeCards}
					favorites={favorites}
					stackOrder={prefs.stackOrder}
					wordTooltip={prefs.wordTooltip}
					lexicon={lexicon}
					savedWordIds={savedWordIds}
					onToggleSaveWord={handleToggleSaveWord}
					onAddCard={handleAddMemorizeCard}
					onRemoveCard={handleRemoveMemorizeCard}
					onAddStarterPack={handleAddStarterPack}
					onImportBookmarks={handleImportBookmarksToDeck}
					onClearDeck={handleClearMemorizeDeck}
				/>
			) : (
				<>
					<div
						className={`reader-workspace ${isDesktop ? "desktop-layout" : ""}`.trim()}
						style={workspaceStyle}
					>
						{isDesktop && (
							<div
								className={`audio-rail-wrap ${audioRailOpen ? "expanded" : "minimized"} ${audioRailOpen && audioFloatingPos ? "is-floating-host" : ""}`.trim()}
							>
								{audioRailOpen ? (
									<AudioControlRail
										{...sharedAudioControls}
										visibleVerse={visibleVerse}
										activeVerse={activeVerse}
										autoSync={prefs.autoSync}
										isFollowingAudio={isFollowingAudio}
										floatingPosition={audioFloatingPos}
										onFloatingPositionChange={handleAudioFloatingPosChange}
										isActiveFloating={activeFloatingPanel === "audio"}
										onActivateFloating={() => setActiveFloatingPanel("audio")}
										railSize={{ width: prefs.audioRailWidth, height: prefs.audioRailHeight }}
										onRailSizeChange={handleAudioRailSizeChange}
										onToggleAutoSync={() => patchPrefs({ autoSync: !prefs.autoSync })}
										onSyncToVisibleVerse={() => jumpToVerse(visibleVerse)}
										onFollowActiveVerse={handleFollowActiveVerse}
										onMinimize={handleToggleAudioRail}
									/>
								) : (
									<button
										type="button"
										className={`rail-minimized-pill audio-minimized-pill ${isPlaying ? "playing" : ""}`.trim()}
										onClick={handleToggleAudioRail}
										aria-expanded={false}
										aria-label="Expand audio"
										title="Show audio player"
									>
										<Headphones size={14} />
										<ChevronRight size={13} />
									</button>
								)}
							</div>
						)}

						<main className="reader-main">
							<header className="chapter-header">
								<div className="chapter-kicker">
									<span>
										{currentBook.testament === "OT" ? "Old Testament" : "New Testament"} ·{" "}
										{CANONICAL_BIBLES.en.code}
									</span>
									<span lang="ko">
										{currentBook.testament === "OT" ? "구약" : "신약"} · {CANONICAL_BIBLES.ko.code}
									</span>
								</div>

								<div className="chapter-title-row">
									<div className="chapter-title-main">
										<h1 className="chapter-title-en">
											{currentBook.en} {chapter}
										</h1>
										<button
											type="button"
											className={`chapter-action-btn ${isChapterFavorited ? "active" : ""}`.trim()}
											onClick={handleToggleChapterFavorite}
											aria-pressed={isChapterFavorited}
											aria-label={
												isChapterFavorited
													? `Remove ${currentBook.en} ${chapter} from favorites`
													: `Bookmark ${currentBook.en} ${chapter}`
											}
											title={
												isChapterFavorited
													? "Remove chapter from favorites"
													: "Bookmark chapter to favorites"
											}
										>
											<Bookmark size={15} filled={isChapterFavorited} />
										</button>
										<button
											type="button"
											className={`chapter-action-btn ${copiedKey === "chapter-link" ? "active" : ""}`.trim()}
											onClick={() =>
												void copyWithFeedback(
													buildPassageShareUrl(bookNumber, chapter),
													"chapter-link",
												)
											}
											aria-label={
												copiedKey === "chapter-link"
													? `Copied link to ${currentBook.en} ${chapter}`
													: `Copy link to ${currentBook.en} ${chapter}`
											}
											title={copiedKey === "chapter-link" ? "Link copied" : "Copy chapter link"}
										>
											{copiedKey === "chapter-link" ? <Check size={14} /> : <Link2 size={14} />}
										</button>
									</div>
									<p className="chapter-title-ko" lang="ko">
										{currentBook.ko} {chapter}장
									</p>
								</div>

								{renderChapterNav("header")}

								{!isDesktop && (
									<div className="chapter-subbar">
										<button
											type="button"
											className="footnote-jump-link"
											onClick={() => {
												patchPrefs({ rightRailTab: "dictionary" });
												setSheetOpen(true);
											}}
										>
											<BookOpen size={13} />
											<span>Korean Dictionary ({analysis.footnotes.length})</span>
										</button>
										<button
											type="button"
											className="footnote-jump-link"
											onClick={() => {
												patchPrefs({ rightRailTab: "commentary" });
												setSheetOpen(true);
											}}
										>
											<BookText size={13} />
											<span>Commentary</span>
										</button>
									</div>
								)}
							</header>

							{loadingChapter || chapterError ? (
								<PanelStatus
									loading={loadingChapter}
									loadingText="Loading chapter..."
									error={chapterError}
									onRetry={handleRetryChapter}
								/>
							) : (
								<>
									{enChapterError && (
										<div className="en-load-banner" role="alert">
											<div className="en-load-banner-body">
												<div className="en-load-banner-title">English (ESV) unavailable</div>
												<p className="en-load-banner-desc">{enChapterError}</p>
											</div>
											<button
												type="button"
												className="quick-inline-chip active"
												onClick={handleRetryChapter}
											>
												Retry
											</button>
										</div>
									)}
									<section
										ref={versesListRef}
										className="verses-list"
										aria-label="Bilingual Scripture"
									>
										{alignedVerses.map((verse) => {
											const verseHighlights = chapterHighlightsByVerse.get(verse.verse);
											return (
												<VerseBlock
													key={verse.verse}
													verse={verse}
													bookNumber={bookNumber}
													chapter={chapter}
													stackOrder={prefs.stackOrder}
													studyMask={prefs.studyMask}
													isSelected={selectedVerse === verse.verse}
													isAudioActive={activeVerse === verse.verse}
													isRibbon={isReadingRibbonAt(
														readingRibbon,
														bookNumber,
														chapter,
														verse.verse,
													)}
													isFavorited={favoriteIds.has(
														makeFavoriteId(bookNumber, chapter, verse.verse),
													)}
													isInMemorize={memorizeCardIds.has(
														makeMemorizeCardId(bookNumber, chapter, verse.verse),
													)}
													isCopied={copiedKey === `verse-${verse.verse}`}
													enHighlights={verseHighlights?.en}
													koHighlights={verseHighlights?.ko}
													enUnavailable={Boolean(enChapterError)}
													hasVerseTimestamps={hasAudioTimings}
													wordTooltip={prefs.wordTooltip}
													savedWordIds={savedWordIds}
													onToggleSaveWord={handleToggleSaveWord}
													onSelectVerse={handleSelectVerse}
													onToggleRibbon={handleToggleReadingRibbon}
													onToggleFavorite={handleToggleVerseFavorite}
													onToggleMemorize={handleToggleReaderVerseMemorize}
													onCopyVerse={handleCopyVerse}
													onSelectFootnote={handleSelectFootnote}
												/>
											);
										})}
									</section>
								</>
							)}

							{renderChapterNav("footer")}

							<LegalFooter />
						</main>

						{showDictionary && isDesktop && (
							<div
								className={`dict-sidebar-wrap ${sidebarOpen ? "expanded" : "minimized"} ${sidebarOpen && dictFloatingPos ? "is-floating-host" : ""}`.trim()}
							>
								{sidebarOpen ? (
									renderRightRail("sidebar", handleToggleDictionary)
								) : (
									<button
										type="button"
										className="rail-minimized-pill dict-minimized-pill"
										onClick={handleToggleDictionary}
										aria-expanded={false}
										aria-label={
											prefs.rightRailTab === "commentary"
												? "Expand commentary"
												: "Expand dictionary"
										}
										title={
											prefs.rightRailTab === "commentary"
												? "Show commentary"
												: "Show Korean dictionary"
										}
									>
										<ChevronLeft size={13} />
										{prefs.rightRailTab === "commentary" ? (
											<BookText size={14} />
										) : (
											<BookOpen size={14} />
										)}
									</button>
								)}
							</div>
						)}
					</div>

					{!isDesktop && (
						<FloatingBottomBar
							{...sharedAudioControls}
							activeVerse={activeVerse}
							autoSync={prefs.autoSync}
							isFollowingAudio={isFollowingAudio}
							onToggleAutoSync={() => patchPrefs({ autoSync: !prefs.autoSync })}
							onFollowActiveVerse={handleFollowActiveVerse}
							hasPrev={Boolean(prevChapterTarget)}
							hasNext={Boolean(nextChapterTarget)}
							onPrevChapter={openPrevChapter}
							onNextChapter={openNextChapter}
							onOpenPicker={() => setPickerOpen(true)}
							rightRailTab={prefs.rightRailTab}
							dictionaryOpen={dictionaryOpen}
							dictionarySheet={
								showDictionary && sheetOpen ? (
									<div className="dict-sheet-wrap">
										{renderRightRail("sheet", () => setSheetOpen(false))}
									</div>
								) : undefined
							}
							onToggleDictionary={handleToggleDictionary}
						/>
					)}
				</>
			)}

			{selectionToolbar && view === "reader" && (
				<div
					className="selection-highlight-bar"
					role="toolbar"
					aria-label="Text selection actions"
					style={anchorPosStyle(selectionToolbar)}
				>
					<button
						type="button"
						className="selection-highlight-btn selection-highlight-action"
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => applySelectionHighlight()}
					>
						<Highlighter size={13} />
						<span>{selectionToolbar.alreadyHighlighted ? "Remove Highlight" : "Highlight"}</span>
						<kbd className="selection-highlight-kbd">⌘H</kbd>
					</button>
					<button
						type="button"
						className={`selection-highlight-btn selection-toolbar-copy ${copiedKey === "selection-copy" ? "copied" : ""}`.trim()}
						onMouseDown={(e) => e.preventDefault()}
						onClick={handleCopySelectionVerses}
						aria-label={
							selectionToolbar.verseEnd > selectionToolbar.verseStart
								? `Copy verses ${selectionToolbar.verseStart}–${selectionToolbar.verseEnd}`
								: `Copy verse ${selectionToolbar.verseStart}`
						}
					>
						{copiedKey === "selection-copy" ? <Check size={13} /> : <Copy size={13} />}
						<span>
							{copiedKey === "selection-copy"
								? "Copied"
								: selectionToolbar.verseEnd > selectionToolbar.verseStart
									? `Copy v.${selectionToolbar.verseStart}–${selectionToolbar.verseEnd}`
									: `Copy v.${selectionToolbar.verseStart}`}
						</span>
					</button>
					<button
						type="button"
						className={`selection-highlight-btn selection-toolbar-copy ${copiedKey === "selection-link" ? "copied" : ""}`.trim()}
						onMouseDown={(e) => e.preventDefault()}
						onClick={handleCopySelectionLink}
						aria-label={`Copy link to verse ${selectionToolbar.verseStart}`}
					>
						{copiedKey === "selection-link" ? <Check size={13} /> : <Link2 size={13} />}
						<span>{copiedKey === "selection-link" ? "Copied" : "Link"}</span>
					</button>
				</div>
			)}

			<PassagePicker
				isOpen={pickerOpen}
				currentBookNumber={bookNumber}
				currentChapter={chapter}
				currentVerse={lastVerse}
				onClose={() => setPickerOpen(false)}
				onNavigate={navigateTo}
			/>
		</div>
	);
}
