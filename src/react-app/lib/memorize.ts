import { MAX_PASSAGE_VERSE_SPAN, normalizeVerseRef } from "../../shared/books";
import type { FavoriteItem, MemorizeCard, VerseRef } from "../../shared/types";
import type { MemorizeStarterPack } from "./memorize-packs";
import {
	finiteTimestamp,
	MAX_STORED_ITEMS,
	readStoredCollection,
	writeJsonStorage,
} from "./storage";

export const MEMORIZE_CARDS_STORAGE_KEY = "logos.memorize.cards.v1";

export function makeMemorizeCardId(
	bookNumber: number,
	chapter: number,
	verseStart: number,
	verseEnd?: number,
): string {
	return verseEnd !== undefined && verseEnd > verseStart
		? `${bookNumber}:${chapter}:${verseStart}-${verseEnd}`
		: `${bookNumber}:${chapter}:${verseStart}`;
}

function toSafeCardRecord(card: MemorizeCard): MemorizeCard {
	const out: MemorizeCard = {
		id: card.id,
		bookNumber: card.bookNumber,
		chapter: card.chapter,
		verseStart: card.verseStart,
		createdAt: card.createdAt,
	};
	if (card.verseEnd !== undefined && card.verseEnd > card.verseStart) {
		out.verseEnd = card.verseEnd;
	}
	return out;
}

export function readStoredMemorizeCards(): MemorizeCard[] {
	return readStoredCollection<MemorizeCard>(
		MEMORIZE_CARDS_STORAGE_KEY,
		(rec, bookNumber, chapter) => {
			if (typeof rec.verseStart !== "number") return null;
			const verseEnd = typeof rec.verseEnd === "number" ? rec.verseEnd : undefined;
			const ref = normalizeVerseRef(
				{ bookNumber, chapter, verseStart: rec.verseStart, verseEnd },
				MAX_PASSAGE_VERSE_SPAN,
			);
			if (!ref) return null;

			return toSafeCardRecord({
				id: makeMemorizeCardId(ref.bookNumber, ref.chapter, ref.verseStart, ref.verseEnd),
				...ref,
				createdAt: finiteTimestamp(rec.createdAt),
			});
		},
	);
}

export function writeStoredMemorizeCards(cards: readonly MemorizeCard[]): void {
	writeJsonStorage(
		MEMORIZE_CARDS_STORAGE_KEY,
		cards.slice(0, MAX_STORED_ITEMS).map(toSafeCardRecord),
	);
}

function createMemorizeCard(input: VerseRef, now = Date.now()): MemorizeCard | null {
	const ref = normalizeVerseRef(input, MAX_PASSAGE_VERSE_SPAN);
	if (!ref) return null;
	return toSafeCardRecord({
		id: makeMemorizeCardId(ref.bookNumber, ref.chapter, ref.verseStart, ref.verseEnd),
		...ref,
		createdAt: now,
	});
}

export function addMemorizeCard(
	cards: readonly MemorizeCard[],
	input: VerseRef,
	now = Date.now(),
): { cards: MemorizeCard[]; added: boolean; card: MemorizeCard | null } {
	const candidate = createMemorizeCard(input, now);
	if (!candidate) return { cards: [...cards], added: false, card: null };
	const existing = cards.find((c) => c.id === candidate.id);
	if (existing) {
		return { cards: [...cards], added: false, card: existing };
	}
	return {
		cards: [candidate, ...cards].slice(0, MAX_STORED_ITEMS),
		added: true,
		card: candidate,
	};
}

export function removeMemorizeCard(cards: readonly MemorizeCard[], id: string): MemorizeCard[] {
	return cards.filter((c) => c.id !== id);
}

export function toggleMemorizeCard(
	cards: readonly MemorizeCard[],
	input: VerseRef,
	now = Date.now(),
): { cards: MemorizeCard[]; added: boolean } {
	const candidate = createMemorizeCard(input, now);
	if (!candidate) return { cards: [...cards], added: false };
	if (cards.some((c) => c.id === candidate.id)) {
		return { cards: removeMemorizeCard(cards, candidate.id), added: false };
	}
	return { cards: [candidate, ...cards].slice(0, MAX_STORED_ITEMS), added: true };
}

function addRefsToDeck(
	cards: readonly MemorizeCard[],
	refs: readonly VerseRef[],
	now: number,
): { cards: MemorizeCard[]; addedCount: number } {
	const existingIds = new Set(cards.map((c) => c.id));
	const added: MemorizeCard[] = [];
	for (const ref of refs) {
		const candidate = createMemorizeCard(ref, now);
		if (!candidate || existingIds.has(candidate.id)) continue;
		existingIds.add(candidate.id);
		added.push(candidate);
	}
	const next = [...added, ...cards].slice(0, MAX_STORED_ITEMS);
	return { cards: next, addedCount: Math.min(added.length, MAX_STORED_ITEMS) };
}

export function addStarterPackToDeck(
	cards: readonly MemorizeCard[],
	pack: MemorizeStarterPack,
	now = Date.now(),
): { cards: MemorizeCard[]; addedCount: number } {
	return addRefsToDeck(cards, pack.refs, now);
}

export function importBookmarksToDeck(
	cards: readonly MemorizeCard[],
	favorites: readonly FavoriteItem[],
	now = Date.now(),
): { cards: MemorizeCard[]; addedCount: number } {
	return addRefsToDeck(
		cards,
		favorites
			.filter((fav): fav is FavoriteItem & { verse: number } => fav.verse !== undefined)
			.map((fav) => ({ bookNumber: fav.bookNumber, chapter: fav.chapter, verseStart: fav.verse })),
		now,
	);
}
