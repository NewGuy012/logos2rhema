import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { FootnoteVocabEntry, KrvGrammarNote, SaveWordInput } from "../../shared/types";
import { useKoreanSpeech } from "../hooks/useKoreanSpeech";
import { anchorPosStyle, useAnchoredPopover } from "../hooks/usePopover";
import { scrollChildIntoContainer } from "../lib/scroll";
import { ChevronDown, MessageSquareText } from "./Icons";
import { Disclosure, PanelSearchInput } from "./UiPrimitives";
import { filterVocabEntries, GrammarRuleCard, VocabEntryBody } from "./VocabShared";

interface VerseRefSelectProps {
	lemma: string;
	verses: number[];
	isOpen: boolean;
	onToggle: () => void;
	onClose: () => void;
	onJumpToVerse: (verseNumber: number) => void;
}

function VerseRefSelect({
	lemma,
	verses,
	isOpen,
	onToggle,
	onClose,
	onJumpToVerse,
}: VerseRefSelectProps) {
	const { triggerRef, menuRef, pos, updatePosition } = useAnchoredPopover(isOpen, {
		minSpace: 160,
		halfWidth: 108,
		gap: 6,
		onDismiss: () => {
			const hadFocus = Boolean(menuRef.current?.contains(document.activeElement));
			onClose();
			if (hadFocus) triggerRef.current?.focus();
		},
		onScroll: true,
		onResize: true,
	});

	useEffect(() => {
		if (!isOpen) return;
		menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
	}, [isOpen, menuRef]);

	if (verses.length === 0) return null;

	if (verses.length === 1) {
		return (
			<button
				type="button"
				className="verse-ref-chip"
				onClick={() => onJumpToVerse(verses[0])}
				title={`Go to verse ${verses[0]}`}
			>
				v.{verses[0]}
			</button>
		);
	}

	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				className={`verse-ref-chip verse-ref-select ${isOpen ? "active" : ""}`.trim()}
				onClick={() => {
					if (!isOpen) updatePosition();
					onToggle();
				}}
				aria-haspopup="menu"
				aria-expanded={isOpen}
				aria-label={`${lemma} verses: v.${verses[0]} and ${verses.length - 1} more`}
				title={`Appears in ${verses.length} verses`}
			>
				<span>v.{verses[0]}</span>
				<span className="verse-ref-more">+{verses.length - 1}</span>
				<ChevronDown size={10} className="verse-ref-caret" />
			</button>

			{isOpen &&
				pos &&
				typeof document !== "undefined" &&
				createPortal(
					<div
						ref={menuRef}
						role="menu"
						aria-label={`${lemma} verse occurrences`}
						className="verse-ref-menu"
						style={anchorPosStyle(pos)}
						onKeyDown={(e) => {
							const items = Array.from(
								menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
							);
							if (items.length === 0) return;
							const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
							let nextIdx = -1;
							if (e.key === "ArrowDown" || e.key === "ArrowRight")
								nextIdx = (curIdx + 1) % items.length;
							else if (e.key === "ArrowUp" || e.key === "ArrowLeft")
								nextIdx = (curIdx - 1 + items.length) % items.length;
							else if (e.key === "Home") nextIdx = 0;
							else if (e.key === "End") nextIdx = items.length - 1;
							if (nextIdx >= 0) {
								e.preventDefault();
								items[nextIdx]?.focus();
							}
						}}
					>
						<div className="verse-ref-menu-title">{verses.length} verses</div>
						<div className="verse-ref-menu-grid" data-cols={Math.min(verses.length, 4)}>
							{verses.map((v) => (
								<button
									key={v}
									type="button"
									role="menuitem"
									className="verse-ref-menu-item"
									onClick={() => {
										onJumpToVerse(v);
										onClose();
										triggerRef.current?.focus();
									}}
									title={`Go to verse ${v}`}
								>
									v.{v}
								</button>
							))}
						</div>
					</div>,
					document.body,
				)}
		</>
	);
}

interface FootnotesGuideProps {
	bookNumber?: number;
	bookEn: string;
	chapter: number;
	footnotes: FootnoteVocabEntry[];
	grammarNotes: KrvGrammarNote[];
	highlightedFootnoteId: string | null;
	highlightSeq?: number;
	wordTooltip?: boolean;
	savedWordIds?: ReadonlySet<string>;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	onToggleWordTooltip?: () => void;
	onJumpToVerse: (verseNumber: number) => void;
}

