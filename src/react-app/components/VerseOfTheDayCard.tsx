import { useEffect, useMemo, useState } from "react";

import { formatVerseRefBilingual, getBookOrDefault } from "../../shared/books";
import type { TranslationLanguage } from "../../shared/types";
import { getVerseOfTheDay } from "../../shared/verse-of-the-day";
import { useBilingualPassage } from "../hooks/useBilingualPassage";
import { useCopyFeedback } from "../hooks/useCopyFeedback";
import { getVerseAudioTargetKey, useVerseAudio } from "../hooks/useVerseAudio";
import { buildPassageShareUrl, formatBilingualCopyText } from "../lib/copy";
import { VerseAudioButton } from "./AudioShared";
import { Check, ChevronLeft, ChevronRight, Copy, Link2, Sparkles } from "./Icons";
import { BilingualPassageLines, type StackOrder, type StudyMaskMode } from "./VerseBlock";

interface VerseOfTheDayCardProps {
	stackOrder?: StackOrder;
	studyMask?: StudyMaskMode;
	onOpenPassage: (bookNumber: number, chapter: number, verse?: number) => void;
}

export function VerseOfTheDayCard({
	stackOrder = "en-first",
	studyMask = "none",
	onOpenPassage,
}: VerseOfTheDayCardProps) {
	const [offsetDays, setOffsetDays] = useState(0);

	const daily = useMemo(() => getVerseOfTheDay(new Date(), offsetDays), [offsetDays]);
	const { ref } = daily;
	const book = useMemo(() => getBookOrDefault(ref.bookNumber), [ref.bookNumber]);
	const { refEn, refKo } = useMemo(() => formatVerseRefBilingual(ref), [ref]);
	const isMultiVerse = Boolean(ref.verseEnd && ref.verseEnd > ref.verseStart);

	const { aligned, combinedKo, koLoading, enLoading, koError, enError, retry } =
		useBilingualPassage({
			passageRef: ref,
			tokenize: false,
		});
	const { copiedKey, copy, resetCopied } = useCopyFeedback<"text" | "link">();
	const {
		isPlaying: isAudioPlaying,
		isLoading: isAudioLoading,
		activeTargetKey,
		errorMessage: audioError,
		togglePlay: toggleAudioPlay,
		stop: stopAudio,
	} = useVerseAudio();
	const hasCopyableText = aligned.some((v) => Boolean(v.enText?.trim() || v.koText?.trim()));
	const audioLanguages: readonly TranslationLanguage[] =
		stackOrder === "ko-first" ? ["ko", "en"] : ["en", "ko"];

	useEffect(() => {
		resetCopied();
		stopAudio();
	}, [offsetDays, resetCopied, stopAudio]);

	return (
		<figure className="votd-card" aria-label={`Verse of the Day: ${refEn}`}>
			<div className="votd-header">
				<div className="votd-eyebrow-group">
					<span className="votd-eyebrow">
						<Sparkles size={12} />
						<span>Verse of the Day</span>
					</span>
					<span className="votd-date">{daily.displayDate}</span>
				</div>

				<div className="votd-browse-controls">
					{!daily.isToday && (
						<button
							type="button"
							className="votd-today-btn"
							onClick={() => setOffsetDays(0)}
							title="Return to today's verse"
						>
							Today
						</button>
					)}
					<button
						type="button"
						className="votd-nav-btn"
						onClick={() => setOffsetDays((prev) => prev - 1)}
						aria-label="Previous verse"
						title="Previous verse"
					>
						<ChevronLeft size={14} />
					</button>
					<button
						type="button"
						className="votd-nav-btn"
						onClick={() => setOffsetDays((prev) => prev + 1)}
						aria-label="Next verse"
						title="Next verse"
					>
						<ChevronRight size={14} />
					</button>
				</div>
			</div>

			<div className="votd-body">
				<BilingualPassageLines
					aligned={aligned}
					isMultiVerse={isMultiVerse}
					stackOrder={stackOrder}
					studyMask={studyMask}
					wordTooltip={false}
					interactiveKo={false}
					koLoading={koLoading}
					enLoading={enLoading}
					koError={koError}
					enError={enError}
					onRetry={retry}
					wrapClassName="votd-line-wrap"
					enClassName="votd-en-quote"
					koClassName="votd-ko-quote"
					statusClassName="votd-status-note"
					quoteEn={true}
				/>
				{audioError && (
					<p className="votd-status-note" role="status">
						{audioError}
					</p>
				)}
			</div>

			<figcaption className="votd-footer">
				<button
					type="button"
					className="votd-ref-link"
					onClick={() => onOpenPassage(ref.bookNumber, ref.chapter, ref.verseStart)}
					title={`Read ${refEn} in context`}
				>
					<span className="votd-ref-text">
						{refEn} ·{" "}
						<span className="votd-ref-ko" lang="ko">
							{refKo}
						</span>
					</span>
				</button>

				<div className="votd-footer-actions">
					{audioLanguages.map((language) => {
						const targetKey = getVerseAudioTargetKey({
							usfm: book.usfm,
							chapter: ref.chapter,
							verseStart: ref.verseStart,
							verseEnd: ref.verseEnd,
							language,
						});
						const isActive = activeTargetKey === targetKey;
						return (
							<VerseAudioButton
								key={language}
								language={language}
								isPlaying={isActive && isAudioPlaying}
								isLoading={isActive && isAudioLoading}
								onToggle={() =>
									toggleAudioPlay({
										usfm: book.usfm,
										chapter: ref.chapter,
										verseStart: ref.verseStart,
										verseEnd: ref.verseEnd,
										language,
										fallbackKoText: language === "ko" ? combinedKo : undefined,
									})
								}
							/>
						);
					})}
					<button
						type="button"
						className={`votd-action-btn ${copiedKey === "text" ? "active" : ""}`.trim()}
						disabled={!hasCopyableText}
						onClick={() => {
							const text = formatBilingualCopyText({
								bookNumber: ref.bookNumber,
								chapter: ref.chapter,
								verses: aligned,
								stackOrder,
							});
							if (text) void copy(text, "text");
						}}
						aria-label="Copy bilingual verse"
						title="Copy bilingual verse"
					>
						{copiedKey === "text" ? <Check size={12} /> : <Copy size={12} />}
						<span>{copiedKey === "text" ? "Copied" : "Copy"}</span>
					</button>
					<button
						type="button"
						className={`votd-action-btn ${copiedKey === "link" ? "active" : ""}`.trim()}
						onClick={() =>
							void copy(buildPassageShareUrl(ref.bookNumber, ref.chapter, ref.verseStart), "link")
						}
						aria-label="Copy verse link"
						title="Copy verse link"
					>
						{copiedKey === "link" ? <Check size={12} /> : <Link2 size={12} />}
						<span>{copiedKey === "link" ? "Copied" : "Link"}</span>
					</button>
				</div>
			</figcaption>
		</figure>
	);
}
