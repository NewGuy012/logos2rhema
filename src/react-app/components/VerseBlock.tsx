import { Fragment, memo, type MouseEvent, type ReactNode } from "react";

import { CANONICAL_BIBLES } from "../../shared/translations";
import type { AlignedVerse, HighlightItem, SaveWordInput } from "../../shared/types";
import { renderHighlightedText } from "./HighlightText";
import { Bookmark, Check, Copy, Layers, Ribbon } from "./Icons";
import { KoreanTokensLine } from "./KoreanToken";

export type StackOrder = "en-first" | "ko-first";
export type StudyMaskMode = "none" | "mask-en" | "mask-ko";

const INTERACTIVE_DESCENDANT_SELECTOR = "button, a, input, select, textarea, [role='button']";

function hasTextSelectionIn(container: HTMLElement): boolean {
	const selection = typeof window !== "undefined" ? window.getSelection() : null;
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
	if (!selection.toString().trim()) return false;
	for (let i = 0; i < selection.rangeCount; i++) {
		const range = selection.getRangeAt(i);
		if (typeof range.intersectsNode === "function") {
			if (range.intersectsNode(container)) return true;
		} else if (container.contains(range.startContainer) || container.contains(range.endContainer)) {
			return true;
		}
	}
	return false;
}

interface VerseBlockProps {
	verse: AlignedVerse;
	bookNumber?: number;
	chapter?: number;
	stackOrder: StackOrder;
	studyMask: StudyMaskMode;
	isSelected: boolean;
	isAudioActive: boolean;
	isRibbon?: boolean;
	isFavorited?: boolean;
	isInMemorize?: boolean;
	isCopied?: boolean;
	enHighlights?: readonly HighlightItem[];
	koHighlights?: readonly HighlightItem[];
	enUnavailable?: boolean;
	hasVerseTimestamps: boolean;
	wordTooltip?: boolean;
	savedWordIds?: ReadonlySet<string>;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	onSelectVerse: (verseNum: number) => void;
	onToggleRibbon?: (verse: AlignedVerse) => void;
	onToggleFavorite?: (verse: AlignedVerse) => void;
	onToggleMemorize?: (verse: AlignedVerse) => void;
	onCopyVerse?: (verse: AlignedVerse) => void;
	onSelectFootnote: (footnoteId: string) => void;
}

