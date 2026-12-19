import type { ReactNode } from "react";

import { containsHangul, romanizeHangul } from "../../shared/hangul";
import type { FavoriteItem, HighlightItem, SavedWordItem } from "../../shared/types";
import { useKoreanSpeech } from "../hooks/useKoreanSpeech";
import { formatFavoriteLabel } from "../lib/favorites";
import { formatHighlightLabel } from "../lib/highlights";
import { formatSavedWordRef } from "../lib/saved-words";
import { Bookmark, Highlighter, Star, X } from "./Icons";
import { SpeakButton } from "./RailShared";

export interface SavedItemsProps {
	favorites?: FavoriteItem[];
	highlights?: HighlightItem[];
	savedWords?: SavedWordItem[];
	onRemoveFavorite?: (id: string) => void;
	onRemoveHighlight?: (id: string) => void;
	onRemoveSavedWord?: (id: string) => void;
	onClearFavorites?: () => void;
	onClearHighlights?: () => void;
	onClearSavedWords?: () => void;
}

interface FavoritesListProps extends SavedItemsProps {
	favorites: FavoriteItem[];
	compact?: boolean;
	onSelectFavorite: (bookNumber: number, chapter: number, verse?: number) => void;
}

function SavedItemCard({
	icon,
	refEn,
	refKo,
	kindLabel,
	preview,
	removeLabel,
	onOpen,
	onRemove,
}: {
	icon: ReactNode;
	refEn: string;
	refKo: string;
	kindLabel: string;
	preview: ReactNode;
	removeLabel: string;
	onOpen: () => void;
	onRemove?: () => void;
}) {
	return (
		<div className="home-favorite-card">
			<button type="button" className="home-favorite-open" onClick={onOpen}>
				<span className="home-favorite-head">
					<span className="home-favorite-ref">
						{icon}
						<span>{refEn}</span>
						<span className="home-favorite-ko" lang="ko">
							· {refKo}
						</span>
					</span>
					<span className="home-favorite-kind">{kindLabel}</span>
				</span>
				{preview}
			</button>
			{onRemove && (
				<button
					type="button"
					className="home-favorite-remove"
					onClick={onRemove}
					aria-label={removeLabel}
					title={removeLabel}
				>
					<X size={14} />
				</button>
			)}
		</div>
	);
}

function SavedGroup({
	title,
	clearLabel,
	clearAriaLabel,
	onClear,
	children,
}: {
	title: string;
	clearLabel: string;
	clearAriaLabel: string;
	onClear?: () => void;
	children: ReactNode;
}) {
	return (
		<div className="home-favorites-group">
			<div className="home-favorites-group-head">
				<h3 className="home-favorites-group-title">{title}</h3>
				{onClear && (
					<button
						type="button"
						className="home-clear-btn"
						onClick={onClear}
						aria-label={clearAriaLabel}
					>
						{clearLabel}
					</button>
				)}
			</div>
			<div className="home-favorites-list">{children}</div>
		</div>
	);
}

