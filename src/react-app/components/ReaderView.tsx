import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { hasVerseTimings } from "../../shared/audio-timings";
import { getAdjacentChapter, getBookOrDefault } from "../../shared/books";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type {
	AlignedVerse,
	HighlightItem,
	TranslationLanguage,
	VerseEntry,
} from "../../shared/types";
import { usePreferences } from "../context/PreferencesContext";
import { useUserLibrary } from "../context/UserLibraryContext";
import { useAsyncResource, useLexicon } from "../hooks/useAsyncResource";
import { useChapterCommentary } from "../hooks/useChapterCommentary";
import { useCopyFeedback } from "../hooks/useCopyFeedback";
import type { PanelPosition, PanelSize } from "../hooks/useFloatingResizablePanel";
import { useChapterAudioTracks, useHumanAudio } from "../hooks/useHumanAudio";
import { useKoreanNlp } from "../hooks/useKoreanNlp";
import { useIsDesktopLayout } from "../hooks/useMediaQuery";
import { anchorPosStyle, computeAnchorPos } from "../hooks/usePopover";
import { useVisibleVerse } from "../hooks/useVisibleVerse";
import { alignChapterVerses, loadTranslationChapter } from "../lib/bible-loader";
import { buildPassageShareUrl, formatBilingualCopyText } from "../lib/copy";
import { makeFavoriteId } from "../lib/favorites";
import {
	areSpansHighlighted,
	extractVerseSelectionSpans,
	getVerseTextForLang,
} from "../lib/highlights";
import { makeMemorizeCardId } from "../lib/memorize";
import { isReadingRibbonAt } from "../lib/reading-ribbon";
import { scrollToVerse } from "../lib/scroll";
import { AudioControlRail } from "./AudioControlRail";
import { FloatingBottomBar } from "./FloatingBottomBar";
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
} from "./Icons";
import { LegalFooter } from "./LegalFooter";
import { StudyRightRail } from "./StudyRightRail";
import { HIGHLIGHT_SHORTCUT_LABEL, PanelStatus } from "./UiPrimitives";
import { VerseBlock } from "./VerseBlock";

const EMPTY_VERSES: VerseEntry[] = [];
const SCROLL_FOLLOW_IGNORED_SELECTOR =
	".dict-sidebar-wrap, .audio-rail-wrap, .dict-sheet-wrap, .popover-card, .modal-backdrop, .modal-panel, .verse-ref-menu, .speed-menu";

interface ReaderViewProps {
	bookNumber: number;
	chapter: number;
	routeVerse?: number;
	pickerOpen: boolean;
	onOpenPicker: () => void;
	onNavigate: (bookNumber: number, chapter: number, verse?: number) => void;
}