export const VerseBlock = memo(function VerseBlock({
	verse,
	bookNumber,
	chapter,
	stackOrder,
	studyMask,
	isSelected,
	isAudioActive,
	isRibbon = false,
	isFavorited = false,
	isInMemorize = false,
	isCopied = false,
	enHighlights = [],
	koHighlights = [],
	enUnavailable = false,
	hasVerseTimestamps,
	wordTooltip = true,
	savedWordIds,
	onToggleSaveWord,
	onSelectVerse,
	onToggleRibbon,
	onToggleFavorite,
	onToggleMemorize,
	onCopyVerse,
	onSelectFootnote,
}: VerseBlockProps) {
	const englishLine =
		enUnavailable && verse.enText === null ? null : (
			<p
				key="en"
				data-verse={verse.enText !== null ? verse.verse : undefined}
				data-lang={verse.enText !== null ? "en" : undefined}
				className={`verse-en ${stackOrder === "en-first" ? "verse-line-primary" : "verse-line-secondary"} ${studyMask === "mask-en" ? "study-masked" : ""}`}
			>
				{verse.enText !== null ? (
					renderHighlightedText(verse.enText, 0, enHighlights)
				) : (
					<span className="verse-omitted">
						[Verse omitted in {CANONICAL_BIBLES.en.code} manuscripts]
					</span>
				)}
			</p>
		);

	const koreanLine = (
		<p
			key="ko"
			lang="ko"
			data-verse={verse.koText !== null ? verse.verse : undefined}
			data-lang={verse.koText !== null ? "ko" : undefined}
			className={`verse-ko ${stackOrder === "ko-first" ? "verse-line-primary" : "verse-line-secondary"} ${studyMask === "mask-ko" ? "study-masked" : ""}`}
		>
			{verse.koText !== null ? (
				verse.tokens.length > 0 ? (
					<KoreanTokensLine
						verseNumber={verse.verse}
						passageRef={
							bookNumber !== undefined && chapter !== undefined
								? { bookNumber, chapter }
								: undefined
						}
						tokens={verse.tokens}
						koHighlights={koHighlights}
						wordTooltip={wordTooltip}
						savedWordIds={savedWordIds}
						onToggleSaveWord={onToggleSaveWord}
						onSelectFootnote={onSelectFootnote}
					/>
				) : (
					renderHighlightedText(verse.koText, 0, koHighlights)
				)
			) : (
				<span className="verse-omitted">[{CANONICAL_BIBLES.ko.code} 본문 없음]</span>
			)}
		</p>
	);

	const handleBlockClick = (e: MouseEvent<HTMLElement>) => {
		const target = e.target;
		if (!(target instanceof Node) || !e.currentTarget.contains(target)) return;
		const targetEl = target instanceof Element ? target : target.parentElement;
		if (targetEl?.closest(INTERACTIVE_DESCENDANT_SELECTOR)) return;
		if (hasTextSelectionIn(e.currentTarget)) return;
		onSelectVerse(verse.verse);
	};

	return (
		<article
			id={`verse-${verse.verse}`}
			className={`verse-block ${isSelected ? "selected" : ""} ${isAudioActive ? "audio-active" : ""} ${isRibbon ? "ribbon-active" : ""}`.trim()}
			onClick={handleBlockClick}
		>
			{verse.heading && <h3 className="verse-heading">{verse.heading}</h3>}
			<div className="verse-grid">
				<div className="verse-gutter">
					<button
						type="button"
						className="verse-num-btn"
						onClick={() => onSelectVerse(verse.verse)}
						title={
							hasVerseTimestamps
								? `Jump audio to verse ${verse.verse}`
								: `Select verse ${verse.verse}`
						}
						aria-label={`Verse ${verse.verse}`}
					>
						{verse.verse}
					</button>
					{onToggleRibbon && (
						<button
							type="button"
							className={`verse-gutter-btn ribbon-btn ${isRibbon ? "active" : ""}`.trim()}
							onClick={() => onToggleRibbon(verse)}
							aria-pressed={isRibbon}
							aria-label={
								isRibbon
									? `Remove reading ribbon from verse ${verse.verse}`
									: `Place reading ribbon on verse ${verse.verse}`
							}
							title={
								isRibbon
									? "Remove reading ribbon"
									: "Place reading ribbon here (moves from previous verse)"
							}
						>
							<Ribbon size={12} filled={isRibbon} />
						</button>
					)}
					{onToggleFavorite && (
						<button
							type="button"
							className={`verse-gutter-btn ${isFavorited ? "active" : ""}`.trim()}
							onClick={() => onToggleFavorite(verse)}
							aria-pressed={isFavorited}
							aria-label={
								isFavorited
									? `Remove verse ${verse.verse} from favorites`
									: `Bookmark verse ${verse.verse}`
							}
							title={isFavorited ? "Remove verse from favorites" : "Bookmark verse to favorites"}
						>
							<Bookmark size={12} filled={isFavorited} />
						</button>
					)}
					{onToggleMemorize && (
						<button
							type="button"
							className={`verse-gutter-btn ${isInMemorize ? "active" : ""}`.trim()}
							onClick={() => onToggleMemorize(verse)}
							aria-pressed={isInMemorize}
							aria-label={
								isInMemorize
									? `Remove verse ${verse.verse} from Memorize`
									: `Add verse ${verse.verse} to Memorize`
							}
							title={isInMemorize ? "Remove from Memorize" : "Save to Memorize"}
						>
							<Layers size={12} />
						</button>
					)}
					{onCopyVerse && (
						<button
							type="button"
							className={`verse-gutter-btn ${isCopied ? "active" : ""}`.trim()}
							onClick={() => onCopyVerse(verse)}
							aria-label={isCopied ? `Copied verse ${verse.verse}` : `Copy verse ${verse.verse}`}
							title={isCopied ? "Copied bilingual verse" : "Copy bilingual verse"}
						>
							{isCopied ? <Check size={12} /> : <Copy size={12} />}
						</button>
					)}
				</div>
				<div className="verse-lines">
					{(stackOrder === "en-first"
						? [englishLine, koreanLine]
						: [koreanLine, englishLine]
					).filter(Boolean)}
				</div>
			</div>
		</article>
	);
});

