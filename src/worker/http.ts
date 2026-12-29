import { MAX_VERSE_NUMBER } from "../shared/books";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface EsvPassageOptions {
	bookEn: string;
	chapter: number;
	chaptersInBook: number;
	verseStart?: number;
	verseEnd?: number;
}

export interface ByteRangeSpec {
	offset?: number;
	length?: number;
	suffix?: number;
}

export const ESV_API_BASE = "https://api.esv.org/v3/passage";

const DEFAULT_TIMEOUT_MS = 6000;

export function esvAuthHeaders(apiKey: string, accept: string): Record<string, string> {
	return { Authorization: `Token ${apiKey}`, Accept: accept };
}

export function formatVerseRangeSlug(verseStart: number, verseEnd?: number): string {
	return verseEnd !== undefined && verseEnd > verseStart
		? `${verseStart}-${verseEnd}`
		: String(verseStart);
}

export function formatEsvPassageQuery(options: EsvPassageOptions): string {
	if (options.verseStart !== undefined) {
		const rangeStr = formatVerseRangeSlug(options.verseStart, options.verseEnd);
		return options.chaptersInBook === 1
			? `${options.bookEn} ${rangeStr}`
			: `${options.bookEn} ${options.chapter}:${rangeStr}`;
	}
	// Single-chapter books need the bare book name: "Jude 1" selects verse 1 only, and "Jude 1:1-99" returns 400 on audio.
	return options.chaptersInBook === 1 ? options.bookEn : `${options.bookEn} ${options.chapter}`;
}

export function parsePositiveInt(
	raw: string | undefined,
	min = 1,
	max = MAX_VERSE_NUMBER,
): number | null {
	if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
	const val = Number.parseInt(raw, 10);
	return Number.isSafeInteger(val) && val >= min && val <= max ? val : null;
}

export function clampByteRange(
	range: ByteRangeSpec,
	size: number,
): { offset: number; length: number } {
	if (range.suffix !== undefined) {
		const length = size > 0 && range.suffix > 0 ? Math.min(range.suffix, size) : 0;
		return { offset: size - length, length };
	}
	const offset = range.offset ?? 0;
	if (offset < 0 || offset >= size) {
		return { offset, length: 0 };
	}
	const maxLen = size - offset;
	const length = range.length !== undefined ? Math.max(0, Math.min(range.length, maxLen)) : maxLen;
	return { offset, length };
}

export function cancelBody(
	target: { body?: ReadableStream<Uint8Array> | null } | null | undefined,
): void {
	target?.body?.cancel?.().catch(() => {});
}

export async function fetchHeadersWithTimeout(
	fetcher: FetchLike,
	input: string | URL,
	init: RequestInit = {},
	timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetcher(input, { ...init, signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
}

export async function readJsonWithLimit(response: Response, maxBytes: number): Promise<unknown> {
	const rawLen = response.headers.get("content-length");
	const contentLen = rawLen !== null && rawLen.trim() !== "" ? Number(rawLen) : Number.NaN;
	if (Number.isFinite(contentLen) && contentLen > maxBytes) {
		cancelBody(response);
		throw new Error("Upstream response exceeded size limit");
	}
	if (!response.body) {
		const text = await response.text();
		if (new TextEncoder().encode(text).byteLength > maxBytes) {
			throw new Error("Upstream response exceeded size limit");
		}
		return JSON.parse(text) as unknown;
	}
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maxBytes) {
				throw new Error("Upstream response exceeded size limit");
			}
			chunks.push(value);
		}
	} catch (err) {
		reader.cancel().catch(() => {});
		throw err;
	}
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return JSON.parse(new TextDecoder().decode(merged)) as unknown;
}

type FetchJsonResult =
	| { status: "ok"; data: Record<string, unknown> }
	| { status: "not_found" }
	| { status: "rate_limited" }
	| { status: "error" };

export async function fetchJsonObject(
	fetcher: FetchLike,
	url: string,
	options: {
		headers?: HeadersInit;
		maxBytes: number;
		timeoutMs?: number;
	},
): Promise<FetchJsonResult> {
	try {
		const response = await fetcher(url, {
			headers: options.headers,
			// Workers rejects redirect: "error" with TypeError; manual + !response.ok rejects 3xx safely.
			redirect: "manual",
			signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
		});
		if (response.status === 404) {
			cancelBody(response);
			return { status: "not_found" };
		}
		if (response.status === 429) {
			cancelBody(response);
			return { status: "rate_limited" };
		}
		if (!response.ok) {
			cancelBody(response);
			return { status: "error" };
		}
		const payload = await readJsonWithLimit(response, options.maxBytes);
		if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
			return { status: "error" };
		}
		return { status: "ok", data: payload as Record<string, unknown> };
	} catch {
		return { status: "error" };
	}
}
