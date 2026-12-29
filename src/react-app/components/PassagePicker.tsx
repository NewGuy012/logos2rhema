import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { filterBooks, getBookByNumber } from "../../shared/books";
import type { Testament } from "../../shared/types";
import { useDismissListeners } from "../hooks/usePopover";
import {
	BookChapterGrid,
	formatBrowseDrilldownHeading,
	submitPassageQuery,
	TestamentTabs,
	useBookChapterVerseSelection,
} from "./BookChapterBrowser";
import { ArrowLeft, X } from "./Icons";

interface PassagePickerProps {
	isOpen: boolean;
	currentBookNumber: number;
	currentChapter: number;
	currentVerse?: number;
	onClose: () => void;
	onNavigate: (bookNumber: number, chapter: number, verse?: number) => void;
}

export function PassagePicker({
	isOpen,
	currentBookNumber,
	currentChapter,
	currentVerse,
	onClose,
	onNavigate,
}: PassagePickerProps) {
	const [query, setQuery] = useState("");
	const [testament, setTestament] = useState<Testament>("OT");
	const {
		selectedBook: activeBook,
		selectedChapter: activeChapter,
		canBackToChapters,
		selectBook,
		selectChapter,
		stepBack,
		reset,
	} = useBookChapterVerseSelection();
	const inputRef = useRef<HTMLInputElement | null>(null);
	const panelRef = useRef<HTMLDivElement | null>(null);
	const modalBodyRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!isOpen) return;
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const book = getBookByNumber(currentBookNumber);
		setTestament(book?.testament ?? "OT");
		reset();
		setQuery("");
		const rafId = requestAnimationFrame(() => inputRef.current?.focus());
		return () => {
			cancelAnimationFrame(rafId);
			if (previousFocus?.isConnected) previousFocus.focus();
		};
	}, [isOpen, currentBookNumber, reset]);

	useEffect(() => {
		if (modalBodyRef.current) modalBodyRef.current.scrollTop = 0;
	}, [activeBook, activeChapter]);

	useDismissListeners(isOpen, { onDismiss: onClose });

	const filteredBooks = useMemo(() => filterBooks(query, testament), [query, testament]);

	if (!isOpen) return null;

	const openPassage = (bookNum: number, chap: number, verse?: number) => {
		onNavigate(bookNum, chap, verse);
		onClose();
	};

	const handleSubmitReference = (e: FormEvent) => {
		e.preventDefault();
		submitPassageQuery(
			query,
			filteredBooks.length === 1 ? filteredBooks[0] : undefined,
			openPassage,
			selectBook,
		);
	};

	const drilldownHeading = activeBook
		? formatBrowseDrilldownHeading(activeBook, activeChapter)
		: null;
	const backLabel = canBackToChapters ? "Back to chapters" : "Back to books";

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				tabIndex={-1}
				className="modal-dismiss-layer"
				onClick={onClose}
				aria-label="Close passage picker"
			/>
			<div
				ref={panelRef}
				className="modal-panel"
				role="dialog"
				aria-modal="true"
				aria-label="Select Bible passage"
				onKeyDown={(e) => {
					if (e.key !== "Tab" || !panelRef.current) return;
					const focusable = Array.from(
						panelRef.current.querySelectorAll<HTMLElement>(
							'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
						),
					);
					if (focusable.length === 0) return;
					const first = focusable[0];
					const last = focusable[focusable.length - 1];
					if (e.shiftKey && document.activeElement === first) {
						e.preventDefault();
						last.focus();
					} else if (!e.shiftKey && document.activeElement === last) {
						e.preventDefault();
						first.focus();
					}
				}}
			>
				<div className="modal-header">
					<form className="modal-search-row" onSubmit={handleSubmitReference}>
						{activeBook && (
							<button
								type="button"
								className="icon-btn"
								onClick={stepBack}
								aria-label={backLabel}
								title={backLabel}
							>
								<ArrowLeft size={16} />
							</button>
						)}
						<input
							ref={inputRef}
							type="search"
							className="modal-search-input"
							aria-label="Search books or Bible references"
							placeholder="Go to passage (e.g. John 3:16, 요 3:16, 시 23, Rom 8)..."
							value={query}
							onChange={(e) => {
								setQuery(e.target.value);
								if (activeBook) reset();
							}}
						/>
						<button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
							<X size={18} />
						</button>
					</form>

					{!activeBook && !query.trim() && (
						<TestamentTabs testament={testament} onChange={setTestament} />
					)}
				</div>

				<div className="modal-body" ref={modalBodyRef}>
					{drilldownHeading && (
						<p className="popover-title picker-book-title">
							{drilldownHeading.title} · {drilldownHeading.stepLabel}
						</p>
					)}
					<BookChapterGrid
						books={filteredBooks}
						selectedBook={activeBook}
						selectedChapter={activeChapter}
						currentBookNumber={currentBookNumber}
						currentChapter={currentChapter}
						currentVerse={currentVerse}
						onSelectBook={selectBook}
						onSelectChapter={selectChapter}
						onSelectVerse={openPassage}
					/>
				</div>
			</div>
		</div>
	);
}
