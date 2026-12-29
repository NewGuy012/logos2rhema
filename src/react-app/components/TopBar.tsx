import { useCallback, useMemo, useRef, useState } from "react";

import { CANONICAL_BIBLES } from "../../shared/translations";
import { usePreferences } from "../context/PreferencesContext";
import { useUserLibrary } from "../context/UserLibraryContext";
import { useDismissListeners } from "../hooks/usePopover";
import { FONT_SCALES } from "../lib/preferences";
import { formatReadingRibbonLabel } from "../lib/reading-ribbon";
import { FavoritesList } from "./FavoritesList";
import {
	Bible,
	Bookmark,
	BookOpen,
	ChevronDown,
	Home,
	Layers,
	Moon,
	Ribbon,
	Settings,
	Sun,
} from "./Icons";
import { SegmentedControl, type SegmentedOption } from "./UiPrimitives";

interface TopBarProps {
	activeView?: "home" | "reader" | "memorize";
	lastBookNumber?: number;
	lastChapter?: number;
	onGoHome: () => void;
	onJumpToRibbon?: () => void;
	onOpenMemorize?: () => void;
	onOpenPassage?: (bookNumber: number, chapter: number, verse?: number) => void;
	onOpenSearch: () => void;
}

const FONT_SCALE_LABELS = ["S", "M", "L", "XL"] as const;
const FONT_SCALE_OPTIONS = FONT_SCALES.map((value, idx) => ({
	label: FONT_SCALE_LABELS[idx] ?? String(value),
	value,
}));

type OpenPopover = "favorites" | "display" | null;

function SegmentedSetting<T extends string | number>({
	title,
	value,
	options,
	onChange,
	groupAriaLabel = title,
}: {
	title: string;
	value: T;
	options: ReadonlyArray<SegmentedOption<T>>;
	onChange: (val: T) => void;
	groupAriaLabel?: string;
}) {
	return (
		<div className="settings-group">
			<p className="popover-title">{title}</p>
			<SegmentedControl
				value={value}
				options={options}
				onChange={onChange}
				ariaLabel={groupAriaLabel}
			/>
		</div>
	);
}

