import {
	createContext,
	type ReactNode,
	type RefObject,
	useCallback,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";

import { romanizeHangul } from "../../shared/hangul";
import type { GlossToken, HighlightItem, SaveWordInput } from "../../shared/types";
import { useKoreanSpeech } from "../hooks/useKoreanSpeech";
import {
	type AnchorPos,
	anchorPosStyle,
	computeAnchorPos,
	useDismissListeners,
} from "../hooks/usePopover";
import { makeSavedWordId } from "../lib/saved-words";
import { renderHighlightedText } from "./HighlightText";
import { SaveWordButton, SpeakButton } from "./VocabShared";

const TOOLTIP_CLOSE_DELAY_MS = 50;

interface RegisteredLine {
	tokens: readonly GlossToken[];
	verseNumber: number;
	passageRef?: { bookNumber: number; chapter: number };
	wordTooltip: boolean;
	savedWordIds?: ReadonlySet<string>;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	onSelectFootnote?: (footnoteId: string) => void;
}

interface ActiveWordState {
	lineId: string;
	idx: number;
	triggerEl: HTMLButtonElement;
	pos: AnchorPos;
}

interface WordPopoverContextValue {
	registerLine: (lineId: string, entry: RegisteredLine) => void;
	unregisterLine: (lineId: string) => void;
	updateLine: (lineId: string, entry: RegisteredLine) => void;
}

const WordPopoverContext = createContext<WordPopoverContextValue | null>(null);

function KoreanWordPopoverDialog({
	token,
	pos,
	triggerEl,
	dialogRef,
	isSaved,
	onToggleSave,
	onMouseEnter,
	onDismiss,
	onSelectFootnote,
}: {
	token: GlossToken;
	pos: AnchorPos;
	triggerEl: HTMLButtonElement;
	dialogRef: RefObject<HTMLDivElement | null>;
	isSaved: boolean;
	onToggleSave?: () => void;
	onMouseEnter: () => void;
	onDismiss: (restoreFocus?: boolean) => void;
	onSelectFootnote?: (footnoteId: string) => void;
}) {
	const {
		speakingKey: speakingTarget,
		speechErrorKey,
		speak: handleSpeak,
	} = useKoreanSpeech<"word" | "lemma">();
	const wordRomanized = useMemo(() => romanizeHangul(token.word), [token.word]);
	const lemmaRomanized = useMemo(
		() => (token.lemma && token.lemma !== token.word ? romanizeHangul(token.lemma) : ""),
		[token.lemma, token.word],
	);

	return createPortal(
		<div
			ref={dialogRef}
			role="dialog"
			aria-label={`${token.word} dictionary entry`}
			className={`ko-tooltip ${pos.placeBelow ? "place-below" : "place-above"}`}
			style={anchorPosStyle(pos)}
			onMouseEnter={onMouseEnter}
			onMouseLeave={(e) => {
				const nextHovered = e.relatedTarget as Node | null;
				if (nextHovered && (nextHovered === triggerEl || triggerEl.contains(nextHovered))) return;
				onDismiss(false);
			}}
			onBlur={(e) => {
				const nextFocused = e.relatedTarget as Node | null;
				if (
					nextFocused &&
					(nextFocused === triggerEl || dialogRef.current?.contains(nextFocused))
				) {
					return;
				}
				onDismiss(false);
			}}
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					onDismiss(true);
					return;
				}
				if (e.key !== "Tab" || !dialogRef.current) return;
				const focusable = Array.from(
					dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"),
				);
				if (focusable.length === 0) return;
				const activeEl = document.activeElement;
				if (e.shiftKey && activeEl === focusable[0]) {
					e.preventDefault();
					triggerEl.focus();
				} else if (!e.shiftKey && activeEl === focusable[focusable.length - 1]) {
					e.preventDefault();
					onDismiss(true);
				}
			}}
		>
			<div className="ko-tooltip-head">
				<div className="ko-tooltip-title-group">
					<span className="ko-tooltip-word" lang="ko">
						{token.word}
						{token.hanja ? ` (${token.hanja})` : ""}
					</span>
					<SpeakButton
						label={`Pronounce ${token.word}`}
						className="ko-tooltip-speak-btn"
						speaking={speakingTarget === "word"}
						preventFocus={true}
						onSpeak={() => handleSpeak(token.word, "word")}
					/>
					{onToggleSave && token.matched && (
						<SaveWordButton
							lemma={token.lemma || token.word}
							saved={isSaved}
							className="ko-tooltip-save-btn"
							preventFocus={true}
							onToggle={onToggleSave}
						/>
					)}
				</div>
				{token.pos && <span className="ko-tooltip-pos">{token.pos}</span>}
			</div>
			{wordRomanized && <div className="ko-tooltip-phonetics">[{wordRomanized}]</div>}
			<div className="ko-tooltip-gloss">{token.gloss}</div>
			{(token.lemma !== token.word || token.grammarNote) && (
				<div className="ko-tooltip-meta">
					{token.lemma !== token.word && (
						<span className="ko-tooltip-root">
							<span>
								Root: <span lang="ko">{token.lemma}</span>
							</span>
							{lemmaRomanized && (
								<span className="ko-tooltip-root-phonetics"> [{lemmaRomanized}]</span>
							)}
							<SpeakButton
								label={`Pronounce root ${token.lemma}`}
								title={`Pronounce root (${token.lemma})`}
								className="ko-tooltip-speak-btn ko-tooltip-speak-btn-sm"
								size={11}
								speaking={speakingTarget === "lemma"}
								preventFocus={true}
								onSpeak={() => handleSpeak(token.lemma, "lemma")}
							/>
						</span>
					)}
					{token.lemma !== token.word && token.grammarNote && <span> · </span>}
					{token.grammarNote && <span>{token.grammarNote}</span>}
				</div>
			)}
			{speechErrorKey !== null && (
				<div className="ko-tooltip-speech-note">Korean voice unavailable in this browser.</div>
			)}
			{token.footnoteId && onSelectFootnote && (
				<div className="ko-tooltip-hint">Click to view in dictionary</div>
			)}
		</div>,
		document.body,
	);
}