export function FootnotesGuide({
	bookNumber,
	bookEn,
	chapter,
	footnotes,
	grammarNotes,
	highlightedFootnoteId,
	highlightSeq = 0,
	wordTooltip = true,
	savedWordIds,
	onToggleSaveWord,
	onToggleWordTooltip,
	onJumpToVerse,
}: FootnotesGuideProps) {
	const [query, setQuery] = useState("");
	const [grammarOpen, setGrammarOpen] = useState(false);
	const [wordsOpen, setWordsOpen] = useState(false);
	const [openVerseId, setOpenVerseId] = useState<string | null>(null);
	const scrollContainerRef = useRef<HTMLDivElement | null>(null);
	const closeVerseMenu = useCallback(() => setOpenVerseId(null), []);
	const {
		speakingKey: speakingId,
		speechErrorKey: speechErrorId,
		speak: handleSpeak,
		clearSpeechError,
	} = useKoreanSpeech<string>();

	useEffect(() => {
		setQuery("");
	}, [bookEn, chapter]);

	useEffect(() => {
		clearSpeechError();
	}, [bookEn, chapter, wordsOpen, clearSpeechError]);

	useEffect(() => {
		setOpenVerseId(null);
	}, [bookEn, chapter, wordsOpen, query, footnotes]);

	useEffect(() => {
		if (!highlightedFootnoteId) return;
		setWordsOpen(true);
		setQuery((prev) => (prev ? "" : prev));
	}, [highlightedFootnoteId, highlightSeq]);

	// Scroll inside the dictionary container so the Scripture column stays put.
	useEffect(() => {
		if (!highlightedFootnoteId || !wordsOpen) return;
		scrollChildIntoContainer(scrollContainerRef.current, "data-footnote-id", highlightedFootnoteId);
	}, [highlightedFootnoteId, highlightSeq, query, wordsOpen, footnotes]);

	const visibleEntries = useMemo(() => filterVocabEntries(footnotes, query), [footnotes, query]);

	const hasGrammarSection = grammarNotes.length > 0 && !query.trim();

	return (
		<>
			<div className="dict-panel-controls">
				<PanelSearchInput
					value={query}
					onChange={(next) => {
						setQuery(next);
						if (next.trim()) setWordsOpen(true);
					}}
					placeholder="Search"
					ariaLabel="Filter vocabulary footnotes"
					clearAriaLabel="Clear search"
				/>

				{onToggleWordTooltip && (
					<div className="rail-section-head">
						<span className="rail-section-label">Word Tooltips</span>
						<button
							type="button"
							role="switch"
							aria-checked={wordTooltip}
							aria-label="Toggle word translation tooltips"
							className={`rail-sync-toggle ${wordTooltip ? "active" : ""}`.trim()}
							onClick={onToggleWordTooltip}
							title={
								wordTooltip
									? "Turn off automatic word translation tooltips"
									: "Turn on automatic word translation tooltips"
							}
						>
							<MessageSquareText size={10} />
							<span>{wordTooltip ? "On" : "Off"}</span>
						</button>
					</div>
				)}
			</div>

			<div
				className={`dict-panel-scroll ${wordsOpen && grammarOpen && hasGrammarSection ? "both-open" : ""}`.trim()}
			>
				<Disclosure
					label={<span>Words ({visibleEntries.length})</span>}
					ariaLabel="Words"
					open={wordsOpen}
					onToggle={() => setWordsOpen((prev) => !prev)}
				>
					<div className="vocab-list" ref={scrollContainerRef}>
						{visibleEntries.length === 0 ? (
							<div className="vocab-row">
								<span className="vocab-forms">No matching vocabulary entries in this chapter.</span>
							</div>
						) : (
							visibleEntries.map((entry) => (
								<div
									key={entry.id}
									id={entry.id}
									data-footnote-id={entry.id}
									className={`vocab-row ${highlightedFootnoteId === entry.id ? "highlighted" : ""}`}
								>
									<div className="vocab-main">
										<VocabEntryBody
											lemma={entry.lemma}
											hanja={entry.hanja}
											pos={entry.pos}
											gloss={entry.gloss}
											surfaceForms={entry.surfaceForms}
											grammarNote={entry.grammarNote}
											isSpeaking={speakingId === entry.id}
											hasSpeechError={speechErrorId === entry.id}
											onSpeak={() => handleSpeak(entry.lemma, entry.id)}
											savedWordIds={savedWordIds}
											onToggleSaveWord={onToggleSaveWord}
											saveVerseRef={{ bookNumber, chapter, verse: entry.verses[0] }}
											metaSuffix={
												<VerseRefSelect
													lemma={entry.lemma}
													verses={entry.verses}
													isOpen={openVerseId === entry.id}
													onToggle={() =>
														setOpenVerseId((prev) => (prev === entry.id ? null : entry.id))
													}
													onClose={closeVerseMenu}
													onJumpToVerse={onJumpToVerse}
												/>
											}
										/>
									</div>
								</div>
							))
						)}
					</div>
				</Disclosure>

				{hasGrammarSection && (
					<Disclosure
						label={<span>Grammar ({grammarNotes.length})</span>}
						ariaLabel="Grammar Notes"
						open={grammarOpen}
						onToggle={() => setGrammarOpen((prev) => !prev)}
					>
						<div className="grammar-cards">
							{grammarNotes.map((note) => (
								<GrammarRuleCard
									key={note.id}
									pattern={note.pattern}
									modernText={`Modern: ${note.modern} · e.g. ${note.examples.join(", ")}`}
									explanation={note.explanation}
								/>
							))}
						</div>
					</Disclosure>
				)}
			</div>
		</>
	);
}