export function FavoritesList({
	favorites,
	highlights = [],
	savedWords = [],
	compact = false,
	onSelectFavorite,
	onRemoveFavorite,
	onRemoveHighlight,
	onRemoveSavedWord,
	onClearFavorites,
	onClearHighlights,
	onClearSavedWords,
}: FavoritesListProps) {
	const { speakingKey, speechErrorKey, speak } = useKoreanSpeech<string>();

	if (favorites.length === 0 && highlights.length === 0 && savedWords.length === 0) {
		return (
			<p className="home-favorites-empty">
				No favorites yet. Bookmark a chapter or verse, highlight text with ⌘H, or star a Korean word
				to save it here.
			</p>
		);
	}

	const clearableHandlers = [
		favorites.length > 0 ? onClearFavorites : undefined,
		highlights.length > 0 ? onClearHighlights : undefined,
		savedWords.length > 0 ? onClearSavedWords : undefined,
	].filter((fn): fn is () => void => Boolean(fn));
	const canClearAll = clearableHandlers.length >= 2;

	return (
		<div className={`home-favorites-groups ${compact ? "top-favorites-list" : ""}`.trim()}>
			{canClearAll && (
				<div className="home-favorites-toolbar">
					<button
						type="button"
						className="home-clear-btn home-clear-all-btn"
						onClick={() => {
							for (const clear of clearableHandlers) clear();
						}}
						aria-label="Clear all favorites"
					>
						Clear all
					</button>
				</div>
			)}

			{favorites.length > 0 && (
				<SavedGroup
					title={`Bookmarks (${favorites.length})`}
					clearLabel="Clear bookmarks"
					clearAriaLabel="Clear all bookmarks"
					onClear={onClearFavorites}
				>
					{favorites.map((item) => {
						const { refEn, refKo, kind } = formatFavoriteLabel(item);
						return (
							<SavedItemCard
								key={item.id}
								icon={<Bookmark size={13} filled={true} className="home-favorite-icon" />}
								refEn={refEn}
								refKo={refKo}
								kindLabel={kind === "chapter" ? "Chapter" : "Verse"}
								onOpen={() => onSelectFavorite(item.bookNumber, item.chapter, item.verse)}
								removeLabel={`Remove ${refEn} from favorites`}
								onRemove={onRemoveFavorite ? () => onRemoveFavorite(item.id) : undefined}
								preview={
									item.koText && (
										<span className="home-favorite-preview">
											<span className="home-favorite-preview-ko" lang="ko">
												{item.koText}
											</span>
										</span>
									)
								}
							/>
						);
					})}
				</SavedGroup>
			)}

			{highlights.length > 0 && (
				<SavedGroup
					title={`Highlights (${highlights.length})`}
					clearLabel="Clear highlights"
					clearAriaLabel="Clear all highlights"
					onClear={onClearHighlights}
				>
					{highlights.map((item) => {
						const { refEn, refKo, langLabel } = formatHighlightLabel(item);
						return (
							<SavedItemCard
								key={item.id}
								icon={<Highlighter size={13} className="home-highlight-icon" />}
								refEn={refEn}
								refKo={refKo}
								kindLabel={`Highlight · ${langLabel}`}
								onOpen={() => onSelectFavorite(item.bookNumber, item.chapter, item.verse)}
								removeLabel={`Remove highlight from ${refEn}`}
								onRemove={onRemoveHighlight ? () => onRemoveHighlight(item.id) : undefined}
								preview={
									<span className="home-favorite-preview">
										<span
											className={
												item.lang === "ko" ? "home-favorite-preview-ko" : "home-favorite-preview-en"
											}
											lang={item.lang === "ko" ? "ko" : undefined}
										>
											<mark className="verse-highlight home-highlight-excerpt">{item.text}</mark>
										</span>
									</span>
								}
							/>
						);
					})}
				</SavedGroup>
			)}

			{savedWords.length > 0 && (
				<SavedGroup
					title={`Saved Words (${savedWords.length})`}
					clearLabel="Clear words"
					clearAriaLabel="Clear all saved words"
					onClear={onClearSavedWords}
				>
					{savedWords.map((word) => {
						const ref = formatSavedWordRef(word);
						const romanized = containsHangul(word.lemma) ? romanizeHangul(word.lemma) : "";
						const canOpenRef = Boolean(
							ref && word.bookNumber !== undefined && word.chapter !== undefined,
						);
						const cardBody = (
							<>
								<span className="home-favorite-head">
									<span className="home-favorite-ref">
										<Star size={13} filled={true} className="home-favorite-icon" />
										<span lang="ko">{word.lemma}</span>
										{word.hanja && <span className="vocab-hanja">{word.hanja}</span>}
									</span>
									<span className="home-favorite-kind">
										{ref ? ref.refEn : (word.pos ?? "Word")}
									</span>
								</span>
								<span className="home-favorite-preview">
									<span className="home-favorite-preview-en">
										{romanized && <span className="home-saved-word-roman">[{romanized}] </span>}
										{word.gloss}
										{word.pos && ref ? ` · ${word.pos}` : ""}
									</span>
									{(ref || word.grammarNote) && (
										<span className="home-favorite-preview-ko" lang="ko">
											{[ref?.refKo, word.grammarNote].filter(Boolean).join(" · ")}
										</span>
									)}
									{speechErrorKey === word.id && (
										<span className="vocab-speech-note">
											Korean voice unavailable in this browser.
										</span>
									)}
								</span>
							</>
						);

						return (
							<div key={word.id} className="home-favorite-card">
								{canOpenRef ? (
									<button
										type="button"
										className="home-favorite-open"
										onClick={() => onSelectFavorite(word.bookNumber!, word.chapter!, word.verse)}
										title={`Open ${ref!.refEn}`}
									>
										{cardBody}
									</button>
								) : (
									<div className="home-favorite-open home-favorite-static">{cardBody}</div>
								)}
								<div className="home-favorite-actions">
									<SpeakButton
										label={`Pronounce ${word.lemma}`}
										className="vocab-speak-btn home-saved-word-speak"
										speaking={speakingKey === word.id}
										onSpeak={() => speak(word.lemma, word.id)}
									/>
									{onRemoveSavedWord && (
										<button
											type="button"
											className="home-favorite-remove"
											onClick={() => onRemoveSavedWord(word.id)}
											aria-label={`Remove ${word.lemma} from saved words`}
											title={`Remove ${word.lemma} from saved words`}
										>
											<X size={14} />
										</button>
									)}
								</div>
							</div>
						);
					})}
				</SavedGroup>
			)}
		</div>
	);
}