/** Single delegated popover controller for all KoreanTokensLine buttons (0 hooks per word). */
export function WordPopoverProvider({ children }: { children: ReactNode }) {
	const linesRef = useRef<Map<string, RegisteredLine>>(new Map());
	const activeRef = useRef<ActiveWordState | null>(null);
	const triggerRef = useRef<HTMLElement | null>(null);
	const dialogRef = useRef<HTMLDivElement | null>(null);
	const closeTimerRef = useRef<number | null>(null);
	const pointerDownRef = useRef(false);
	const suppressFocusOpenRef = useRef(false);
	const [active, setActive] = useState<ActiveWordState | null>(null);
	const [, setRevision] = useState(0);

	const cancelClose = useCallback(() => {
		if (closeTimerRef.current !== null) {
			window.clearTimeout(closeTimerRef.current);
			closeTimerRef.current = null;
		}
	}, []);

	const dismiss = useCallback(
		(restoreFocus = false) => {
			cancelClose();
			const prevTrigger = activeRef.current?.triggerEl ?? null;
			if (prevTrigger) {
				prevTrigger.classList.remove("active");
				prevTrigger.removeAttribute("aria-expanded");
			}
			activeRef.current = null;
			triggerRef.current = null;
			setActive(null);
			if (restoreFocus && prevTrigger?.isConnected) {
				suppressFocusOpenRef.current = true;
				try {
					prevTrigger.focus();
				} finally {
					suppressFocusOpenRef.current = false;
				}
			}
		},
		[cancelClose],
	);

	const scheduleClose = useCallback(() => {
		cancelClose();
		closeTimerRef.current = window.setTimeout(() => {
			closeTimerRef.current = null;
			dismiss(false);
		}, TOOLTIP_CLOSE_DELAY_MS);
	}, [cancelClose, dismiss]);

	const openForButton = useCallback(
		(button: HTMLButtonElement) => {
			const lineEl = button.closest<HTMLElement>("[data-ko-line]");
			const lineId = lineEl?.dataset.koLine;
			const idx = Number.parseInt(button.dataset.koIdx ?? "", 10);
			if (!lineId || Number.isNaN(idx)) return;
			const line = linesRef.current.get(lineId);
			const token = line?.tokens[idx];
			if (!line || !line.wordTooltip || !token?.word || !token.gloss) return;
			cancelClose();
			const prevTrigger = activeRef.current?.triggerEl;
			if (prevTrigger && prevTrigger !== button) {
				prevTrigger.classList.remove("active");
				prevTrigger.removeAttribute("aria-expanded");
			}
			button.classList.add("active");
			button.setAttribute("aria-expanded", "true");
			const next: ActiveWordState = {
				lineId,
				idx,
				triggerEl: button,
				pos: computeAnchorPos(button.getBoundingClientRect(), {
					minSpace: 170,
					halfWidth: 145,
					gap: 8,
				}),
			};
			activeRef.current = next;
			triggerRef.current = button;
			setActive(next);
		},
		[cancelClose],
	);

	useEffect(() => {
		const findWordBtn = (target: EventTarget | null) =>
			target instanceof Element ? target.closest<HTMLButtonElement>("button[data-ko-idx]") : null;

		const onMouseOver = (e: MouseEvent) => {
			const btn = findWordBtn(e.target);
			if (btn) openForButton(btn);
		};
		const onMouseOut = (e: MouseEvent) => {
			const btn = findWordBtn(e.target);
			if (!btn || activeRef.current?.triggerEl !== btn) return;
			const nextHovered = e.relatedTarget as Node | null;
			if (nextHovered && dialogRef.current?.contains(nextHovered)) return;
			scheduleClose();
		};
		const onPointerDown = (e: Event) => {
			if (findWordBtn(e.target)) pointerDownRef.current = true;
		};
		const onFocusIn = (e: FocusEvent) => {
			const btn = findWordBtn(e.target);
			if (!btn) return;
			cancelClose();
			if (pointerDownRef.current || suppressFocusOpenRef.current) return;
			openForButton(btn);
		};
		const onFocusOut = (e: FocusEvent) => {
			const btn = findWordBtn(e.target);
			if (!btn || activeRef.current?.triggerEl !== btn) return;
			pointerDownRef.current = false;
			const nextFocused = e.relatedTarget as Node | null;
			if (nextFocused && dialogRef.current?.contains(nextFocused)) return;
			dismiss(false);
		};
		const onClick = (e: MouseEvent) => {
			const btn = findWordBtn(e.target);
			if (!btn) return;
			pointerDownRef.current = false;
			const selection = typeof window !== "undefined" ? window.getSelection() : null;
			if (
				selection &&
				!selection.isCollapsed &&
				typeof selection.containsNode === "function" &&
				selection.containsNode(btn, true)
			) {
				return;
			}
			const lineId = btn.closest<HTMLElement>("[data-ko-line]")?.dataset.koLine;
			const idx = Number.parseInt(btn.dataset.koIdx ?? "", 10);
			const line = lineId ? linesRef.current.get(lineId) : undefined;
			const token = line?.tokens[idx];
			if (!line || !token) return;
			if (token.footnoteId && line.onSelectFootnote) {
				line.onSelectFootnote(token.footnoteId);
			} else if (line.wordTooltip) {
				if (activeRef.current?.triggerEl === btn) dismiss(false);
				else openForButton(btn);
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Tab" || e.shiftKey) return;
			const cur = activeRef.current;
			if (!cur || document.activeElement !== cur.triggerEl || !dialogRef.current) return;
			const firstFocusable = dialogRef.current.querySelector<HTMLElement>("button:not([disabled])");
			if (firstFocusable) {
				e.preventDefault();
				firstFocusable.focus();
			}
		};

		document.addEventListener("mouseover", onMouseOver);
		document.addEventListener("mouseout", onMouseOut);
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("focusin", onFocusIn);
		document.addEventListener("focusout", onFocusOut);
		document.addEventListener("click", onClick);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			cancelClose();
			document.removeEventListener("mouseover", onMouseOver);
			document.removeEventListener("mouseout", onMouseOut);
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("focusin", onFocusIn);
			document.removeEventListener("focusout", onFocusOut);
			document.removeEventListener("click", onClick);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [openForButton, scheduleClose, cancelClose, dismiss]);

	const handleDismissFromListeners = useCallback(() => {
		const hadFocusInside = Boolean(
			activeRef.current &&
			(document.activeElement === activeRef.current.triggerEl ||
				dialogRef.current?.contains(document.activeElement)),
		);
		dismiss(hadFocusInside);
	}, [dismiss]);

	useDismissListeners(active !== null, {
		refs: [triggerRef, dialogRef],
		onDismiss: handleDismissFromListeners,
		onScroll: true,
		onResize: true,
	});

	const registerLine = useCallback((lineId: string, entry: RegisteredLine) => {
		linesRef.current.set(lineId, entry);
	}, []);
	const unregisterLine = useCallback(
		(lineId: string) => {
			linesRef.current.delete(lineId);
			if (activeRef.current?.lineId === lineId) dismiss(false);
		},
		[dismiss],
	);
	const updateLine = useCallback(
		(lineId: string, entry: RegisteredLine) => {
			linesRef.current.set(lineId, entry);
			if (activeRef.current?.lineId === lineId) {
				if (!entry.wordTooltip) dismiss(false);
				else setRevision((r) => r + 1);
			}
		},
		[dismiss],
	);

	const activeLine = active ? linesRef.current.get(active.lineId) : undefined;
	const activeToken = active && activeLine ? activeLine.tokens[active.idx] : undefined;

	const ctxValue = useMemo<WordPopoverContextValue>(
		() => ({ registerLine, unregisterLine, updateLine }),
		[registerLine, unregisterLine, updateLine],
	);

	const saveLemma = activeToken ? activeToken.lemma || activeToken.word : "";
	const isSaved = Boolean(activeLine?.savedWordIds?.has(makeSavedWordId(saveLemma)));
	const handleToggleSave =
		activeLine?.onToggleSaveWord && activeToken
			? () =>
					activeLine.onToggleSaveWord?.({
						lemma: saveLemma,
						gloss: activeToken.gloss,
						hanja: activeToken.hanja,
						pos: activeToken.pos,
						grammarNote: activeToken.grammarNote,
						bookNumber: activeLine.passageRef?.bookNumber,
						chapter: activeLine.passageRef?.chapter,
						verse: activeLine.verseNumber,
					})
			: undefined;

	return (
		<WordPopoverContext.Provider value={ctxValue}>
			{children}
			{active && activeLine && activeToken && typeof document !== "undefined" && (
				<KoreanWordPopoverDialog
					token={activeToken}
					pos={active.pos}
					triggerEl={active.triggerEl}
					dialogRef={dialogRef}
					isSaved={isSaved}
					onToggleSave={handleToggleSave}
					onMouseEnter={cancelClose}
					onDismiss={dismiss}
					onSelectFootnote={activeLine.onSelectFootnote}
				/>
			)}
		</WordPopoverContext.Provider>
	);
}

export function KoreanTokensLine({
	verseNumber,
	passageRef,
	tokens,
	koHighlights = [],
	wordTooltip = true,
	savedWordIds,
	onToggleSaveWord,
	onSelectFootnote,
}: {
	verseNumber: number;
	passageRef?: { bookNumber: number; chapter: number };
	tokens: readonly GlossToken[];
	koHighlights?: readonly HighlightItem[];
	wordTooltip?: boolean;
	savedWordIds?: ReadonlySet<string>;
	onToggleSaveWord?: (input: SaveWordInput) => void;
	onSelectFootnote?: (footnoteId: string) => void;
}) {
	const ctx = useContext(WordPopoverContext);
	const lineId = useId();
	const entryRef = useRef<RegisteredLine>({
		tokens,
		verseNumber,
		passageRef,
		wordTooltip,
		savedWordIds,
		onToggleSaveWord,
		onSelectFootnote,
	});
	entryRef.current = {
		tokens,
		verseNumber,
		passageRef,
		wordTooltip,
		savedWordIds,
		onToggleSaveWord,
		onSelectFootnote,
	};

	useEffect(() => {
		if (!ctx) return;
		ctx.registerLine(lineId, entryRef.current);
		return () => ctx.unregisterLine(lineId);
	}, [ctx, lineId]);

	useEffect(() => {
		ctx?.updateLine(lineId, entryRef.current);
	}, [
		ctx,
		lineId,
		tokens,
		verseNumber,
		passageRef,
		wordTooltip,
		savedWordIds,
		onToggleSaveWord,
		onSelectFootnote,
	]);

	const seenTokenCounts = new Map<string, number>();
	let koOffset = 0;

	return (
		<span className="ko-tokens-line" data-ko-line={lineId}>
			{tokens.map((token, idx) => {
				const occurrence = seenTokenCounts.get(token.raw) ?? 0;
				seenTokenCounts.set(token.raw, occurrence + 1);
				const spaceNode = idx > 0 ? renderHighlightedText(" ", koOffset, koHighlights) : null;
				if (idx > 0) koOffset += 1;
				const tokenOffset = koOffset;
				koOffset += token.raw.length;

				if (!token.word || !token.gloss) {
					return (
						<span key={`${verseNumber}-${token.raw}-${occurrence}`}>
							{spaceNode}
							<span>{renderHighlightedText(token.raw, tokenOffset, koHighlights)}</span>
						</span>
					);
				}

				const wordOffset = tokenOffset + token.leadPunct.length;
				const trailOffset = wordOffset + token.word.length;

				return (
					<span key={`${verseNumber}-${token.raw}-${occurrence}`}>
						{spaceNode}
						<span className="ko-token-wrap">
							{renderHighlightedText(token.leadPunct, tokenOffset, koHighlights)}
							<button
								type="button"
								data-ko-idx={idx}
								className={`ko-word-btn ${token.matched ? "has-gloss" : ""}`.trim()}
							>
								{renderHighlightedText(token.word, wordOffset, koHighlights)}
							</button>
							{renderHighlightedText(token.trailPunct, trailOffset, koHighlights)}
						</span>
					</span>
				);
			})}
		</span>
	);
}