/** Shared bilingual verse lines renderer used by Verse of the Day and Memorize cards. */
export function BilingualPassageLines({
	aligned,
	passageRef,
	isMultiVerse,
	stackOrder,
	studyMask = "none",
	wordTooltip,
	interactiveKo = true,
	savedWordIds,
	onToggleSaveWord,
	koLoading,
	enLoading,
	koError,
	enError,
	loadEn = true,
	onRetry,
	wrapClassName,
	enTrailing,
	koTrailing,
	enClassName,
	koClassName,
	statusClassName,
	quoteEn = false,
}: {
	aligned: readonly AlignedVerse[];
	passageRef?: { bookNumber: number; chapter: number };
	isMultiVerse: boolean;
	stackOrder: StackOrder;
	studyMask?: StudyMaskMode;
	wordTooltip: boolean;
	interactiveKo?: boolean;
	savedWordIds?: ReadonlySet<string>;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	koLoading: boolean;
	enLoading: boolean;
	koError: string | null;
	enError: string | null;
	loadEn?: boolean;
	onRetry: () => void;
	wrapClassName?: string;
	enTrailing?: ReactNode;
	koTrailing?: ReactNode;
	enClassName: string;
	koClassName: string;
	statusClassName: string;
	quoteEn?: boolean;
}) {
	const resolvedEnClassName =
		`${enClassName} ${studyMask === "mask-en" ? "study-masked" : ""}`.trim();
	const resolvedKoClassName =
		`${koClassName} ${studyMask === "mask-ko" ? "study-masked" : ""}`.trim();
	const enVerses = aligned.filter((v) => v.enText);
	const koVerses = aligned.filter((v) => v.koText);
	const enContent = enVerses.map((v, idx) => (
		<Fragment key={v.verse}>
			{idx > 0 && " "}
			{isMultiVerse && <sup className="votd-verse-num">{v.verse}</sup>}
			{v.enText}
		</Fragment>
	));

	const englishBlock = (
		<div key="en" className={wrapClassName}>
			{enVerses.length > 0 ? (
				quoteEn ? (
					<blockquote className={resolvedEnClassName}>“{enContent}”</blockquote>
				) : (
					<p className={resolvedEnClassName}>{enContent}</p>
				)
			) : enLoading || !loadEn ? (
				<p className={statusClassName}>Loading English (ESV)…</p>
			) : enError ? (
				<div className="votd-en-fallback">
					<span>English (ESV) unavailable</span>
					<button type="button" className="quick-inline-chip active" onClick={onRetry}>
						Retry
					</button>
				</div>
			) : (
				<p className={statusClassName}>Not in some ESV manuscripts (see footnote).</p>
			)}
			{enTrailing}
		</div>
	);

	const koreanBlock = (
		<div key="ko" className={wrapClassName}>
			{koVerses.length > 0 ? (
				<p className={resolvedKoClassName} lang="ko">
					{koVerses.map((v, idx) => (
						<Fragment key={v.verse}>
							{idx > 0 && " "}
							{isMultiVerse && <sup className="votd-verse-num">{v.verse}</sup>}
							{interactiveKo && v.tokens.length > 0 ? (
								<KoreanTokensLine
									verseNumber={v.verse}
									passageRef={passageRef}
									tokens={v.tokens}
									wordTooltip={wordTooltip}
									savedWordIds={savedWordIds}
									onToggleSaveWord={onToggleSaveWord}
								/>
							) : (
								v.koText
							)}
						</Fragment>
					))}
				</p>
			) : koLoading ? (
				<p className={statusClassName}>Loading Korean (개역한글)…</p>
			) : koError ? (
				<div className="votd-en-fallback">
					<span>{koError}</span>
					<button type="button" className="quick-inline-chip active" onClick={onRetry}>
						Retry
					</button>
				</div>
			) : null}
			{koTrailing}
		</div>
	);

	return (
		<>{stackOrder === "en-first" ? [englishBlock, koreanBlock] : [koreanBlock, englishBlock]}</>
	);
}
