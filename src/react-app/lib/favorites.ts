import { formatPassageRefBilingual } from "../../shared/books";
import type { FavoriteItem } from "../../shared/types";
import {
	finiteTimestamp,
	MAX_STORED_ITEMS,
	parseStoredVerse,
	readStoredCollection,
	sanitizeStoredText,
	writeJsonStorage,
} from "./storage";

export const FAVORITES_STORAGE_KEY = "logos.reader.favorites.v1";

export function makeFavoriteId(bookNumber: number, chapter: number, verse?: number): string {
	return verse !== undefined ? `${bookNumber}:${chapter}:${verse}` : `${bookNumber}:${chapter}`;
}

export function readStoredFavorites(): FavoriteItem[] {
	return readStoredCollection(FAVORITES_STORAGE_KEY, (rec, bookNumber, chapter) => {
		const verse = parseStoredVerse(rec.verse);
		return {
			id: makeFavoriteId(bookNumber, chapter, verse),
			bookNumber,
			chapter,
			verse,
			koText: sanitizeStoredText(rec.koText, 140, true),
			createdAt: finiteTimestamp(rec.createdAt),
		};
	});
}

export function writeStoredFavorites(items: FavoriteItem[]): void {
	writeJsonStorage(FAVORITES_STORAGE_KEY, items.slice(0, MAX_STORED_ITEMS));
}

export function toggleFavoriteItem(
	items: FavoriteItem[],
	input: {
		bookNumber: number;
		chapter: number;
		verse?: number;
		koText?: string | null;
	},
): FavoriteItem[] {
	const id = makeFavoriteId(input.bookNumber, input.chapter, input.verse);
	if (items.some((item) => item.id === id)) {
		return items.filter((item) => item.id !== id);
	}
	const nextItem: FavoriteItem = {
		id,
		bookNumber: input.bookNumber,
		chapter: input.chapter,
		verse: input.verse,
		koText: sanitizeStoredText(input.koText, 140, true),
		createdAt: Date.now(),
	};
	return [nextItem, ...items].slice(0, MAX_STORED_ITEMS);
}

export function formatFavoriteLabel(item: FavoriteItem): {
	refEn: string;
	refKo: string;
	kind: "chapter" | "verse";
} {
	return {
		...formatPassageRefBilingual(item.bookNumber, item.chapter, item.verse),
		kind: item.verse !== undefined ? "verse" : "chapter",
	};
}