export function ReaderView({
	bookNumber,
	chapter,
	routeVerse,
	pickerOpen,
	onOpenPicker,
	onNavigate,
}: ReaderViewProps) {
	const { prefs, patchPrefs, setLastLocation } = usePreferences();
	const {
		favoriteIds,
		readingRibbon,
		highlights,
		savedWordIds,
		memorizeCardIds,
		toggleChapterFavorite,
		toggleVerseFavorite,
		toggleRibbon,
		toggleHighlights,
		toggleSaveWord,
		toggleVerseMemorize,
	} = useUserLibrary();
	const isDesktop = useIsDesktopLayout();
	const { lexicon } = useLexicon(true);
	const { nlp } = useKoreanNlp(true);

	const currentBook = useMemo(() => getBookOrDefault(bookNumber), [bookNumber]);
	const prevChapterTarget = useMemo(
		() => getAdjacentChapter(bookNumber, chapter, -1),
		[bookNumber, chapter],
	);
	const nextChapterTarget = useMemo(
		() => getAdjacentChapter(bookNumber, chapter, 1),
		[bookNumber, chapter],
	);
	const chapterKey = `${bookNumber}:${chapter}`;

	const koRes = useAsyncResource<VerseEntry[]>(
		`ko:${chapterKey}`,
		(signal) => loadTranslationChapter(CANONICAL_BIBLES.ko.id, bookNumber, chapter, signal),
		EMPTY_VERSES,
		"Could not load Korean text.",
	);
	const enRes = useAsyncResource<VerseEntry[]>(
		`en:${chapterKey}`,
		(signal) => loadTranslationChapter(CANONICAL_BIBLES.en.id, bookNumber, chapter, signal),
		EMPTY_VERSES,
		"Could not load English (ESV) text.",
	);

	// Render KRV immediately once available; block only while KRV is pending (or if KRV failed and ESV is pending).
	const loadingChapter = koRes.loading || (Boolean(koRes.error) && enRes.loading);
	const chapterError =
		!koRes.loading && !enRes.loading && koRes.error && enRes.error
			? (koRes.error ?? enRes.error)
			: null;
	const enChapterError = !enRes.loading && enRes.error && !koRes.error ? enRes.error : null;

	const [audioRailOpen, setAudioRailOpen] = useState(true);
	const [sidebarOpen, setSidebarOpen] = useState(true);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [audioFloatingPos, setAudioFloatingPos] = useState<PanelPosition | null>(null);
	const [dictFloatingPos, setDictFloatingPos] = useState<PanelPosition | null>(null);
	const [activeFloatingPanel, setActiveFloatingPanel] = useState<"audio" | "dictionary" | null>(
		null,
	);
	const [selectedVerse, setSelectedVerse] = useState<number | null>(routeVerse ?? null);
	const [pendingScrollVerse, setPendingScrollVerse] = useState<number | null>(routeVerse ?? null);
	const [highlightedFootnoteId, setHighlightedFootnoteId] = useState<string | null>(null);
	const [highlightSeq, setHighlightSeq] = useState(0);
	const highlightTimerRef = useRef<number | null>(null);
	const workspaceRef = useRef<HTMLDivElement | null>(null);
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

	useEffect(() => {
		setSelectedVerse(routeVerse ?? null);
		setPendingScrollVerse(routeVerse ?? null);
		setHighlightedFootnoteId(null);
		setSelectionToolbar(null);
		setSheetOpen(false);
		resetCopied();
	}, [bookNumber, chapter, routeVerse, resetCopied]);

	const { aligned: alignedVerses, analysis } = useMemo(
		() => alignChapterVerses(enRes.data, koRes.data, lexicon, true, nlp?.analyzeKoreanChapter),
		[enRes.data, koRes.data, lexicon, nlp],
	);

	const verseNumbers = useMemo(() => alignedVerses.map((v) => v.verse), [alignedVerses]);
	const { visibleVerse } = useVisibleVerse({
		enabled: !loadingChapter && verseNumbers.length > 0,
		verseNumbers,
		resetKey: `${currentBook.usfm}:${chapter}`,
	});

	const prevVisibleVerseRef = useRef(visibleVerse);
	useEffect(() => {
		if (loadingChapter || verseNumbers.length === 0) {
			prevVisibleVerseRef.current = visibleVerse;
			return;
		}
		if (visibleVerse !== prevVisibleVerseRef.current) {
			prevVisibleVerseRef.current = visibleVerse;
			if (pendingScrollVerse === null) {
				setLastLocation({ bookNumber, chapter, verse: visibleVerse });
			}
		}
	}, [
		loadingChapter,
		verseNumbers.length,
		visibleVerse,
		pendingScrollVerse,
		bookNumber,
		chapter,
		setLastLocation,
	]);

	useEffect(() => {
		setLastLocation({ bookNumber, chapter, verse: routeVerse ?? 1 });
	}, [bookNumber, chapter, routeVerse, setLastLocation]);

	useEffect(() => {
		if (!pendingScrollVerse || loadingChapter) return;
		scrollToVerse(pendingScrollVerse);
		setPendingScrollVerse(null);
	}, [pendingScrollVerse, loadingChapter]);

	const maxVerseInChapter = alignedVerses[alignedVerses.length - 1]?.verse;
	const clampedChapterRef = useRef<string | null>(null);
	useEffect(() => {
		if (loadingChapter || !maxVerseInChapter || clampedChapterRef.current === chapterKey) return;
		clampedChapterRef.current = chapterKey;
		setLastLocation({
			bookNumber,
			chapter,
			verse: Math.min(maxVerseInChapter, Math.max(1, routeVerse ?? 1)),
		});
	}, [
		loadingChapter,
		chapterKey,
		maxVerseInChapter,
		bookNumber,
		chapter,
		routeVerse,
		setLastLocation,
	]);

	const {
		tracks: audioTracks,
		loadingTracks,
		trackError,
		retryTracks,
	} = useChapterAudioTracks(currentBook.usfm, chapter, true, prefs.audioLang);

	const handleChapterEnded = useCallback(() => {
		if (!nextChapterTarget) return false;
		onNavigate(nextChapterTarget.bookNumber, nextChapterTarget.chapter);
		return true;
	}, [nextChapterTarget, onNavigate]);

	const handleAudioLangChange = useCallback(
		(audioLang: TranslationLanguage) => patchPrefs({ audioLang }),
		[patchPrefs],
	);
	const handlePlaybackRateChange = useCallback(
		(playbackRate: number) => patchPrefs({ playbackRate }),
		[patchPrefs],
	);

	const audio = useHumanAudio({
		tracks: audioTracks,
		chapterKey: `${currentBook.usfm}:${chapter}`,
		isLoadingTracks: loadingTracks,
		preferredLang: prefs.audioLang,
		onPreferredLangChange: handleAudioLangChange,
		playbackRate: prefs.playbackRate,
		onPlaybackRateChange: handlePlaybackRateChange,
		visibleVerse,
		autoSync: prefs.autoSync,
		isolateTime: true,
		onChapterEnded: handleChapterEnded,
	});
	const { isPlaying, activeVerse, isFollowingAudio, skipBy, jumpToVerse, setIsFollowingAudio } =
		audio;
	const hasAudioTimings = hasVerseTimings(audio.activeTrack?.verseTimings);

	useEffect(() => {
		if (!isPlaying || !prefs.autoSync || !hasAudioTimings || !isFollowingAudio) {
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
	}, [isPlaying, prefs.autoSync, hasAudioTimings, isFollowingAudio, setIsFollowingAudio]);

	useEffect(() => {
		if (activeVerse) setLastLocation({ bookNumber, chapter, verse: activeVerse });
	}, [activeVerse, bookNumber, chapter, setLastLocation]);

	useEffect(() => {
		if (loadingChapter || !activeVerse || !prefs.autoSync || !isFollowingAudio) return;
		scrollToVerse(activeVerse, "follow");
	}, [loadingChapter, activeVerse, prefs.autoSync, isFollowingAudio]);

	const handleFollowActiveVerse = useCallback(() => {
		setIsFollowingAudio(true);
		if (activeVerse) scrollToVerse(activeVerse, "jump");
	}, [activeVerse, setIsFollowingAudio]);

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
		if (loadingChapter || !versesListRef.current) return false;
		const selection = typeof window !== "undefined" ? window.getSelection() : null;
		const spans = extractVerseSelectionSpans(selection, versesListRef.current);
		if (spans.length === 0) return false;
		toggleHighlights(bookNumber, chapter, spans, (v, lang) => {
			const verse = alignedVerseMap.get(v);
			return verse ? getVerseTextForLang(verse, lang) : "";
		});
		selection?.removeAllRanges?.();
		setSelectionToolbar(null);
		return true;
	}, [loadingChapter, bookNumber, chapter, alignedVerseMap, toggleHighlights]);

	const syncSelectionToolbar = useCallback(() => {
		if (loadingChapter || !versesListRef.current) {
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
	}, [loadingChapter, highlights, bookNumber, chapter]);

	useEffect(() => {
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
	}, [syncSelectionToolbar]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (pickerOpen) return;
			const target = e.target as HTMLElement | null;
			const tag = target?.tagName;
			if (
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
					onNavigate(prevChapterTarget.bookNumber, prevChapterTarget.chapter);
				}
			} else if (e.key === "ArrowRight") {
				if (isPlaying) {
					e.preventDefault();
					skipBy(10);
				} else if (nextChapterTarget) {
					onNavigate(nextChapterTarget.bookNumber, nextChapterTarget.chapter);
				}
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		pickerOpen,
		prevChapterTarget,
		nextChapterTarget,
		onNavigate,
		isPlaying,
		skipBy,
		applySelectionHighlight,
	]);

	const handleSelectVerse = useCallback(
		(verseNum: number) => {
			setSelectedVerse((prev) => (prev === verseNum ? null : verseNum));
			setLastLocation({ bookNumber, chapter, verse: verseNum });
			if (isPlaying) jumpToVerse(verseNum);
		},
		[isPlaying, jumpToVerse, bookNumber, chapter, setLastLocation],
	);

	const handleToggleChapterFavorite = useCallback(
		() => toggleChapterFavorite(bookNumber, chapter),
		[toggleChapterFavorite, bookNumber, chapter],
	);
	const handleToggleVerseFavorite = useCallback(
		(verse: AlignedVerse) => toggleVerseFavorite(bookNumber, chapter, verse),
		[toggleVerseFavorite, bookNumber, chapter],
	);
	const handleToggleRibbon = useCallback(
		(verse: AlignedVerse) => toggleRibbon(bookNumber, chapter, verse.verse),
		[toggleRibbon, bookNumber, chapter],
	);
	const handleToggleMemorize = useCallback(
		(verse: AlignedVerse) => toggleVerseMemorize(bookNumber, chapter, verse.verse),
		[toggleVerseMemorize, bookNumber, chapter],
	);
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

	const handleJumpFromFootnote = useCallback(
		(verseNum: number) => {
			setSelectedVerse(verseNum);
			setLastLocation({ bookNumber, chapter, verse: verseNum });
			scrollToVerse(verseNum);
		},
		[bookNumber, chapter, setLastLocation],
	);

	const handleRetryChapter = useCallback(() => {
		if (koRes.error) koRes.retry();
		if (enRes.error) enRes.retry();
	}, [koRes, enRes]);

	const dictionaryOpen = isDesktop ? sidebarOpen : sheetOpen;
	const showDictionary = !loadingChapter && !chapterError;
	const isChapterFavorited = favoriteIds.has(makeFavoriteId(bookNumber, chapter));
	const audioDockedOpen = isDesktop && audioRailOpen && audioFloatingPos === null;
	const dictDockedOpen = isDesktop && showDictionary && sidebarOpen && dictFloatingPos === null;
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
		enabled: dictionaryOpen && prefs.rightRailTab === "commentary",
	});

	const openPrevChapter = () =>
		prevChapterTarget && onNavigate(prevChapterTarget.bookNumber, prevChapterTarget.chapter);
	const openNextChapter = () =>
		nextChapterTarget && onNavigate(nextChapterTarget.bookNumber, nextChapterTarget.chapter);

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
		trackError,
		onRetryTracks: retryTracks,
		timeStore: audio.timeStore,
		playbackRate: audio.playbackRate,
		errorMessage: audio.errorMessage,
		onTogglePlay: audio.togglePlay,
		onSeek: audio.seekTo,
		onSkipBy: skipBy,
		onSelectLanguage: audio.selectLanguage,
		onChangeSpeed: audio.setPlaybackRate,
	};

	const renderRightRail = (variant: "sidebar" | "sheet", onMinimize: () => void) => (
		<StudyRightRail
			workspaceRef={workspaceRef}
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
			onToggleSaveWord={toggleSaveWord}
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
		<>
			<div
				ref={workspaceRef}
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
								workspaceRef={workspaceRef}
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
										void copyWithFeedback(buildPassageShareUrl(bookNumber, chapter), "chapter-link")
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
							<section ref={versesListRef} className="verses-list" aria-label="Bilingual Scripture">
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
											isRibbon={isReadingRibbonAt(readingRibbon, bookNumber, chapter, verse.verse)}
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
											isAudioPlaying={isPlaying}
											wordTooltip={prefs.wordTooltip}
											savedWordIds={savedWordIds}
											onToggleSaveWord={toggleSaveWord}
											onSelectVerse={handleSelectVerse}
											onToggleRibbon={handleToggleRibbon}
											onToggleFavorite={handleToggleVerseFavorite}
											onToggleMemorize={handleToggleMemorize}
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
									prefs.rightRailTab === "commentary" ? "Expand commentary" : "Expand dictionary"
								}
								title={
									prefs.rightRailTab === "commentary" ? "Show commentary" : "Show Korean dictionary"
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
					onOpenPicker={onOpenPicker}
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

			{selectionToolbar && (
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
						<kbd className="selection-highlight-kbd">{HIGHLIGHT_SHORTCUT_LABEL}</kbd>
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
		</>
	);
}
