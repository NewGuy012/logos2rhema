import {
	hasVerseTimings,
	normalizeVerseTimings,
	SUPERTONIC_TRACK_ID,
} from "../../shared/audio-timings";
import { getBookByNumber, MAX_PASSAGE_VERSE_SPAN, normalizeVerseRef } from "../../shared/books";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type {
	AudioTrackOption,
	BookAudioTimingsData,
	BookBibleData,
	BookMeta,
	ChapterAudioResponse,
	ChapterCommentaryResponse,
	ChapterTextResponse,
	CommentaryId,
	LexiconMap,
	TranslationLanguage,
	VerseEntry,
} from "../../shared/types";
export { alignChapterVerses, EMPTY_ANALYSIS } from "./align-chapter";

const MAX_COMMENTARY_CACHE_ENTRIES = 50;
const MAX_AUDIO_META_CACHE_ENTRIES = 64;
export const MAX_ESV_CACHED_VERSES = 400;
const STATIC_TIMINGS_DIR_BY_TRACK_ID = new Map<string, string>([
	[SUPERTONIC_TRACK_ID, "krv-supertonic"],
]);
interface SharedFetchTask<T> {
	promise: Promise<T>;
	controller: AbortController;
	consumers: number;
	settled: boolean;
}

interface EsvCacheEntry {
	bookNumber: number;
	chapter: number;
	verseStart?: number;
	verseEnd?: number;
	verses: VerseEntry[];
}

const bundledBookCache = new Map<string, SharedFetchTask<BookBibleData>>();
const esvCache = new Map<string, EsvCacheEntry>();
const esvInFlightCache = new Map<string, SharedFetchTask<VerseEntry[]>>();
const bundledTimingsCache = new Map<string, SharedFetchTask<BookAudioTimingsData | null>>();
const commentaryCache = new Map<string, SharedFetchTask<ChapterCommentaryResponse>>();
const commentaryValueCache = new Map<string, ChapterCommentaryResponse>();
const audioMetaCache = new Map<string, ChapterAudioResponse>();
const audioMetaInFlight = new Map<
	string,
	SharedFetchTask<ChapterAudioResponse & { failed?: boolean }>
>();
const lexiconCache = new Map<string, SharedFetchTask<LexiconMap>>();

export function clearLoaderCaches(): void {
	bundledBookCache.clear();
	esvCache.clear();
	esvInFlightCache.clear();
	bundledTimingsCache.clear();
	commentaryCache.clear();
	commentaryValueCache.clear();
	audioMetaCache.clear();
	audioMetaInFlight.clear();
	lexiconCache.clear();
}

export function peekCachedCommentary(
	commentaryId: CommentaryId,
	usfm: string,
	chapter: number,
): ChapterCommentaryResponse | undefined {
	return commentaryValueCache.get(`${commentaryId}:${usfm}:${chapter}`);
}

export function getEsvCacheStats(): { chapters: number; verses: number } {
	let chapters = 0;
	let verses = 0;
	for (const entry of esvCache.values()) {
		if (entry.verseStart === undefined) chapters++;
		verses += entry.verses.length;
	}
	return { chapters, verses };
}

function touchEsvEntry(key: string, entry: EsvCacheEntry): VerseEntry[] {
	esvCache.delete(key);
	esvCache.set(key, entry);
	return entry.verses;
}

