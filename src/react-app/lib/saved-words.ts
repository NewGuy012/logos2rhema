import { formatPassageRefBilingual } from "../../shared/books";
import {
	type SavedWordItem,
	type SaveWordInput,
	WORD_POS_VALUES,
	type WordPos,
} from "../../shared/types";
import {
	dedupeStoredItems,
	finiteTimestamp,
	isOneOf,
	MAX_STORED_ITEMS,
	parseStoredBookChapter,
	parseStoredVerse,
	readStoredItems,
	sanitizeStoredText,
	writeJsonStorage,
} from "./storage";

export const SAVED_WORDS_STORAGE_KEY = "logos.reader.savedWords.v1";

const MAX_LEMMA_LEN = 64;
const MAX_GLOSS_LEN = 200;
const MAX_HANJA_LEN = 32;
const MAX_GRAMMAR_NOTE_LEN = 120;

export function makeSavedWordId(lemma: string): string {
	return sanitizeStoredText(lemma, MAX_LEMMA_LEN) ?? "";
}

function sanitizeWordPos(value: unknown): WordPos | undefined {
	return isOneOf(value, WORD_POS_VALUES) ? value : undefined;
}

function toSafeSavedWordRecord(input: SaveWordInput, createdAt: number): SavedWordItem | null {
	const lemma = sanitizeStoredText(input.lemma, MAX_LEMMA_LEN);
	const gloss = sanitizeStoredText(input.gloss, MAX_GLOSS_LEN);
	if (!lemma || !gloss) return null;

	const record: SavedWordItem = {
		id: lemma,
		lemma,
		gloss,
		createdAt,
	};

	const hanja = sanitizeStoredText(input.hanja, MAX_HANJA_LEN);
	if (hanja) record.hanja = hanja;

	const pos = sanitizeWordPos(input.pos);
	if (pos) record.pos = pos;

	const grammarNote = sanitizeStoredText(input.grammarNote, MAX_GRAMMAR_NOTE_LEN);
	if (grammarNote) record.grammarNote = grammarNote;

	const ref = parseStoredBookChapter({
		bookNumber: input.bookNumber,
		chapter: input.chapter,
	});
	if (ref) {
		record.bookNumber = ref.book.number;
		record.chapter = ref.chapter;
		const verse = parseStoredVerse(input.verse);
		if (verse !== undefined) {
			record.verse = verse;
		}
	}

	return record;
}

function parseUnknownSavedWord(entry: unknown): SavedWordItem | null {
	if (!entry || typeof entry !== "object") return null;
	const rec = entry as Record<string, unknown>;
	return toSafeSavedWordRecord(
		{
			lemma: typeof rec.lemma === "string" ? rec.lemma : "",
			gloss: typeof rec.gloss === "string" ? rec.gloss : "",
			hanja: typeof rec.hanja === "string" ? rec.hanja : undefined,
			pos: rec.pos as WordPos | undefined,
			grammarNote: typeof rec.grammarNote === "string" ? rec.grammarNote : undefined,
			bookNumber: typeof rec.bookNumber === "number" ? rec.bookNumber : undefined,
			chapter: typeof rec.chapter === "number" ? rec.chapter : undefined,
			verse: typeof rec.verse === "number" ? rec.verse : undefined,
		},
		finiteTimestamp(rec.createdAt),
	);
}

export function readStoredSavedWords(): SavedWordItem[] {
	return readStoredItems(SAVED_WORDS_STORAGE_KEY, parseUnknownSavedWord);
}

export function writeStoredSavedWords(items: readonly SavedWordItem[]): void {
	writeJsonStorage(SAVED_WORDS_STORAGE_KEY, dedupeStoredItems(items, parseUnknownSavedWord));
}

export function removeSavedWord(items: readonly SavedWordItem[], id: string): SavedWordItem[] {
	return items.filter((item) => item.id !== id);
}

export function toggleSavedWord(
	items: readonly SavedWordItem[],
	input: SaveWordInput,
	now = Date.now(),
): { items: SavedWordItem[]; added: boolean } {
	const candidate = toSafeSavedWordRecord(input, now);
	if (!candidate) return { items: [...items], added: false };
	if (items.some((item) => item.id === candidate.id)) {
		return { items: removeSavedWord(items, candidate.id), added: false };
	}
	return {
		items: [candidate, ...items].slice(0, MAX_STORED_ITEMS),
		added: true,
	};
}

export function formatSavedWordRef(
	item: Pick<SavedWordItem, "bookNumber" | "chapter" | "verse">,
): { refEn: string; refKo: string } | null {
	if (item.bookNumber === undefined || item.chapter === undefined) return null;
	return formatPassageRefBilingual(item.bookNumber, item.chapter, item.verse);
}
