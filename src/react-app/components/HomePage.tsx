import {
	type FormEvent,
	Fragment,
	type ReactNode,
	type Ref,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { filterBooks, getBookOrDefault } from "../../shared/books";
import { DEFAULT_COMMENTARY_ID } from "../../shared/commentaries";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type { CommentaryId, LexiconMap, RightRailTab, SaveWordInput } from "../../shared/types";
import {
	BookChapterGrid,
	formatBrowseDrilldownHeading,
	GenresBrowser,
	submitPassageQuery,
	useBookChapterVerseSelection,
} from "./BookChapterBrowser";
import { FavoritesList, type SavedItemsProps } from "./FavoritesList";
import { HomeAudioBrowser } from "./HomeAudioBrowser";
import { HomeCommentaryBrowser } from "./HomeCommentaryBrowser";
import { HomeDictionaryBrowser } from "./HomeDictionaryBrowser";
import {
	ArrowLeft,
	ArrowRight,
	BookOpen,
	ChevronDown,
	ChevronRight,
	Headphones,
	Layers,
	Search,
} from "./Icons";
import { LegalFooter } from "./LegalFooter";
import { SegmentedControl, type SegmentedOption } from "./RailShared";
import type { StackOrder, StudyMaskMode } from "./VerseBlock";
import { VerseOfTheDayCard } from "./VerseOfTheDayCard";

interface HomePageProps extends SavedItemsProps {
	lastBookNumber: number;
	lastChapter: number;
	lastVerse?: number;
	commentarySource?: CommentaryId;
	stackOrder?: StackOrder;
	studyMask?: StudyMaskMode;
	lexicon?: LexiconMap;
	savedWordIds?: ReadonlySet<string>;
	memorizeTotalCount?: number;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	onChangeCommentarySource?: (source: CommentaryId) => void;
	onOpenMemorize?: () => void;
	onOpenPassage: (
		bookNumber: number,
		chapter: number,
		verse?: number,
		options?: { rightRailTab?: RightRailTab },
	) => void;
}

type BrowseSection = "scripture" | "genres" | "audio" | "dictionary" | "commentary";

const BROWSE_SECTIONS: ReadonlyArray<SegmentedOption<BrowseSection>> = (
	[
		["scripture", "Scripture"],
		["genres", "Genres"],
		["audio", "Audio"],
		["dictionary", "Dictionary"],
		["commentary", "Commentary"],
	] as const
).map(([id, label]) => ({
	value: id,
	label,
	id: `home-browse-tab-${id}`,
	controls: `home-browse-panel-${id}`,
}));

function HomeDisclosureSection({
	label,
	badgeCount,
	isOpen,
	onToggle,
	sectionRef,
	sectionClassName,
	panelClassName,
	children,
}: {
	label: string;
	badgeCount?: number;
	isOpen: boolean;
	onToggle: () => void;
	sectionRef?: Ref<HTMLElement>;
	sectionClassName: string;
	panelClassName: string;
	children: ReactNode;
}) {
	const panelId = useId();
	return (
		<section ref={sectionRef} className={`home-section ${sectionClassName}`} aria-label={label}>
			<h2 className="home-section-title">
				<button
					type="button"
					className="home-disclosure-btn"
					aria-expanded={isOpen}
					aria-controls={isOpen ? panelId : undefined}
					onClick={onToggle}
				>
					<span className="home-disclosure-label">
						<span>{label}</span>
						{badgeCount !== undefined && badgeCount > 0 && (
							<span className="home-disclosure-count">{badgeCount}</span>
						)}
					</span>
					<span className="home-disclosure-icon" aria-hidden="true">
						{isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
					</span>
				</button>
			</h2>

			{isOpen && (
				<div id={panelId} className={panelClassName}>
					{children}
				</div>
			)}
		</section>
	);
}

export function HomePage({
	lastBookNumber,
	lastChapter,
	lastVerse = 1,
	favorites = [],
	highlights = [],
	savedWords = [],
	commentarySource,
	stackOrder = "en-first",
	studyMask = "none",
	lexicon,
	savedWordIds,
	memorizeTotalCount = 0,
	onToggleSaveWord,
	onChangeCommentarySource,
	onOpenMemorize,
	onOpenPassage,
	onRemoveFavorite,
	onRemoveHighlight,
	onRemoveSavedWord,
	onClearFavorites,
	onClearHighlights,
	onClearSavedWords,
}: HomePageProps) {
	const [query, setQuery] = useState("");
	const {
		selectedBook,
		selectedChapter,
		canBackToChapters,
		selectBook,
		selectChapter,
		stepBack,
		reset: resetBrowseSelection,
	} = useBookChapterVerseSelection();
	const [studyOpen, setStudyOpen] = useState(false);
	const [browseOpen, setBrowseOpen] = useState(false);
	const [browseSection, setBrowseSection] = useState<BrowseSection>("scripture");
	const browseSectionRef = useRef<HTMLElement | null>(null);
	const [localCommentarySource, setLocalCommentarySource] =
		useState<CommentaryId>(DEFAULT_COMMENTARY_ID);
	const [favoritesOpen, setFavoritesOpen] = useState(false);

	const activeCommentarySource = commentarySource ?? localCommentarySource;
	const handleChangeCommentarySource = onChangeCommentarySource ?? setLocalCommentarySource;

	const lastBook = useMemo(() => getBookOrDefault(lastBookNumber), [lastBookNumber]);

	const { otBooks, ntBooks, matchedBookNumbers, totalMatches } = useMemo(() => {
		const matches = filterBooks(query);
		return {
			otBooks: matches.filter((b) => b.testament === "OT"),
			ntBooks: matches.filter((b) => b.testament === "NT"),
			matchedBookNumbers: new Set(matches.map((b) => b.number)),
			totalMatches: matches.length,
		};
	}, [query]);

	const handleSearchSubmit = (e: FormEvent) => {
		e.preventDefault();
		submitPassageQuery(
			query,
			totalMatches === 1 ? (otBooks[0] ?? ntBooks[0]) : undefined,
			onOpenPassage,
			selectBook,
		);
	};

	const isBookDrilldown =
		selectedBook !== null && (browseSection === "scripture" || browseSection === "genres");
	// Scroll before paint so shrinking the tall book grid does not strand the user below the chapters.
	useLayoutEffect(() => {
		if (!isBookDrilldown) return;
		browseSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
	}, [isBookDrilldown, selectedBook, selectedChapter]);
	const drilldownHeading = selectedBook
		? formatBrowseDrilldownHeading(selectedBook, selectedChapter)
		: null;

	return (
		<main className="home-container">
			<section className="home-hero">
				<h1 className="home-title">Logos2Rhema</h1>
				<div className="home-kicker">
					<span className="home-sync-pill">
						<Headphones size={12} />
						<span>Audio Available</span>
					</span>
				</div>
				<VerseOfTheDayCard
					stackOrder={stackOrder}
					studyMask={studyMask}
					onOpenPassage={onOpenPassage}
				/>
				<div className="home-features">
					<h2 className="home-section-title">Features</h2>
					<ul className="home-subtitle">
						<li>
							Read {CANONICAL_BIBLES.en.code} and {CANONICAL_BIBLES.ko.code} side-by-side
						</li>
						<li>Hover any Korean word for instant dictionary and grammar notes</li>
						<li>Listen along verse by verse &amp; save Scripture to memorize with audio</li>
					</ul>
				</div>
			</section>

			<section
				className="home-section home-continue-section"
				aria-label="Continue Where You Left Off"
			>
				<div className="home-continue-card">
					<div className="home-continue-meta">
						<p className="home-continue-subtitle">Continue Where You Left Off</p>
						<h2 className="home-continue-ref">
							{lastBook.en} {lastChapter}:{lastVerse}{" "}
							<span className="home-continue-ko" lang="ko">
								· {lastBook.ko} {lastChapter}장 {lastVerse}절
							</span>
						</h2>
					</div>
					<button
						type="button"
						className="home-continue-btn"
						onClick={() =>
							onOpenPassage(lastBook.number, lastChapter, lastVerse > 1 ? lastVerse : undefined)
						}
					>
						<BookOpen size={15} />
						<span>Continue</span>
						<ArrowRight size={15} />
					</button>
				</div>
			</section>

			<HomeDisclosureSection
				label="Browse"
				isOpen={browseOpen}
				onToggle={() => setBrowseOpen((prev) => !prev)}
				sectionRef={browseSectionRef}
				sectionClassName="home-browse-section"
				panelClassName="home-browse-content"
			>
				<div className="home-browser-header">
					{isBookDrilldown && drilldownHeading ? (
						<>
							<h3 className="home-drilldown-title">
								<span>{drilldownHeading.title}</span>{" "}
								<span className="home-drilldown-step">· {drilldownHeading.stepLabel}</span>
							</h3>
							<button
								type="button"
								className="icon-btn"
								onClick={stepBack}
								aria-label={canBackToChapters ? "Back to chapters" : "Back to all books"}
							>
								<ArrowLeft size={14} />
								<span>{canBackToChapters ? "Chapters" : "All Books"}</span>
							</button>
						</>
					) : (
						<>
							<SegmentedControl
								value={browseSection}
								options={BROWSE_SECTIONS}
								onChange={(next) => {
									resetBrowseSelection();
									setBrowseSection(next);
								}}
								className="home-grouping-toggle"
								role="tablist"
								ariaLabel="Browse sections"
							/>
							<p className="home-shortcut-hint">
								<span>Quick jump</span>
								<kbd className="shortcut-kbd">⌘K</kbd>
								<span aria-hidden="true">/</span>
								<kbd className="shortcut-kbd">Ctrl+K</kbd>
							</p>
						</>
					)}
				</div>

				<div
					id={isBookDrilldown ? undefined : `home-browse-panel-${browseSection}`}
					role={isBookDrilldown ? undefined : "tabpanel"}
					aria-labelledby={isBookDrilldown ? undefined : `home-browse-tab-${browseSection}`}
					className="home-browse-panel"
				>
					{browseSection === "audio" ? (
						<HomeAudioBrowser
							initialBookNumber={lastBook.number}
							initialChapter={lastChapter}
							onOpenPassage={onOpenPassage}
						/>
					) : browseSection === "commentary" ? (
						<HomeCommentaryBrowser
							initialBookNumber={lastBook.number}
							initialChapter={lastChapter}
							source={activeCommentarySource}
							onChangeSource={handleChangeCommentarySource}
							onOpenPassage={onOpenPassage}
						/>
					) : browseSection === "dictionary" ? (
						<HomeDictionaryBrowser
							initialBookNumber={lastBook.number}
							initialChapter={lastChapter}
							lexicon={lexicon}
							savedWordIds={savedWordIds}
							onToggleSaveWord={onToggleSaveWord}
							onOpenPassage={onOpenPassage}
						/>
					) : (
						<>
							<form className="home-search-form" onSubmit={handleSearchSubmit}>
								<Search size={16} className="home-search-icon" />
								<input
									type="search"
									className="home-search-input"
									placeholder="Go to passage (e.g. John 3:16, 요 3:16, 시 23, Ruth 4)..."
									value={query}
									onChange={(e) => {
										setQuery(e.target.value);
										if (selectedBook) resetBrowseSelection();
									}}
									aria-label="Go to Bible passage"
								/>
								<button type="submit" className="home-search-submit">
									Go to
								</button>
							</form>

							{isBookDrilldown ? (
								<BookChapterGrid
									books={[]}
									selectedBook={selectedBook}
									selectedChapter={selectedChapter}
									currentBookNumber={lastBook.number}
									currentChapter={lastChapter}
									currentVerse={lastVerse}
									showChapterCount={true}
									onSelectBook={selectBook}
									onSelectChapter={selectChapter}
									onSelectVerse={onOpenPassage}
								/>
							) : browseSection === "genres" ? (
								<GenresBrowser
									currentBookNumber={lastBook.number}
									allowedBookNumbers={query.trim() ? matchedBookNumbers : undefined}
									onSelectBook={selectBook}
								/>
							) : (
								<div className="home-testaments">
									{[
										{ labelEn: "Old Testament", labelKo: "구약", books: otBooks },
										{ labelEn: "New Testament", labelKo: "신약", books: ntBooks },
									].map((col, idx) => (
										<Fragment key={col.labelEn}>
											{idx > 0 && <div className="home-testament-divider" aria-hidden="true" />}
											<div className="home-testament-col">
												<h3 className="home-testament-heading">
													<span>{col.labelEn}</span>
													<span className="home-testament-ko" lang="ko">
														{col.labelKo} ({col.books.length})
													</span>
												</h3>
												<BookChapterGrid
													books={col.books}
													selectedBook={null}
													currentBookNumber={lastBook.number}
													currentChapter={lastChapter}
													currentVerse={lastVerse}
													showChapterCount={true}
													onSelectBook={selectBook}
													onSelectChapter={selectChapter}
													onSelectVerse={onOpenPassage}
												/>
											</div>
										</Fragment>
									))}
								</div>
							)}
						</>
					)}
				</div>
			</HomeDisclosureSection>

			<HomeDisclosureSection
				label="Favorites"
				badgeCount={favorites.length + highlights.length + savedWords.length}
				isOpen={favoritesOpen}
				onToggle={() => setFavoritesOpen((prev) => !prev)}
				sectionClassName="home-favorites-section"
				panelClassName="home-favorites-panel"
			>
				<FavoritesList
					favorites={favorites}
					highlights={highlights}
					savedWords={savedWords}
					onSelectFavorite={onOpenPassage}
					onRemoveFavorite={onRemoveFavorite}
					onRemoveHighlight={onRemoveHighlight}
					onRemoveSavedWord={onRemoveSavedWord}
					onClearFavorites={onClearFavorites}
					onClearHighlights={onClearHighlights}
					onClearSavedWords={onClearSavedWords}
				/>
			</HomeDisclosureSection>

			{onOpenMemorize && (
				<HomeDisclosureSection
					label="Memorize"
					badgeCount={memorizeTotalCount > 0 ? memorizeTotalCount : undefined}
					isOpen={studyOpen}
					onToggle={() => setStudyOpen((prev) => !prev)}
					sectionClassName="home-study-section"
					panelClassName="home-study-panel"
				>
					<div className="home-continue-card home-memorize-card">
						<div className="home-continue-meta">
							<p className="home-continue-subtitle">
								Scripture Memorization{" "}
								<span className="home-continue-subtitle-ko" lang="ko">
									· 말씀 암송
								</span>
							</p>
							<h3 className="home-continue-ref">
								{memorizeTotalCount > 0
									? `${memorizeTotalCount} saved ${memorizeTotalCount === 1 ? "verse" : "verses"}`
									: "Saved Verses"}
							</h3>
						</div>
						<button type="button" className="home-continue-btn" onClick={onOpenMemorize}>
							<Layers size={15} />
							<span>Open</span>
							<ArrowRight size={15} />
						</button>
					</div>
				</HomeDisclosureSection>
			)}

			<section className="home-section home-about-section" aria-label="About Logos2Rhema">
				<h2 className="home-section-title">About</h2>
				<p className="home-about-copy">
					Logos2Rhema was built first and foremost to give glory to God, strengthen Bible and
					language literacy, and bring the Word from the head to the heart, hence Logos to Rhema.
				</p>
				<figure className="home-about-motto" aria-label="Psalm 1:2">
					<blockquote className="home-about-motto-quote">
						“but his delight is in the law of the Lord, and on his law he meditates day and night.”
					</blockquote>
					<figcaption className="home-about-motto-ref">
						<span className="home-about-motto-dash" aria-hidden="true">
							—
						</span>
						<span>Psalm 1:2</span>
					</figcaption>
				</figure>
			</section>

			<LegalFooter className="copyright-footer home-legal-footer" />
		</main>
	);
}