function prepareEsvCacheSpace(book: BookMeta, chapter: number, incomingLength: number): boolean {
	if (incomingLength > MAX_ESV_CACHED_VERSES) return false;

	// Never cache more than half of any multi-chapter book (Crossway ESV compliance cap).
	if (book.chapters > 1) {
		const maxBookChapters = Math.floor(book.chapters / 2);
		const recentChapters = new Set<number>();
		for (const entry of esvCache.values()) {
			if (entry.bookNumber === book.number) {
				recentChapters.delete(entry.chapter);
				recentChapters.add(entry.chapter);
			}
		}
		if (!recentChapters.has(chapter)) {
			while (recentChapters.size >= maxBookChapters) {
				const oldestCh = recentChapters.values().next().value;
				if (oldestCh === undefined) break;
				recentChapters.delete(oldestCh);
				for (const [k, entry] of esvCache.entries()) {
					if (entry.bookNumber === book.number && entry.chapter === oldestCh) {
						esvCache.delete(k);
					}
				}
			}
		}
	}

	let totalVerses = getEsvCacheStats().verses;
	while (totalVerses + incomingLength > MAX_ESV_CACHED_VERSES) {
		const oldest = esvCache.entries().next();
		if (oldest.done) break;
		esvCache.delete(oldest.value[0]);
		totalVerses -= oldest.value[1].verses.length;
	}
	return true;
}

function cacheEsvEntry(
	book: BookMeta,
	chapter: number,
	verses: VerseEntry[],
	range?: { start: number; end: number },
): void {
	const key = range
		? `${book.usfm}:${chapter}:${range.start}-${range.end}`
		: `${book.usfm}:${chapter}`;
	esvCache.delete(key);
	for (const [k, entry] of esvCache.entries()) {
		if (entry.bookNumber !== book.number || entry.chapter !== chapter) continue;
		const subsumed =
			!range ||
			(entry.verseStart !== undefined &&
				entry.verseEnd !== undefined &&
				entry.verseStart >= range.start &&
				entry.verseEnd <= range.end);
		if (subsumed) esvCache.delete(k);
	}
	if (!prepareEsvCacheSpace(book, chapter, verses.length)) return;
	esvCache.set(key, {
		bookNumber: book.number,
		chapter,
		verseStart: range?.start,
		verseEnd: range?.end,
		verses,
	});
}

function toError(reason: unknown): Error {
	return reason instanceof Error ? reason : new Error(String(reason));
}

function createAbortError(signal: AbortSignal): Error {
	return signal.reason !== undefined
		? toError(signal.reason)
		: new DOMException("The operation was aborted.", "AbortError");
}

function subscribeTask<T>(
	cache: Map<string, SharedFetchTask<T>>,
	key: string,
	task: SharedFetchTask<T>,
	signal: AbortSignal,
): Promise<T> {
	const cancelIfUnused = () => {
		if (task.consumers === 0 && !task.settled) {
			if (cache.get(key) === task) cache.delete(key);
			task.controller.abort(signal.reason);
		}
	};

	task.consumers++;
	return new Promise<T>((resolve, reject) => {
		let finished = false;
		const finish = (): boolean => {
			if (finished) return false;
			finished = true;
			signal.removeEventListener("abort", onAbort);
			task.consumers--;
			return true;
		};
		const onAbort = () => {
			if (!finish()) return;
			cancelIfUnused();
			reject(createAbortError(signal));
		};
		signal.addEventListener("abort", onAbort, { once: true });
		task.promise.then(
			(value) => {
				if (finish()) resolve(value);
			},
			(err) => {
				if (finish()) reject(toError(err));
			},
		);
	});
}

function cachedFetch<T>(
	cache: Map<string, SharedFetchTask<T>>,
	key: string,
	loader: (signal: AbortSignal) => Promise<T>,
	options?: {
		signal?: AbortSignal;
		maxEntries?: number;
		evictOnSettle?: boolean;
	},
): Promise<T> {
	const signal = options?.signal;
	if (signal?.aborted) {
		return Promise.reject(createAbortError(signal));
	}

	let task = cache.get(key);
	if (task) {
		if (options?.maxEntries) {
			cache.delete(key);
			cache.set(key, task);
		}
	} else {
		if (options?.maxEntries && cache.size >= options.maxEntries) {
			const oldestKey = cache.keys().next().value;
			if (oldestKey) cache.delete(oldestKey);
		}
		const controller = new AbortController();
		const created: SharedFetchTask<T> = {
			controller,
			consumers: 0,
			settled: false,
			promise: null!,
		};
		let rawPromise: Promise<T>;
		try {
			rawPromise = loader(controller.signal);
		} catch (err) {
			rawPromise = Promise.reject(toError(err));
		}
		const promise = rawPromise.then(
			(value) => {
				created.settled = true;
				if (options?.evictOnSettle && cache.get(key) === created) {
					cache.delete(key);
				}
				return value;
			},
			(err) => {
				created.settled = true;
				if (cache.get(key) === created) {
					cache.delete(key);
				}
				throw err;
			},
		);
		promise.catch(() => {});
		created.promise = promise;
		cache.set(key, created);
		task = created;
	}

	if (!signal) {
		task.consumers++;
		return task.promise;
	}
	return subscribeTask(cache, key, task, signal);
}

