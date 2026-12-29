import type { ButtonHTMLAttributes, ReactNode } from "react";

import { containsHangul, romanizeHangul } from "../../shared/hangul";
import type { FootnoteVocabEntry, LexiconEntry, SaveWordInput } from "../../shared/types";
import { makeSavedWordId } from "../lib/saved-words";
import { Star, Volume2 } from "./Icons";

function stopButtonDragProps(
	preventFocus: boolean,
	onAction: () => void,
): Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onMouseDown" | "onPointerDown" | "onClick"> {
	return {
		onMouseDown: preventFocus ? (e) => e.preventDefault() : undefined,
		onPointerDown: preventFocus ? (e) => e.stopPropagation() : undefined,
		onClick: (e) => {
			if (preventFocus) e.stopPropagation();
			onAction();
		},
	};
}

export function SpeakButton({
	label,
	title = label,
	speaking,
	className,
	size = 13,
	preventFocus = false,
	onSpeak,
}: {
	label: string;
	title?: string;
	speaking: boolean;
	className: string;
	size?: number;
	preventFocus?: boolean;
	onSpeak: () => void;
}) {
	return (
		<button
			type="button"
			className={`${className} ${speaking ? "speaking" : ""}`.trim()}
			{...stopButtonDragProps(preventFocus, onSpeak)}
			aria-label={label}
			title={title}
		>
			<Volume2 size={size} />
		</button>
	);
}

export function SaveWordButton({
	lemma,
	saved,
	className,
	preventFocus = false,
	onToggle,
}: {
	lemma: string;
	saved: boolean;
	className: string;
	preventFocus?: boolean;
	onToggle: () => void;
}) {
	const label = saved ? `Remove ${lemma} from saved words` : `Save ${lemma} to saved words`;
	return (
		<button
			type="button"
			className={`${className} ${saved ? "saved" : ""}`.trim()}
			aria-pressed={saved}
			aria-label={label}
			title={label}
			{...stopButtonDragProps(preventFocus, onToggle)}
		>
			<Star size={13} filled={saved} />
		</button>
	);
}

export function filterVocabEntries(
	entries: readonly FootnoteVocabEntry[],
	query: string,
): FootnoteVocabEntry[] {
	const raw = query.trim();
	if (!raw) return [...entries];
	const lower = raw.toLowerCase();
	return entries.filter(
		(entry) =>
			entry.lemma.toLowerCase().includes(lower) ||
			entry.gloss.toLowerCase().includes(lower) ||
			Boolean(entry.hanja?.includes(raw)) ||
			entry.surfaceForms.some((form) => form.toLowerCase().includes(lower)),
	);
}

export function VocabEntryBody({
	lemma,
	hanja,
	pos,
	gloss,
	romanized,
	surfaceForms,
	grammarNote,
	isSpeaking,
	hasSpeechError,
	onSpeak,
	savedWordIds,
	onToggleSaveWord,
	saveVerseRef,
	metaPrefix,
	metaSuffix,
	children,
}: {
	lemma: string;
	hanja?: string;
	pos?: LexiconEntry["pos"];
	gloss: string;
	romanized?: string;
	surfaceForms?: readonly string[];
	grammarNote?: string;
	isSpeaking: boolean;
	hasSpeechError: boolean;
	onSpeak: () => void;
	savedWordIds?: ReadonlySet<string>;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	saveVerseRef?: { bookNumber?: number; chapter?: number; verse?: number };
	metaPrefix?: ReactNode;
	metaSuffix?: ReactNode;
	children?: ReactNode;
}) {
	const phonetic = romanized ?? (containsHangul(lemma) ? romanizeHangul(lemma) : "");
	const hasVariants = Boolean(surfaceForms?.some((form) => form !== lemma));
	const isSaved = Boolean(savedWordIds?.has(makeSavedWordId(lemma)));

	return (
		<>
			<div className="vocab-head-row">
				<div className="vocab-lemma-group">
					<div className="vocab-lemma" lang="ko">
						{lemma}
						{hanja && <span className="vocab-hanja">{hanja}</span>}
					</div>
					<SpeakButton
						label={`Pronounce ${lemma}`}
						className="vocab-speak-btn"
						speaking={isSpeaking}
						onSpeak={onSpeak}
					/>
					{onToggleSaveWord && (
						<SaveWordButton
							lemma={lemma}
							saved={isSaved}
							className="vocab-save-btn"
							onToggle={() =>
								onToggleSaveWord({
									lemma,
									gloss,
									hanja,
									pos,
									grammarNote,
									...saveVerseRef,
								})
							}
						/>
					)}
				</div>
				<div className="vocab-head-meta">
					{metaPrefix}
					{pos && <span className="vocab-pos">{pos}</span>}
					{metaSuffix}
				</div>
			</div>

			{phonetic && <div className="vocab-phonetics">[{phonetic}]</div>}
			<div className="vocab-gloss">{gloss}</div>
			{(grammarNote || hasVariants) && (
				<div className="vocab-forms">
					{hasVariants && surfaceForms && <span>{surfaceForms.join(", ")}</span>}
					{hasVariants && grammarNote && <span> · </span>}
					{grammarNote && <span>{grammarNote}</span>}
				</div>
			)}
			{children}
			{hasSpeechError && (
				<div className="vocab-speech-note">Korean voice unavailable in this browser.</div>
			)}
		</>
	);
}

export function GrammarRuleCard({
	pattern,
	modernText,
	explanation,
	children,
}: {
	pattern: string;
	modernText: string;
	explanation: string;
	children?: ReactNode;
}) {
	return (
		<div className="grammar-card">
			<div className="grammar-pattern">{pattern}</div>
			<div className="grammar-modern">{modernText}</div>
			<p className="grammar-desc">{explanation}</p>
			{children}
		</div>
	);
}
