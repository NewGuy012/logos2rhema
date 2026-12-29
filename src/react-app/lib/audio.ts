export const MIN_PLAYBACK_SPEED = 0.1;
export const MAX_PLAYBACK_SPEED = 2.0;
export const PLAYBACK_SPEEDS = [0.5, 1, 1.25, 1.5, 1.75, 2] as const;

type StopPlaybackFn = () => void;

let activePlaybackClaim: { id: symbol; stop: StopPlaybackFn } | null = null;

/** Ensures only one chapter audio, verse slice, or speech utterance plays at a time. */
export function claimAudioPlayback(id: symbol, stop: StopPlaybackFn): void {
	if (activePlaybackClaim && activePlaybackClaim.id !== id) {
		const prev = activePlaybackClaim;
		activePlaybackClaim = null;
		prev.stop();
	}
	activePlaybackClaim = { id, stop };
}

export function releaseAudioPlayback(id: symbol): void {
	if (activePlaybackClaim?.id === id) {
		activePlaybackClaim = null;
	}
}

function roundPlaybackRate(rate: number): number {
	return Math.round(rate * 100) / 100;
}

export function normalizePlaybackRate(rate: number): number | null {
	if (!Number.isFinite(rate)) return null;
	const clamped = Math.min(MAX_PLAYBACK_SPEED, Math.max(MIN_PLAYBACK_SPEED, rate));
	return roundPlaybackRate(clamped);
}

export function parseCustomPlaybackRate(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed) || parsed < MIN_PLAYBACK_SPEED || parsed > MAX_PLAYBACK_SPEED) {
		return null;
	}
	return roundPlaybackRate(parsed);
}

export function applyPlaybackRate(audio: HTMLAudioElement, rate: number): void {
	audio.defaultPlaybackRate = rate;
	audio.playbackRate = rate;
	if ("preservesPitch" in audio) {
		audio.preservesPitch = true;
	}
}

export function safeSetCurrentTime(audio: HTMLAudioElement, seconds: number): number {
	const max =
		Number.isFinite(audio.duration) && audio.duration > 0
			? audio.duration
			: Number.POSITIVE_INFINITY;
	const clamped = Math.max(0, Math.min(seconds, max));
	try {
		audio.currentTime = clamped;
	} catch {
		/* audio element may reject seek before metadata loads */
	}
	return clamped;
}

export function clearAudioSource(audio: HTMLAudioElement): void {
	audio.pause();
	audio.removeAttribute("src");
	audio.load();
}

export function attachAudioListeners(
	audio: HTMLAudioElement,
	handlers: Record<string, () => void>,
): () => void {
	for (const [evt, fn] of Object.entries(handlers)) audio.addEventListener(evt, fn);
	return () => {
		for (const [evt, fn] of Object.entries(handlers)) audio.removeEventListener(evt, fn);
	};
}

export interface AudioTimeSnapshot {
	currentTime: number;
	duration: number;
}

export interface AudioTimeStore {
	subscribe: (listener: () => void) => () => void;
	getSnapshot: () => AudioTimeSnapshot;
}