function isCommentaryResponse(value: unknown): value is ChapterCommentaryResponse {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const rec = value as Record<string, unknown>;
	if (!Array.isArray(rec.entries)) return false;
	return rec.entries.every(
		(entry) =>
			Boolean(entry) &&
			typeof entry === "object" &&
			typeof (entry as Record<string, unknown>).id === "string" &&
			typeof (entry as Record<string, unknown>).verseStart === "number" &&
			Array.isArray((entry as Record<string, unknown>).paragraphs),
	);
}

async function readApiError(res: Response, fallback: string): Promise<string> {
	try {
		const payload = (await res.json()) as { error?: unknown };
		if (typeof payload?.error === "string" && payload.error) return payload.error;
	} catch {
		/* fall back to caller message on non-JSON error body */
	}
	return fallback;
}

export function loadLexicon(signal?: AbortSignal): Promise<LexiconMap> {
	return cachedFetch(
		lexiconCache,
		"lexicon",
		async (internalSignal) => {
			const res = await fetch("/data/lexicon.json", { signal: internalSignal });
			if (!res.ok) throw new Error("Failed to load lexicon");
			const payload: unknown = await res.json();
			if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
				throw new Error("Invalid lexicon payload");
			}
			return payload as LexiconMap;
		},
		{ signal },
	);
}

function fetchEsvVerses(
	book: BookMeta,
	chapter: number,
	url: string,
	key: string,
	signal?: AbortSignal,
	range?: { start: number; end: number },
): Promise<VerseEntry[]> {
	return cachedFetch(
		esvInFlightCache,
		key,
		async (internalSignal) => {
			const res = await fetch(url, { signal: internalSignal });
			if (!res.ok) {
				throw new Error(await readApiError(res, `Failed to load esv ${key}`));
			}
			const payload = (await res.json()) as Partial<ChapterTextResponse>;
			const raw = Array.isArray(payload?.verses) ? payload.verses : [];
			const verses = range
				? raw.filter((v) => v.verse >= range.start && v.verse <= range.end)
				: raw;
			if (verses.length > 0) cacheEsvEntry(book, chapter, verses, range);
			return verses;
		},
		{ signal, evictOnSettle: true },
	);
}

export async function loadTranslationChapter(
	translationId: string,
	bookNumber: number,
	chapter: number,
	signal?: AbortSignal,
): Promise<VerseEntry[]> {
	const book = getBookByNumber(bookNumber);
	if (!book) throw new Error(`Unknown book number ${bookNumber}`);

	if (translationId === CANONICAL_BIBLES.en.id) {
		if (signal?.aborted) {
			throw createAbortError(signal);
		}
		const key = `${book.usfm}:${chapter}`;
		const cached = esvCache.get(key);
		if (cached) return touchEsvEntry(key, cached);
		return fetchEsvVerses(
			book,
			chapter,
			`/api/esv/${encodeURIComponent(book.usfm)}/${chapter}`,
			key,
			signal,
		);
	}

	const data = await cachedFetch(
		bundledBookCache,
		`${translationId}:${book.usfm}`,
		async (internalSignal) => {
			const res = await fetch(
				`/data/bibles/${encodeURIComponent(translationId)}/${encodeURIComponent(book.usfm)}.json`,
				{ signal: internalSignal },
			);
			if (!res.ok) throw new Error(`Failed to load ${translationId} ${book.usfm}`);
			const parsed = (await res.json()) as Partial<BookBibleData>;
			if (!parsed || typeof parsed !== "object" || !parsed.chapters) {
				throw new Error(`Invalid chapter data for ${translationId} ${book.usfm}`);
			}
			return parsed as BookBibleData;
		},
		{ signal },
	);
	const verses = data.chapters[String(chapter)];
	return Array.isArray(verses) ? verses : [];
}

