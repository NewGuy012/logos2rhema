import { Fragment, type ReactNode, useEffect, useState } from "react";

import type { AlignedVerse, SaveWordInput, StackOrder } from "../../shared/types";
import type { StudyMaskMode } from "../lib/preferences";
import { KoreanTokensLine } from "./KoreanToken";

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
	const [revealed, setRevealed] = useState<{ en?: boolean; ko?: boolean }>({});
	useEffect(() => {
		setRevealed({});
	}, [studyMask, aligned]);
	const enMasked = studyMask === "mask-en" && !revealed.en;
	const koMasked = studyMask === "mask-ko" && !revealed.ko;
	const resolvedEnClassName = `${enClassName} ${enMasked ? "study-masked" : ""}`.trim();
	const resolvedKoClassName = `${koClassName} ${koMasked ? "study-masked" : ""}`.trim();
	const maskRevealProps = (side: "en" | "ko") =>
		studyMask === (side === "en" ? "mask-en" : "mask-ko")
			? {
					role: "button" as const,
					tabIndex: 0,
					"aria-label": revealed[side]
						? `Hide ${side === "en" ? "English" : "Korean"} text`
						: `Reveal ${side === "en" ? "English" : "Korean"} text`,
					"data-revealed": revealed[side] ? "true" : undefined,
					onClick: () => setRevealed((prev) => ({ ...prev, [side]: !prev[side] })),
					onKeyDown: (e: React.KeyboardEvent) => {
						if (e.key === "Enter" || e.key === " ") {
							e.preventDefault();
							setRevealed((prev) => ({ ...prev, [side]: !prev[side] }));
						}
					},
				}
			: {};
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
					<blockquote className={resolvedEnClassName} {...maskRevealProps("en")}>
						“{enContent}”
					</blockquote>
				) : (
					<p className={resolvedEnClassName} {...maskRevealProps("en")}>
						{enContent}
					</p>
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
				<p className={resolvedKoClassName} lang="ko" {...maskRevealProps("ko")}>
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
