import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import type {
	AlignedVerse,
	FavoriteItem,
	HighlightItem,
	MemorizeCard,
	ReadingRibbon,
	SavedWordItem,
	SaveWordInput,
	VerseRef,
} from "../../shared/types";
import { readStoredFavorites, toggleFavoriteItem, writeStoredFavorites } from "../lib/favorites";
import {
	readStoredHighlights,
	type SelectionHighlightSpan,
	toggleHighlightSpans,
	writeStoredHighlights,
} from "../lib/highlights";
import {
	addMemorizeCard,
	addStarterPackToDeck,
	importBookmarksToDeck,
	readStoredMemorizeCards,
	removeMemorizeCard,
	toggleMemorizeCard,
	writeStoredMemorizeCards,
} from "../lib/memorize";
import type { MemorizeStarterPack } from "../lib/memorize-packs";
import {
	readStoredReadingRibbon,
	toggleReadingRibbon,
	writeStoredReadingRibbon,
} from "../lib/reading-ribbon";
import {
	readStoredSavedWords,
	removeSavedWord,
	toggleSavedWord,
	writeStoredSavedWords,
} from "../lib/saved-words";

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

interface UserLibraryContextValue {
	favorites: FavoriteItem[];
	favoriteIds: ReadonlySet<string>;
	readingRibbon: ReadingRibbon | null;
	highlights: HighlightItem[];
	savedWords: SavedWordItem[];
	savedWordIds: ReadonlySet<string>;
	memorizeCards: MemorizeCard[];
	memorizeCardIds: ReadonlySet<string>;
	toggleChapterFavorite: (bookNumber: number, chapter: number) => void;
	toggleVerseFavorite: (bookNumber: number, chapter: number, verse: AlignedVerse) => void;
	removeFavorite: (id: string) => void;
	clearFavorites: () => void;
	toggleRibbon: (bookNumber: number, chapter: number, verseNumber: number) => void;
	toggleHighlights: (
		bookNumber: number,
		chapter: number,
		spans: readonly SelectionHighlightSpan[],
		getVerseText: (verse: number, lang: "en" | "ko") => string,
	) => void;
	removeHighlight: (id: string) => void;
	clearHighlights: () => void;
	toggleSaveWord: (input: SaveWordInput) => void;
	removeSavedWord: (id: string) => void;
	clearSavedWords: () => void;
	toggleVerseMemorize: (bookNumber: number, chapter: number, verseNumber: number) => void;
	addMemorizeVerse: (input: VerseRef) => { added: boolean; card: MemorizeCard | null };
	removeMemorizeVerse: (id: string) => void;
	addStarterPack: (pack: MemorizeStarterPack) => number;
	importBookmarks: () => number;
	clearMemorizeDeck: () => void;
}

const UserLibraryContext = createContext<UserLibraryContextValue | null>(null);

