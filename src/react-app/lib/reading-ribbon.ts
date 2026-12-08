import { formatPassageRefBilingual, getBookOrDefault } from "../../shared/books";
import type { ReadingRibbon } from "../../shared/types";
import {
	finiteTimestamp,
	parseStoredBookChapter,
	parseStoredVerse,
	readJsonStorage,
	removeStorageItem,
	writeJsonStorage,
} from "./storage";

export const READING_RIBBON_STORAGE_KEY = "logos.reader.readingRibbon.v1";

export function parseReadingRibbon(raw: unknown): ReadingRibbon | null {
	if (!raw || typeof raw !== "object") return null;
	const rec = raw as Record<string, unknown>;
	const ref = parseStoredBookChapter(rec);
	if (!ref) return null;
	const verse = parseStoredVerse(rec.verse);
	if (verse === undefined) return null;
	return {
		bookNumber: ref.book.number,
		chapter: ref.chapter,
		verse,
		updatedAt: finiteTimestamp(rec.updatedAt),
	};
}

export function readStoredReadingRibbon(): ReadingRibbon | null {
	return parseReadingRibbon(readJsonStorage(READING_RIBBON_STORAGE_KEY));
}

export function writeStoredReadingRibbon(ribbon: ReadingRibbon | null): void {
	const safe = parseReadingRibbon(ribbon);
	if (!safe) {
		removeStorageItem(READING_RIBBON_STORAGE_KEY);
		return;
	}
	writeJsonStorage(READING_RIBBON_STORAGE_KEY, safe);
}

export function isReadingRibbonAt(
	ribbon: ReadingRibbon | null,
	bookNumber: number,
	chapter: number,
	verse: number,
): boolean {
	return Boolean(
		ribbon &&
		ribbon.bookNumber === bookNumber &&
		ribbon.chapter === chapter &&
		ribbon.verse === verse,
	);
}

export function toggleReadingRibbon(
	current: ReadingRibbon | null,
	input: { bookNumber: number; chapter: number; verse: number },
	now = Date.now(),
): ReadingRibbon | null {
	const candidate = parseReadingRibbon({ ...input, updatedAt: now });
	if (!candidate) return current;
	if (isReadingRibbonAt(current, candidate.bookNumber, candidate.chapter, candidate.verse)) {
		return null;
	}
	return candidate;
}

export function formatReadingRibbonLabel(ribbon: ReadingRibbon): {
	shortEn: string;
	refEn: string;
	refKo: string;
} {
	const book = getBookOrDefault(ribbon.bookNumber);
	return {
		shortEn: `${book.enShort} ${ribbon.chapter}:${ribbon.verse}`,
		...formatPassageRefBilingual(ribbon.bookNumber, ribbon.chapter, ribbon.verse),
	};
}
