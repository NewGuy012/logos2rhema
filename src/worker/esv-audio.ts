import type { AudioTrackOption } from "../shared/types";
import { isSafeHttpsUrl } from "../shared/url";
import {
	cancelBody,
	ESV_API_BASE,
	esvAuthHeaders,
	type EsvPassageOptions,
	fetchHeadersWithTimeout,
	type FetchLike,
	formatEsvPassageQuery,
	formatVerseRangeSlug,
} from "./http";

const ESV_AUDIO_API_BASE = `${ESV_API_BASE}/audio/`;

function isSafeEsvUrl(url: string, apiKey: string): boolean {
	return isSafeHttpsUrl(url, {
		allowedHostSuffix: ".esv.org",
		forbiddenSubstring: apiKey,
	});
}

type EsvAudioResolution =
	{ kind: "redirect"; url: string } | { kind: "stream"; response: Response };

export async function resolveEsvAudioUrl(
	apiKey: string,
	options: EsvPassageOptions,
	fetcher: FetchLike = fetch,
): Promise<EsvAudioResolution | null> {
	const query = formatEsvPassageQuery(options);
	const endpoint = `${ESV_AUDIO_API_BASE}?q=${encodeURIComponent(query)}`;

	let response: Response;
	try {
		response = await fetchHeadersWithTimeout(fetcher, endpoint, {
			headers: esvAuthHeaders(apiKey, "audio/mpeg, */*"),
			redirect: "manual",
		});
	} catch {
		return null;
	}

	if (response.status >= 300 && response.status < 400) {
		cancelBody(response);
		const location = response.headers.get("location");
		if (!location) return null;
		try {
			const resolved = new URL(location, ESV_AUDIO_API_BASE);
			return isSafeEsvUrl(resolved.href, apiKey) ? { kind: "redirect", url: resolved.href } : null;
		} catch {
			return null;
		}
	}

	if (response.ok) {
		if (response.url && !response.url.startsWith(ESV_AUDIO_API_BASE)) {
			cancelBody(response);
			return isSafeEsvUrl(response.url, apiKey) ? { kind: "redirect", url: response.url } : null;
		}
		return { kind: "stream", response };
	}

	cancelBody(response);
	return null;
}

export async function fetchEsvAudioTrack(
	apiKey: string,
	options: EsvPassageOptions & { usfm: string },
	fetcher: FetchLike = fetch,
): Promise<AudioTrackOption | null> {
	const resolved = await resolveEsvAudioUrl(apiKey, options, fetcher);
	if (!resolved) return null;

	if (resolved.kind === "stream") {
		cancelBody(resolved.response);
	}

	const rangeSlug =
		options.verseStart !== undefined
			? formatVerseRangeSlug(options.verseStart, options.verseEnd)
			: undefined;
	const streamPath = rangeSlug
		? `/api/audio/esv/${encodeURIComponent(options.usfm)}/${options.chapter}/${encodeURIComponent(rangeSlug)}`
		: `/api/audio/esv/${encodeURIComponent(options.usfm)}/${options.chapter}`;

	return {
		id: rangeSlug
			? `esv-api:${options.usfm}:${options.chapter}:${rangeSlug}`
			: `esv-api:${options.usfm}:${options.chapter}`,
		label: "David Cochran Heath (ESV)",
		language: "en",
		url: resolved.kind === "redirect" ? resolved.url : streamPath,
	};
}
