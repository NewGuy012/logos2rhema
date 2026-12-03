import {
	formatPassageRefBilingual,
	MAX_VERSE_NUMBER,
	resolveBookChapter,
} from "../../shared/books";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type { StackOrder } from "../components/VerseBlock";

export interface BilingualCopyVerse {
	verse: number;
	enText: string | null;
	koText: string | null;
}

/** Formats one or more aligned verses as a clean bilingual quote with attribution. */
export function formatBilingualCopyText({
	bookNumber,
	chapter,
	verses,
	stackOrder = "en-first",
}: {
	bookNumber: number;
	chapter: number;
	verses: readonly BilingualCopyVerse[];
	stackOrder?: StackOrder;
}): string {
	const ordered = [...verses].sort((a, b) => a.verse - b.verse);
	if (ordered.length === 0) return "";

	const enParts: Array<{ verse: number; text: string }> = [];
	const koParts: Array<{ verse: number; text: string }> = [];
	for (const v of ordered) {
		const en = v.enText?.trim();
		if (en) enParts.push({ verse: v.verse, text: en });
		const ko = v.koText?.trim();
		if (ko) koParts.push({ verse: v.verse, text: ko });
	}
	if (enParts.length === 0 && koParts.length === 0) return "";

	const isMultiVerse = ordered.length > 1;
	const joinParts = (parts: ReadonlyArray<{ verse: number; text: string }>) =>
		isMultiVerse ? parts.map((p) => `${p.verse} ${p.text}`).join(" ") : (parts[0]?.text ?? "");

	const enBlock = joinParts(enParts);
	const koBlock = joinParts(koParts);
	const lines = (stackOrder === "ko-first" ? [koBlock, enBlock] : [enBlock, koBlock]).filter(
		Boolean,
	);

	const verseStart = ordered[0].verse;
	const verseEnd = ordered[ordered.length - 1].verse;
	const { refEn, refKo } = formatPassageRefBilingual(
		bookNumber,
		chapter,
		verseStart,
		verseEnd > verseStart ? verseEnd : undefined,
	);

	const attribution =
		enBlock && koBlock
			? `${CANONICAL_BIBLES.en.code} / ${CANONICAL_BIBLES.ko.code}`
			: enBlock
				? CANONICAL_BIBLES.en.code
				: CANONICAL_BIBLES.ko.code;

	return [...lines, `— ${refEn} · ${refKo} (${attribution})`].join("\n");
}

/** Builds a canonical hash URL (`#/USFM/CH` or `#/USFM/CH/V`) matching App routing. */
export function buildPassageShareUrl(
	bookNumber: number,
	chapter: number,
	verse?: number,
	baseHref?: string,
): string {
	const { book, chapter: clampedChapter } = resolveBookChapter(bookNumber, chapter);
	const hashPath =
		verse !== undefined && Number.isInteger(verse) && verse >= 1 && verse <= MAX_VERSE_NUMBER
			? `#/${book.usfm}/${clampedChapter}/${verse}`
			: `#/${book.usfm}/${clampedChapter}`;
	const href = baseHref ?? (typeof window !== "undefined" ? window.location.href : "");
	if (!href) return hashPath;
	const hashIdx = href.indexOf("#");
	const originPath = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
	return `${originPath}${hashPath}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
	if (!text) return false;
	if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall back to execCommand when Clipboard API is unavailable or blocked.
		}
	}
	if (typeof document === "undefined" || !document.body) return false;
	const textarea = document.createElement("textarea");
	textarea.value = text;
	textarea.setAttribute("readonly", "");
	textarea.style.position = "fixed";
	textarea.style.top = "-9999px";
	textarea.style.left = "-9999px";
	textarea.style.opacity = "0";
	const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	document.body.appendChild(textarea);
	try {
		textarea.select();
		textarea.setSelectionRange(0, text.length);
		return typeof document.execCommand === "function" && document.execCommand("copy");
	} catch {
		return false;
	} finally {
		textarea.remove();
		prevFocus?.focus?.({ preventScroll: true });
	}
}