export async function loadTranslationPassage(
	translationId: string,
	bookNumber: number,
	chapter: number,
	verseStart: number,
	verseEnd = verseStart,
	signal?: AbortSignal,
): Promise<VerseEntry[]> {
	const book = getBookByNumber(bookNumber);
	if (!book) throw new Error(`Unknown book number ${bookNumber}`);
	const normalized = normalizeVerseRef(
		{ bookNumber, chapter, verseStart, verseEnd },
		MAX_PASSAGE_VERSE_SPAN,
	);
	if (!normalized) {
		throw new Error(`Invalid passage reference ${book.usfm} ${chapter}:${verseStart}-${verseEnd}`);
	}
	const end = normalized.verseEnd ?? normalized.verseStart;
	const filterRange = (list: VerseEntry[]) =>
		list.filter((v) => v.verse >= normalized.verseStart && v.verse <= end);

	if (translationId !== CANONICAL_BIBLES.en.id) {
		const verses = await loadTranslationChapter(translationId, bookNumber, chapter, signal);
		return filterRange(verses);
	}

	if (signal?.aborted) {
		throw createAbortError(signal);
	}

	const chapterKey = `${book.usfm}:${chapter}`;
	const cachedChapter = esvCache.get(chapterKey);
	if (cachedChapter) {
		return filterRange(touchEsvEntry(chapterKey, cachedChapter));
	}

	for (const [k, entry] of esvCache.entries()) {
		if (
			entry.bookNumber === book.number &&
			entry.chapter === chapter &&
			entry.verseStart !== undefined &&
			entry.verseEnd !== undefined &&
			entry.verseStart <= normalized.verseStart &&
			entry.verseEnd >= end
		) {
			return filterRange(touchEsvEntry(k, entry));
		}
	}

	const verseSpec =
		end > normalized.verseStart ? `${normalized.verseStart}-${end}` : String(normalized.verseStart);
	return fetchEsvVerses(
		book,
		chapter,
		`/api/esv/${encodeURIComponent(book.usfm)}/${chapter}/${encodeURIComponent(verseSpec)}`,
		`${chapterKey}:${normalized.verseStart}-${end}`,
		signal,
		{ start: normalized.verseStart, end },
	);
}

function fetchStaticBookTimings(
	timingsKey: string,
	usfm: string,
	signal?: AbortSignal,
): Promise<BookAudioTimingsData | null> {
	return cachedFetch(
		bundledTimingsCache,
		`${timingsKey}:${usfm}`,
		async (internalSignal) => {
			const res = await fetch(
				`/data/timings/${encodeURIComponent(timingsKey)}/${encodeURIComponent(usfm)}.json`,
				{ signal: internalSignal },
			);
			if (res.status === 404) return null;
			if (!res.ok) throw new Error(`Failed to load timings ${usfm}`);
			return (await res.json()) as BookAudioTimingsData;
		},
		{ signal },
	).catch(() => null);
}

