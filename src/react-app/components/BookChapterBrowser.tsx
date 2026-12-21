import { useCallback, useState } from "react";

import {
	BIBLE_GENRES,
	getBookByNumber,
	getChapterVerseCount,
	parsePassageReference,
} from "../../shared/books";
import type { BookMeta, Testament } from "../../shared/types";

export function useBookChapterVerseSelection() {
	const [selectedBook, setSelectedBook] = useState<BookMeta | null>(null);
	const [selectedChapter, setSelectedChapter] = useState<number | null>(null);

	const selectBook = useCallback((book: BookMeta) => {
		setSelectedBook(book);
		setSelectedChapter(book.chapters === 1 ? 1 : null);
	}, []);

	const selectChapter = useCallback((chapter: number) => {
		setSelectedChapter(chapter);
	}, []);

	const stepBack = useCallback(() => {
		if (selectedChapter !== null && selectedBook && selectedBook.chapters > 1) {
			setSelectedChapter(null);
		} else {
			setSelectedBook(null);
			setSelectedChapter(null);
		}
	}, [selectedBook, selectedChapter]);

	const reset = useCallback(() => {
		setSelectedBook(null);
		setSelectedChapter(null);
	}, []);

	const canBackToChapters =
		selectedChapter !== null && Boolean(selectedBook && selectedBook.chapters > 1);

	return {
		selectedBook,
		selectedChapter,
		canBackToChapters,
		selectBook,
		selectChapter,
		stepBack,
		reset,
	};
}

export function formatBrowseDrilldownHeading(
	book: BookMeta,
	chapter: number | null,
): { title: string; stepLabel: string } {
	if (chapter !== null) {
		return {
			title: `${book.en} ${chapter} · ${book.ko} ${chapter}장`,
			stepLabel: "Select verse",
		};
	}
	return {
		title: `${book.en} · ${book.ko}`,
		stepLabel: "Select chapter",
	};
}

export function submitPassageQuery(
	query: string,
	singleCandidate: BookMeta | undefined,
	onOpenPassage: (bookNumber: number, chapter: number, verse?: number) => void,
	onSelectBook: (book: BookMeta) => void,
): void {
	const parsed = parsePassageReference(query);
	if (parsed) {
		onOpenPassage(parsed.bookNumber, parsed.chapter, parsed.verse);
	} else if (singleCandidate) {
		onSelectBook(singleCandidate);
	}
}

export function TestamentTabs({
	testament,
	onChange,
}: {
	testament: Testament;
	onChange: (next: Testament) => void;
}) {
	const tabs: ReadonlyArray<{ id: Testament; label: string }> = [
		{ id: "OT", label: "Old Testament · 구약 (39)" },
		{ id: "NT", label: "New Testament · 신약 (27)" },
	];
	return (
		<div className="filter-tabs" role="tablist" aria-label="Testament">
			{tabs.map((tab) => (
				<button
					key={tab.id}
					type="button"
					role="tab"
					aria-selected={testament === tab.id}
					className={`filter-tab ${testament === tab.id ? "active" : ""}`}
					onClick={() => onChange(tab.id)}
				>
					{tab.label}
				</button>
			))}
		</div>
	);
}

export function BookChapterGrid({
	books,
	selectedBook,
	selectedChapter = null,
	currentBookNumber,
	currentChapter,
	currentVerse,
	showChapterCount = false,
	onSelectBook,
	onSelectChapter,
	onSelectVerse,
}: {
	books: readonly BookMeta[];
	selectedBook: BookMeta | null;
	selectedChapter?: number | null;
	currentBookNumber: number;
	currentChapter: number;
	currentVerse?: number;
	showChapterCount?: boolean;
	onSelectBook: (book: BookMeta) => void;
	onSelectChapter: (chapter: number) => void;
	onSelectVerse: (bookNumber: number, chapter: number, verse: number) => void;
}) {
	if (selectedBook && selectedChapter !== null) {
		const verseCount = getChapterVerseCount(selectedBook, selectedChapter);
		return (
			<div className="chapters-grid" aria-label="Select verse">
				{Array.from({ length: verseCount }, (_, i) => i + 1).map((verse) => (
					<button
						key={verse}
						type="button"
						className={`chapter-cell ${
							selectedBook.number === currentBookNumber &&
							selectedChapter === currentChapter &&
							verse === currentVerse
								? "current"
								: ""
						}`}
						onClick={() => onSelectVerse(selectedBook.number, selectedChapter, verse)}
					>
						{verse}
					</button>
				))}
			</div>
		);
	}

	if (selectedBook) {
		return (
			<div className="chapters-grid" aria-label="Select chapter">
				{Array.from({ length: selectedBook.chapters }, (_, i) => i + 1).map((ch) => (
					<button
						key={ch}
						type="button"
						className={`chapter-cell ${
							selectedBook.number === currentBookNumber && ch === currentChapter ? "current" : ""
						}`}
						onClick={() => onSelectChapter(ch)}
					>
						{ch}
					</button>
				))}
			</div>
		);
	}

	if (books.length === 0) {
		return <p className="home-testament-empty">No matching books</p>;
	}

	return (
		<div className="books-grid-vertical">
			{books.map((book) => (
				<button
					key={book.usfm}
					type="button"
					className={`book-cell ${book.number === currentBookNumber ? "current" : ""}`}
					onClick={() => onSelectBook(book)}
				>
					<span className="book-cell-en">{book.en}</span>
					<span className="book-cell-ko" lang="ko">
						{showChapterCount ? `${book.ko} · ${book.chapters}ch` : book.ko}
					</span>
				</button>
			))}
		</div>
	);
}

export function GenresBrowser({
	currentBookNumber,
	allowedBookNumbers,
	onSelectBook,
}: {
	currentBookNumber: number;
	allowedBookNumbers?: ReadonlySet<number>;
	onSelectBook: (book: BookMeta) => void;
}) {
	const visibleGenres = BIBLE_GENRES.map((genre) => ({
		genre,
		books: genre.bookNumbers
			.map((num) => getBookByNumber(num))
			.filter((b): b is BookMeta =>
				Boolean(b && (!allowedBookNumbers || allowedBookNumbers.has(b.number))),
			),
	})).filter((entry) => entry.books.length > 0);

	if (visibleGenres.length === 0) {
		return <p className="home-testament-empty">No matching books</p>;
	}

	return (
		<div className="home-genres-list">
			{visibleGenres.map(({ genre, books }) => (
				<div key={genre.id} className="home-genre-card">
					<div className="home-genre-head">
						<div className="home-genre-title">
							<span className="home-genre-name">{genre.nameEn}</span>
							<span className="home-genre-ko" lang="ko">
								{genre.nameKo}
							</span>
						</div>
						<span className="home-genre-meta">
							{genre.testament} · {books.length}
						</span>
					</div>
					<div className="home-genre-books">
						{books.map((book) => (
							<button
								key={book.usfm}
								type="button"
								className={`home-genre-chip ${book.number === currentBookNumber ? "current" : ""}`}
								onClick={() => onSelectBook(book)}
								title={`${book.en} · ${book.ko} (${book.chapters}ch)`}
							>
								<span>{book.en}</span>
								<span className="home-genre-chip-ko" lang="ko">
									{book.ko}
								</span>
							</button>
						))}
					</div>
				</div>
			))}
		</div>
	);
}