export function TopBar({
	activeView,
	lastBookNumber = 1,
	lastChapter = 1,
	onGoHome,
	onJumpToRibbon,
	onOpenMemorize,
	onOpenPassage,
	onOpenSearch,
}: TopBarProps) {
	const { prefs, patchPrefs } = usePreferences();
	const { favorites, highlights, savedWords, memorizeCards, readingRibbon } = useUserLibrary();
	const resolvedView = activeView ?? "reader";
	const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
	const navRef = useRef<HTMLElement | null>(null);
	const favTriggerRef = useRef<HTMLButtonElement | null>(null);
	const displayTriggerRef = useRef<HTMLButtonElement | null>(null);
	const isDark = prefs.theme === "dark";

	const ribbonLabel = useMemo(
		() => (readingRibbon ? formatReadingRibbonLabel(readingRibbon) : null),
		[readingRibbon],
	);
	const isViewingRibbonChapter =
		resolvedView === "reader" &&
		Boolean(
			readingRibbon &&
			readingRibbon.bookNumber === lastBookNumber &&
			readingRibbon.chapter === lastChapter,
		);

	const closePopovers = useCallback((restoreFocus = false) => {
		setOpenPopover((prev) => {
			if (restoreFocus && prev === "favorites") favTriggerRef.current?.focus();
			if (restoreFocus && prev === "display") displayTriggerRef.current?.focus();
			return null;
		});
	}, []);

	const handleToggleTheme = () => {
		closePopovers();
		patchPrefs({ theme: isDark ? prefs.lightTheme : "dark" });
	};

	const togglePopover = (target: Exclude<OpenPopover, null>) => {
		setOpenPopover((prev) => (prev === target ? null : target));
	};

	const dismissFromEscapeOrOutside = useCallback(() => {
		closePopovers(Boolean(navRef.current?.contains(document.activeElement)));
	}, [closePopovers]);

	useDismissListeners(Boolean(openPopover), {
		refs: [navRef],
		onDismiss: dismissFromEscapeOrOutside,
	});

	const savedCount = favorites.length + highlights.length + savedWords.length;

	return (
		<header className="top-bar" ref={navRef}>
			<div className="top-bar-inner">
				<div className="brand-group">
					<a
						href="#/"
						className="brand-mark"
						aria-label="Logos2Rhema Home"
						title="Return to Logos2Rhema Home"
						onClick={(e) => {
							e.preventDefault();
							closePopovers();
							onGoHome();
						}}
					>
						<Bible size={17} className="brand-icon" />
						<span>Logos2Rhema</span>
					</a>

					<nav className="top-nav" aria-label="Quick navigation">
						<button
							type="button"
							className={`icon-btn ${resolvedView === "home" ? "active" : ""}`.trim()}
							onClick={() => {
								closePopovers();
								onGoHome();
							}}
							aria-current={resolvedView === "home" ? "page" : undefined}
							title="Go to Home page"
						>
							<Home size={15} />
							<span className="top-nav-label">Home</span>
						</button>

						<button
							type="button"
							className={`icon-btn ${resolvedView === "reader" ? "active" : ""}`.trim()}
							onClick={() => {
								closePopovers();
								onOpenSearch();
							}}
							aria-current={resolvedView === "reader" ? "page" : undefined}
							aria-haspopup="dialog"
							aria-keyshortcuts="Meta+K Control+K"
							title="Browse Scripture (Cmd/Ctrl+K)"
						>
							<BookOpen size={15} />
							<span className="top-nav-label">Read</span>
						</button>

						<div className="popover-anchor">
							<button
								ref={favTriggerRef}
								type="button"
								className={`icon-btn ${openPopover === "favorites" ? "active" : ""}`}
								onClick={() => togglePopover("favorites")}
								aria-expanded={openPopover === "favorites"}
								aria-haspopup="dialog"
								title="Open favorites"
							>
								<Bookmark size={15} filled={savedCount > 0} />
								<span className="top-nav-label">Favorites</span>
								{savedCount > 0 && <span className="top-nav-count">{savedCount}</span>}
								<ChevronDown size={13} className="top-nav-caret" />
							</button>

							{openPopover === "favorites" && (
								<div
									role="dialog"
									aria-label="Favorites"
									className="popover-card top-nav-popover top-favorites-popover"
								>
									<p className="popover-title">Favorites</p>
									<div className="top-nav-popover-body">
										<FavoritesList
											compact={true}
											onSelectFavorite={(book, ch, verse) => {
												closePopovers();
												onOpenPassage?.(book, ch, verse);
											}}
										/>
									</div>
								</div>
							)}
						</div>

						<button
							type="button"
							className={`icon-btn ${resolvedView === "memorize" ? "active" : ""}`.trim()}
							onClick={() => {
								closePopovers();
								onOpenMemorize?.();
							}}
							aria-current={resolvedView === "memorize" ? "page" : undefined}
							title="Open Memorize verses"
						>
							<Layers size={15} />
							<span className="top-nav-label">Memorize</span>
							{memorizeCards.length > 0 && (
								<span className="top-nav-count">{memorizeCards.length}</span>
							)}
						</button>

						{readingRibbon && ribbonLabel && (
							<button
								type="button"
								className={`icon-btn top-ribbon-btn ${isViewingRibbonChapter ? "active" : ""}`.trim()}
								onClick={() => {
									closePopovers();
									onJumpToRibbon?.();
								}}
								aria-label={`Jump to Reading Ribbon: ${ribbonLabel.refEn}`}
								title={`Reading Ribbon · ${ribbonLabel.refEn} · ${ribbonLabel.refKo}`}
							>
								<Ribbon size={14} filled={true} />
								<span className="top-ribbon-ref">{ribbonLabel.shortEn}</span>
							</button>
						)}
					</nav>
				</div>

				<div className="top-controls">
					<span
						className="translation-badge"
						aria-label="Canonical language editions"
						title={`${CANONICAL_BIBLES.en.nativeName} · ${CANONICAL_BIBLES.ko.nativeName}`}
					>
						{CANONICAL_BIBLES.en.code} / {CANONICAL_BIBLES.ko.code}
					</span>

					<div className="popover-anchor">
						<button
							ref={displayTriggerRef}
							type="button"
							className={`icon-btn appearance-btn ${openPopover === "display" ? "active" : ""}`}
							onClick={() => togglePopover("display")}
							aria-expanded={openPopover === "display"}
							aria-haspopup="dialog"
							aria-label="Reader appearance settings"
							title="Reader appearance settings"
						>
							<Settings size={16} />
						</button>

						{openPopover === "display" && (
							<div
								role="dialog"
								aria-label="Reader appearance settings"
								className="popover-card settings-popover"
							>
								<SegmentedSetting
									title="Theme"
									value={prefs.theme}
									onChange={(theme) => patchPrefs({ theme })}
									options={[
										{ label: "Paper", value: "paper" },
										{ label: "Sepia", value: "sepia" },
										{ label: "Dark", value: "dark" },
									]}
								/>
								<SegmentedSetting
									title="Text Size"
									value={prefs.fontScale}
									onChange={(fontScale) => patchPrefs({ fontScale })}
									options={FONT_SCALE_OPTIONS}
								/>
								<SegmentedSetting
									title="Text Weight"
									value={prefs.fontWeight}
									onChange={(fontWeight) => patchPrefs({ fontWeight })}
									options={[
										{ label: "Regular", value: "regular" },
										{ label: "Bold", value: "bold" },
									]}
								/>
								<SegmentedSetting
									title="English Font"
									value={prefs.enFontStyle}
									onChange={(enFontStyle) => patchPrefs({ enFontStyle })}
									options={[
										{ label: "Serif", value: "serif" },
										{ label: "Sans", value: "sans" },
									]}
								/>
								<SegmentedSetting
									title="Korean Font"
									value={prefs.koFontStyle}
									onChange={(koFontStyle) => patchPrefs({ koFontStyle })}
									options={[
										{ label: "Serif (명조)", value: "serif" },
										{ label: "Sans (고딕)", value: "sans" },
									]}
								/>
								<SegmentedSetting
									title="Stack Order"
									value={prefs.stackOrder}
									onChange={(stackOrder) => patchPrefs({ stackOrder })}
									groupAriaLabel="Flip language stack order"
									options={[
										{ label: "EN / 한", value: "en-first" },
										{ label: "한 / EN", value: "ko-first" },
									]}
								/>
								{resolvedView !== "memorize" && (
									<SegmentedSetting
										title="Study Mode"
										value={prefs.studyMask}
										onChange={(studyMask) => patchPrefs({ studyMask })}
										options={[
											{ label: "Both", value: "none" },
											{ label: "Blur EN", value: "mask-en" },
											{ label: "Blur KO", value: "mask-ko" },
										]}
									/>
								)}
							</div>
						)}
					</div>

					<button
						type="button"
						className="icon-btn theme-toggle-btn"
						onClick={handleToggleTheme}
						aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
						title={isDark ? "Switch to light mode" : "Switch to dark mode"}
					>
						{isDark ? <Sun size={16} /> : <Moon size={16} />}
					</button>
				</div>
			</div>
		</header>
	);
}