export async function loadSyncedChapterAudio(options: {
	usfm: string;
	chapter: number;
	language?: TranslationLanguage;
	verseRange?: string;
	signal?: AbortSignal;
}): Promise<ChapterAudioResponse & { failed?: boolean }> {
	const cacheKey = `${options.usfm}:${options.chapter}:${options.language ?? "all"}:${options.verseRange ?? ""}`;
	const cached = audioMetaCache.get(cacheKey);
	if (cached) {
		audioMetaCache.delete(cacheKey);
		audioMetaCache.set(cacheKey, cached);
		return cached;
	}
	try {
		return await cachedFetch(
			audioMetaInFlight,
			cacheKey,
			async (internalSignal) => {
				const baseUrl = `/api/audio/${encodeURIComponent(options.usfm)}/${options.chapter}`;
				const params = new URLSearchParams();
				if (options.language) params.set("lang", options.language);
				if (options.verseRange) params.set("verses", options.verseRange);
				const query = params.toString();
				const url = query ? `${baseUrl}?${query}` : baseUrl;
				const res = await fetch(url, { signal: internalSignal });
				if (!res.ok) return { tracks: [], failed: true };
				const payload = (await res.json()) as Partial<ChapterAudioResponse>;
				const rawTracks = Array.isArray(payload?.tracks)
					? payload.tracks.filter(
							(t): t is AudioTrackOption =>
								Boolean(t) &&
								typeof t === "object" &&
								typeof t.id === "string" &&
								typeof t.url === "string",
						)
					: [];
				if (internalSignal.aborted) return { tracks: [] };
				let timingsMissing = false;
				const tracks = await Promise.all(
					rawTracks.map(async (track) => {
						if (hasVerseTimings(track.verseTimings)) return track;
						const timingsDir = STATIC_TIMINGS_DIR_BY_TRACK_ID.get(track.id);
						if (!timingsDir) return track;

						const bookTimings = await fetchStaticBookTimings(
							timingsDir,
							options.usfm,
							internalSignal,
						);
						const chapterTimings = normalizeVerseTimings(
							bookTimings?.chapters?.[String(options.chapter)],
						);
						if (!chapterTimings) {
							timingsMissing = true;
							return track;
						}
						return { ...track, verseTimings: chapterTimings };
					}),
				);
				if (internalSignal.aborted) return { tracks: [] };
				const result: ChapterAudioResponse = { tracks };
				if (tracks.length > 0 && !timingsMissing) {
					if (audioMetaCache.size >= MAX_AUDIO_META_CACHE_ENTRIES) {
						const oldest = audioMetaCache.keys().next().value;
						if (oldest) audioMetaCache.delete(oldest);
					}
					audioMetaCache.set(cacheKey, result);
				}
				return result;
			},
			{ signal: options.signal, evictOnSettle: true },
		);
	} catch {
		return options.signal?.aborted ? { tracks: [] } : { tracks: [], failed: true };
	}
}

export function loadChapterCommentary(options: {
	commentaryId: CommentaryId;
	usfm: string;
	chapter: number;
	signal?: AbortSignal;
}): Promise<ChapterCommentaryResponse> {
	const key = `${options.commentaryId}:${options.usfm}:${options.chapter}`;
	const url = `/api/commentary/${encodeURIComponent(options.commentaryId)}/${encodeURIComponent(options.usfm)}/${options.chapter}`;
	return cachedFetch(
		commentaryCache,
		key,
		async (internalSignal) => {
			const res = await fetch(url, { signal: internalSignal });
			if (!res.ok) {
				throw new Error(await readApiError(res, "Unable to load commentary."));
			}
			const parsed: unknown = await res.json();
			if (!isCommentaryResponse(parsed)) {
				throw new Error("Invalid commentary response.");
			}
			if (commentaryValueCache.size >= MAX_COMMENTARY_CACHE_ENTRIES) {
				const oldest = commentaryValueCache.keys().next().value;
				if (oldest) commentaryValueCache.delete(oldest);
			}
			commentaryValueCache.set(key, parsed);
			return parsed;
		},
		{ signal: options.signal, maxEntries: MAX_COMMENTARY_CACHE_ENTRIES },
	);
}
