import { formatPassageRefBilingual, MAX_VERSE_NUMBER } from "../../shared/books";
import type { SavedWordItem, SaveWordInput, WordPos } from "../../shared/types";
import {
	finiteTimestamp,
	MAX_STORED_ITEMS,
	parseStoredBookChapter,
	readJsonStorage,
	writeJsonStorage,
} from "./storage";

export const SAVED_WORDS_STORAGE_KEY = "logos.reader.savedWords.v1";

const MAX_LEMMA_LEN = 64;
const MAX_GLOSS_LEN = 200;
const MAX_HANJA_LEN = 32;
const MAX_GRAMMAR_NOTE_LEN = 120;

const VALID_WORD_POS: ReadonlySet<WordPos> = new Set([
	"noun",
	"verb",
	"adj",
	"adv",
	"pronoun",
	"name",
	"numeral",
	"interj",
]);

export function makeSavedWordId(lemma: string): string {
	return lemma.trim().slice(0, MAX_LEMMA_LEN);
}

function sanitizeText(value: unknown, maxLen: number): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.replace(/\s+/g, " ").trim();
	return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function sanitizeWordPos(value: unknown): WordPos | undefined {
	return typeof value === "string" && VALID_WORD_POS.has(value as WordPos)
		? (value as WordPos)
		: undefined;
}

function toSafeSavedWordRecord(input: SaveWordInput, createdAt: number): SavedWordItem | null {
	const lemma = sanitizeText(input.lemma, MAX_LEMMA_LEN);
	const gloss = sanitizeText(input.gloss, MAX_GLOSS_LEN);
	if (!lemma || !gloss) return null;

	const record: SavedWordItem = {
		id: lemma,
		lemma,
		gloss,
		createdAt,
	};

	const hanja = sanitizeText(input.hanja, MAX_HANJA_LEN);
	if (hanja) record.hanja = hanja;

	const pos = sanitizeWordPos(input.pos);
	if (pos) record.pos = pos;

	const grammarNote = sanitizeText(input.grammarNote, MAX_GRAMMAR_NOTE_LEN);
	if (grammarNote) record.grammarNote = grammarNote;

	const ref = parseStoredBookChapter({
		bookNumber: input.bookNumber,
		chapter: input.chapter,
	});
	if (ref) {
		record.bookNumber = ref.book.number;
		record.chapter = ref.chapter;
		if (
			typeof input.verse === "number" &&
			Number.isInteger(input.verse) &&
			input.verse >= 1 &&
			input.verse <= MAX_VERSE_NUMBER
		) {
			record.verse = input.verse;
		}
	}

	return record;
}

export function readStoredSavedWords(): SavedWordItem[] {
	const parsed = readJsonStorage(SAVED_WORDS_STORAGE_KEY);
	if (!Array.isArray(parsed)) return [];
	const seen = new Set<string>();
	const items: SavedWordItem[] = [];

	for (const entry of parsed) {
		if (!entry || typeof entry !== "object") continue;
		const rec = entry as Record<string, unknown>;
		const item = toSafeSavedWordRecord(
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
		if (!item || seen.has(item.id)) continue;
		seen.add(item.id);
		items.push(item);
		if (items.length >= MAX_STORED_ITEMS) break;
	}

	return items;
}

export function writeStoredSavedWords(items: readonly SavedWordItem[]): void {
	const safe: SavedWordItem[] = [];
	const seen = new Set<string>();
	for (const item of items) {
		const normalized = toSafeSavedWordRecord(item, finiteTimestamp(item.createdAt));
		if (!normalized || seen.has(normalized.id)) continue;
		seen.add(normalized.id);
		safe.push(normalized);
		if (safe.length >= MAX_STORED_ITEMS) break;
	}
	writeJsonStorage(SAVED_WORDS_STORAGE_KEY, safe);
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
