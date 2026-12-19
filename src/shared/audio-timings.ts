export const SUPERTONIC_TRACK_ID = "custom:krv:supertonic";
export const SUPERTONIC_TRACK_LABEL = "개역한글 · AI 낭독 (Supertonic 3)";
export const SUPERTONIC_TRACK_ATTRIBUTION = "AI 낭독 · Supertonic 3";
export const SUPERTONIC_COMPACT_BADGE = "AI 낭독";
export const SUPERTONIC_MOBILE_BADGE = "AI 낭독 · Supertonic";
export const SUPERTONIC_LICENSE_NAME = "BigScience OpenRAIL-M";
export const SUPERTONIC_LICENSE_URL =
	"https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE";
export const AUDIO_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";

export function hasVerseTimings(
	timings: Record<number, number> | undefined,
): timings is Record<number, number> {
	return Boolean(timings && Object.keys(timings).length > 0);
}

export function normalizeVerseTimings(raw: unknown): Record<number, number> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const timings: Record<number, number> = {};
	let count = 0;
	for (const [vStr, sec] of Object.entries(raw as Record<string, unknown>)) {
		if (!/^[1-9]\d*$/.test(vStr)) continue;
		const vNum = Number.parseInt(vStr, 10);
		if (
			Number.isSafeInteger(vNum) &&
			vNum >= 1 &&
			typeof sec === "number" &&
			Number.isFinite(sec) &&
			sec >= 0
		) {
			timings[vNum] = sec;
			count++;
		}
	}
	return count > 0 ? timings : undefined;
}

const NEXT_VERSE_STOP_LEAD_SEC = 0.12;
const MIN_VERSE_SLICE_SEC = 0.25;

export function resolveVerseAtTime(
	timings: Record<number, number> | undefined,
	seconds: number,
): number | null {
	if (!hasVerseTimings(timings)) return null;
	let current: number | null = null;
	let bestTime = -1;
	for (const [vStr, startSec] of Object.entries(timings)) {
		const vNum = Number.parseInt(vStr, 10);
		if (!Number.isNaN(vNum) && startSec <= seconds + 0.25 && startSec >= bestTime) {
			bestTime = startSec;
			current = vNum;
		}
	}
	return current;
}

export function resolveTimeForVerse(
	timings: Record<number, number> | undefined,
	verseNumber: number,
): number | null {
	if (!hasVerseTimings(timings)) return null;
	const map = timings;
	if (typeof map[verseNumber] === "number") return map[verseNumber];
	// Walk backward to nearest preceding timed verse if a verse was merged in metadata.
	let bestVerse = -1;
	let bestTime: number | null = null;
	for (const [vStr, startSec] of Object.entries(map)) {
		const vNum = Number.parseInt(vStr, 10);
		if (!Number.isNaN(vNum) && vNum <= verseNumber && vNum > bestVerse) {
			bestVerse = vNum;
			bestTime = startSec;
		}
	}
	return bestTime;
}

export function resolveVerseSliceBounds(
	timings: Record<number, number> | undefined,
	verseStart: number,
	verseEnd = verseStart,
): { startSec: number; stopAtSec: number | null } | null {
	if (!hasVerseTimings(timings)) return null;
	const startSec = resolveTimeForVerse(timings, verseStart);
	if (startSec === null) return null;

	const effectiveEnd = Math.max(verseStart, verseEnd);
	let nextVerse = Number.POSITIVE_INFINITY;
	let nextStartSec: number | null = null;
	for (const [vStr, sec] of Object.entries(timings)) {
		const vNum = Number.parseInt(vStr, 10);
		if (!Number.isNaN(vNum) && vNum > effectiveEnd && vNum < nextVerse && sec > startSec) {
			nextVerse = vNum;
			nextStartSec = sec;
		}
	}

	const stopAtSec =
		nextStartSec !== null
			? Math.max(startSec + MIN_VERSE_SLICE_SEC, nextStartSec - NEXT_VERSE_STOP_LEAD_SEC)
			: null;
	return { startSec, stopAtSec };
}
