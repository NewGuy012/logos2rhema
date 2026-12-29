import { type FormEvent, Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";

import { filterBooks, getBookOrDefault } from "../../shared/books";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type { RightRailTab } from "../../shared/types";
import { usePreferences } from "../context/PreferencesContext";
import { useUserLibrary } from "../context/UserLibraryContext";
import { preferredScrollBehavior } from "../lib/scroll";
import {
	BookChapterGrid,
	formatBrowseDrilldownHeading,
	GenresBrowser,
	submitPassageQuery,
	useBookChapterVerseSelection,
} from "./BookChapterBrowser";
import { FavoritesList } from "./FavoritesList";
import { HomeAudioBrowser } from "./HomeAudioBrowser";
import { HomeCommentaryBrowser } from "./HomeCommentaryBrowser";
import { HomeDictionaryBrowser } from "./HomeDictionaryBrowser";
import { ArrowLeft, ArrowRight, BookOpen, Headphones, Layers, Search } from "./Icons";
import { LegalFooter } from "./LegalFooter";
import { Disclosure, SegmentedControl, type SegmentedOption } from "./UiPrimitives";
import { VerseOfTheDayCard } from "./VerseOfTheDayCard";

interface HomePageProps {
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

function disclosureLabel(label: string, badgeCount?: number) {
	return (
		<span className="home-disclosure-label">
			<span>{label}</span>
			{badgeCount !== undefined && badgeCount > 0 && (
				<span className="home-disclosure-count">{badgeCount}</span>
			)}
		</span>
	);
}

export function HomePage({ onOpenMemorize, onOpenPassage }: HomePageProps) {
	const { prefs, lastLocation, patchPrefs } = usePreferences();
	const { favorites, highlights, savedWords, memorizeCards } = useUserLibrary();
	const { bookNumber: lastBookNumber, chapter: lastChapter, verse: lastVerse } = lastLocation;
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
	const [favoritesOpen, setFavoritesOpen] = useState(false);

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
		browseSectionRef.current?.scrollIntoView?.({
			behavior: preferredScrollBehavior(),
			block: "start",
		});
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
					stackOrder={prefs.stackOrder}
					studyMask={prefs.studyMask}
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

			<Disclosure
				label={disclosureLabel("Browse")}
				ariaLabel="Browse"
				open={browseOpen}
				onToggle={() => setBrowseOpen((prev) => !prev)}
				sectionRef={browseSectionRef}
				containerClassName="home-section home-browse-section"
				buttonClassName="home-disclosure-btn"
				panelClassName="home-browse-content"
				headingLevel="h2"
				iconSize={18}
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
							source={prefs.commentarySource}
							onChangeSource={(commentarySource) => patchPrefs({ commentarySource })}
							onOpenPassage={onOpenPassage}
						/>
					) : browseSection === "dictionary" ? (
						<HomeDictionaryBrowser
							initialBookNumber={lastBook.number}
							initialChapter={lastChapter}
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
			</Disclosure>

			<Disclosure
				label={disclosureLabel(
					"Favorites",
					favorites.length + highlights.length + savedWords.length,
				)}
				ariaLabel="Favorites"
				open={favoritesOpen}
				onToggle={() => setFavoritesOpen((prev) => !prev)}
				containerClassName="home-section home-favorites-section"
				buttonClassName="home-disclosure-btn"
				panelClassName="home-favorites-panel"
				headingLevel="h2"
				iconSize={18}
			>
				<FavoritesList onSelectFavorite={onOpenPassage} />
			</Disclosure>

			{onOpenMemorize && (
				<Disclosure
					label={disclosureLabel(
						"Memorize",
						memorizeCards.length > 0 ? memorizeCards.length : undefined,
					)}
					ariaLabel="Memorize"
					open={studyOpen}
					onToggle={() => setStudyOpen((prev) => !prev)}
					containerClassName="home-section home-study-section"
					buttonClassName="home-disclosure-btn"
					panelClassName="home-study-panel"
					headingLevel="h2"
					iconSize={18}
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
								{memorizeCards.length > 0
									? `${memorizeCards.length} saved ${memorizeCards.length === 1 ? "verse" : "verses"}`
									: "Saved Verses"}
							</h3>
						</div>
						<button type="button" className="home-continue-btn" onClick={onOpenMemorize}>
							<Layers size={15} />
							<span>Open</span>
							<ArrowRight size={15} />
						</button>
					</div>
				</Disclosure>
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
