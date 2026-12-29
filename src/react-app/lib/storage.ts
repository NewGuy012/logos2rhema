import { getBookByNumber, MAX_VERSE_NUMBER } from "../../shared/books";
import type { BookMeta } from "../../shared/types";

export const MAX_STORED_ITEMS = 200;

export function isOneOf<T extends string>(val: unknown, allowed: readonly T[]): val is T {
	return typeof val === "string" && (allowed as readonly string[]).includes(val);
}

export function sanitizeStoredText(
	value: unknown,
	maxLen: number,
	ellipsis = false,
): string | undefined {
	if (typeof value !== "string") return undefined;
	const normalized = value.replace(/\s+/g, " ").trim();
	if (!normalized) return undefined;
	if (normalized.length <= maxLen) return normalized;
	return ellipsis ? `${normalized.slice(0, maxLen - 1).trimEnd()}…` : normalized.slice(0, maxLen);
}

export function readJsonStorage(key: string): unknown {
	try {
		const raw = localStorage.getItem(key);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

export function writeJsonStorage(key: string, value: unknown): void {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* ignore storage quota or privacy-mode errors */
	}
}

export function removeStorageItem(key: string): void {
	try {
		localStorage.removeItem(key);
	} catch {
		/* ignore storage quota or privacy-mode errors */
	}
}

export function parseStoredVerse(value: unknown): number | undefined {
	return typeof value === "number" &&
		Number.isInteger(value) &&
		value >= 1 &&
		value <= MAX_VERSE_NUMBER
		? value
		: undefined;
}

export function parseStoredBookChapter(
	rec: Record<string, unknown>,
): { book: BookMeta; chapter: number } | null {
	const book = typeof rec.bookNumber === "number" ? getBookByNumber(rec.bookNumber) : undefined;
	if (
		!book ||
		typeof rec.chapter !== "number" ||
		!Number.isInteger(rec.chapter) ||
		rec.chapter < 1 ||
		rec.chapter > book.chapters
	) {
		return null;
	}
	return { book, chapter: rec.chapter };
}

export function dedupeStoredItems<T extends { id: string }>(
	entries: readonly unknown[],
	parseEntry: (entry: unknown) => T | null,
	limit = MAX_STORED_ITEMS,
): T[] {
	const seen = new Set<string>();
	const items: T[] = [];
	for (const entry of entries) {
		const item = parseEntry(entry);
		if (!item || seen.has(item.id)) continue;
		seen.add(item.id);
		items.push(item);
		if (items.length >= limit) break;
	}
	return items;
}

export function readStoredItems<T extends { id: string }>(
	key: string,
	parseEntry: (entry: unknown) => T | null,
): T[] {
	const parsed = readJsonStorage(key);
	return Array.isArray(parsed) ? dedupeStoredItems(parsed, parseEntry) : [];
}

export function readStoredCollection<T extends { id: string }>(
	key: string,
	parse: (rec: Record<string, unknown>, bookNumber: number, chapter: number) => T | null,
): T[] {
	return readStoredItems(key, (entry) => {
		if (!entry || typeof entry !== "object") return null;
		const rec = entry as Record<string, unknown>;
		const ref = parseStoredBookChapter(rec);
		return ref ? parse(rec, ref.book.number, ref.chapter) : null;
	});
}

export function finiteTimestamp(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