export function UserLibraryProvider({ children }: { children: ReactNode }) {
	const [favorites, setFavorites] = useState<FavoriteItem[]>(() => readStoredFavorites());
	const [readingRibbon, setReadingRibbon] = useState<ReadingRibbon | null>(() =>
		readStoredReadingRibbon(),
	);
	const [highlights, setHighlights] = useState<HighlightItem[]>(() => readStoredHighlights());
	const [savedWords, setSavedWords] = useState<SavedWordItem[]>(() => readStoredSavedWords());
	const [memorizeCards, setMemorizeCards] = useState<MemorizeCard[]>(() =>
		readStoredMemorizeCards(),
	);

	useSyncOnChange(favorites, writeStoredFavorites);
	useSyncOnChange(readingRibbon, writeStoredReadingRibbon);
	useSyncOnChange(highlights, writeStoredHighlights);
	useSyncOnChange(savedWords, writeStoredSavedWords);
	useSyncOnChange(memorizeCards, writeStoredMemorizeCards);

	const favoriteIds = useMemo(() => new Set(favorites.map((item) => item.id)), [favorites]);
	const savedWordIds = useMemo(() => new Set(savedWords.map((item) => item.id)), [savedWords]);
	const memorizeCardIds = useMemo(
		() => new Set(memorizeCards.map((card) => card.id)),
		[memorizeCards],
	);

	const toggleChapterFavorite = useCallback((bookNumber: number, chapter: number) => {
		setFavorites((prev) => toggleFavoriteItem(prev, { bookNumber, chapter }));
	}, []);
	const toggleVerseFavorite = useCallback(
		(bookNumber: number, chapter: number, verse: AlignedVerse) => {
			setFavorites((prev) =>
				toggleFavoriteItem(prev, { bookNumber, chapter, verse: verse.verse, koText: verse.koText }),
			);
		},
		[],
	);
	const removeFavorite = useCallback((id: string) => {
		setFavorites((prev) => prev.filter((item) => item.id !== id));
	}, []);
	const clearFavorites = useCallback(() => setFavorites([]), []);

	const toggleRibbon = useCallback((bookNumber: number, chapter: number, verse: number) => {
		setReadingRibbon((prev) => toggleReadingRibbon(prev, { bookNumber, chapter, verse }));
	}, []);

	const toggleHighlights = useCallback(
		(
			bookNumber: number,
			chapter: number,
			spans: readonly SelectionHighlightSpan[],
			getVerseText: (verse: number, lang: "en" | "ko") => string,
		) => {
			setHighlights(
				(prev) => toggleHighlightSpans(prev, bookNumber, chapter, spans, getVerseText).next,
			);
		},
		[],
	);
	const removeHighlight = useCallback((id: string) => {
		setHighlights((prev) => prev.filter((item) => item.id !== id));
	}, []);
	const clearHighlights = useCallback(() => setHighlights([]), []);

	const toggleSaveWord = useCallback((input: SaveWordInput) => {
		setSavedWords((prev) => toggleSavedWord(prev, input).items);
	}, []);
	const removeSavedWordById = useCallback((id: string) => {
		setSavedWords((prev) => removeSavedWord(prev, id));
	}, []);
	const clearSavedWords = useCallback(() => setSavedWords([]), []);

	const toggleVerseMemorize = useCallback(
		(bookNumber: number, chapter: number, verseStart: number) => {
			setMemorizeCards(
				(prev) => toggleMemorizeCard(prev, { bookNumber, chapter, verseStart }).cards,
			);
		},
		[],
	);
	const addMemorizeVerse = useCallback(
		(input: VerseRef) => {
			const result = addMemorizeCard(memorizeCards, input);
			setMemorizeCards(result.cards);
			return { added: result.added, card: result.card };
		},
		[memorizeCards],
	);
	const removeMemorizeVerse = useCallback((id: string) => {
		setMemorizeCards((prev) => removeMemorizeCard(prev, id));
	}, []);
	const addStarterPack = useCallback(
		(pack: MemorizeStarterPack) => {
			const result = addStarterPackToDeck(memorizeCards, pack);
			setMemorizeCards(result.cards);
			return result.addedCount;
		},
		[memorizeCards],
	);
	const importBookmarks = useCallback(() => {
		const result = importBookmarksToDeck(memorizeCards, favorites);
		setMemorizeCards(result.cards);
		return result.addedCount;
	}, [memorizeCards, favorites]);
	const clearMemorizeDeck = useCallback(() => setMemorizeCards([]), []);

	const value = useMemo<UserLibraryContextValue>(
		() => ({
			favorites,
			favoriteIds,
			readingRibbon,
			highlights,
			savedWords,
			savedWordIds,
			memorizeCards,
			memorizeCardIds,
			toggleChapterFavorite,
			toggleVerseFavorite,
			removeFavorite,
			clearFavorites,
			toggleRibbon,
			toggleHighlights,
			removeHighlight,
			clearHighlights,
			toggleSaveWord,
			removeSavedWord: removeSavedWordById,
			clearSavedWords,
			toggleVerseMemorize,
			addMemorizeVerse,
			removeMemorizeVerse,
			addStarterPack,
			importBookmarks,
			clearMemorizeDeck,
		}),
		[
			favorites,
			favoriteIds,
			readingRibbon,
			highlights,
			savedWords,
			savedWordIds,
			memorizeCards,
			memorizeCardIds,
			toggleChapterFavorite,
			toggleVerseFavorite,
			removeFavorite,
			clearFavorites,
			toggleRibbon,
			toggleHighlights,
			removeHighlight,
			clearHighlights,
			toggleSaveWord,
			removeSavedWordById,
			clearSavedWords,
			toggleVerseMemorize,
			addMemorizeVerse,
			removeMemorizeVerse,
			addStarterPack,
			importBookmarks,
			clearMemorizeDeck,
		],
	);

	return <UserLibraryContext.Provider value={value}>{children}</UserLibraryContext.Provider>;
}

export function useUserLibrary(): UserLibraryContextValue {
	const ctx = useContext(UserLibraryContext);
	if (!ctx) throw new Error("useUserLibrary must be used within UserLibraryProvider");
	return ctx;
}
