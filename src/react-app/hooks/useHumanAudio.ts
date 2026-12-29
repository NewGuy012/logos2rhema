import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import {
	hasVerseTimings,
	resolveTimeForVerse,
	resolveVerseAtTime,
} from "../../shared/audio-timings";
import type { AudioTrackOption, TranslationLanguage } from "../../shared/types";
import { isSafeAudioSrc } from "../../shared/url";
import {
	applyPlaybackRate,
	attachAudioListeners,
	type AudioTimeSnapshot,
	type AudioTimeStore,
	claimAudioPlayback,
	clearAudioSource,
	normalizePlaybackRate,
	releaseAudioPlayback,
	safeSetCurrentTime,
} from "../lib/audio";
import { loadSyncedChapterAudio } from "../lib/bible-loader";

export function useAudioTime(store: AudioTimeStore): AudioTimeSnapshot {
	return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

const EMPTY_TRACKS: AudioTrackOption[] = [];
const EMPTY_LANGS: ReadonlySet<TranslationLanguage> = new Set();

interface ChapterTracksState {
	chapterKey: string;
	tracks: AudioTrackOption[];
	fetchedLangs: ReadonlySet<TranslationLanguage>;
	failedLangs: ReadonlySet<TranslationLanguage>;
}

function mergeChapterTracks(
	existing: AudioTrackOption[],
	incoming: AudioTrackOption[],
	requestedLang?: TranslationLanguage,
): AudioTrackOption[] {
	if (!requestedLang) return incoming;
	const replacedLangs = new Set<TranslationLanguage>([
		requestedLang,
		...incoming.map((t) => t.language),
	]);
	return [...existing.filter((t) => !replacedLangs.has(t.language)), ...incoming];
}

export function useChapterAudioTracks(
	usfm: string,
	chapter: number,
	enabled = true,
	preferredLang: TranslationLanguage = "ko",
) {
	const [retrySeq, setRetrySeq] = useState(0);
	const [state, setState] = useState<ChapterTracksState>({
		chapterKey: "",
		tracks: EMPTY_TRACKS,
		fetchedLangs: EMPTY_LANGS,
		failedLangs: EMPTY_LANGS,
	});

	const chapterKey = `${usfm}:${chapter}`;
	const isCurrentChapter = state.chapterKey === chapterKey;
	const tracks = isCurrentChapter ? state.tracks : EMPTY_TRACKS;
	const fetchedLangs = isCurrentChapter ? state.fetchedLangs : EMPTY_LANGS;
	const failedLangs = isCurrentChapter ? state.failedLangs : EMPTY_LANGS;
	const isValidChapter = Boolean(usfm) && Number.isInteger(chapter) && chapter >= 1;
	const hasFailed = failedLangs.has(preferredLang);
	const needsFetch = enabled && isValidChapter && !fetchedLangs.has(preferredLang) && !hasFailed;
	const requestedLang: TranslationLanguage | undefined =
		preferredLang === "ko" ? "ko" : fetchedLangs.has("ko") ? "en" : undefined;

	useEffect(() => {
		if (!needsFetch) return;
		const controller = new AbortController();
		void loadSyncedChapterAudio({
			usfm,
			chapter,
			language: requestedLang,
			signal: controller.signal,
		}).then((res) => {
			if (controller.signal.aborted) return;
			setState((prev) => {
				const sameChapter = prev.chapterKey === chapterKey;
				const prevTracks = sameChapter ? prev.tracks : EMPTY_TRACKS;
				const prevLangs = sameChapter ? prev.fetchedLangs : EMPTY_LANGS;
				const prevFailed = sameChapter ? prev.failedLangs : EMPTY_LANGS;
				if (res.failed) {
					const nextFailed = new Set(prevFailed);
					nextFailed.add(preferredLang);
					return {
						chapterKey,
						tracks: prevTracks,
						fetchedLangs: prevLangs,
						failedLangs: nextFailed,
					};
				}
				const nextLangs = new Set(prevLangs);
				const nextFailed = new Set(prevFailed);
				if (requestedLang) {
					nextLangs.add(requestedLang);
					nextFailed.delete(requestedLang);
				} else {
					nextLangs.add("ko");
					nextLangs.add("en");
					nextFailed.clear();
				}
				return {
					chapterKey,
					tracks: mergeChapterTracks(prevTracks, res.tracks, requestedLang),
					fetchedLangs: nextLangs,
					failedLangs: nextFailed,
				};
			});
		});
		return () => controller.abort();
	}, [needsFetch, usfm, chapter, chapterKey, requestedLang, preferredLang, retrySeq]);

	const retryTracks = useCallback(() => {
		setState((prev) => {
			if (prev.chapterKey !== chapterKey || !prev.failedLangs.has(preferredLang)) return prev;
			const nextFailed = new Set(prev.failedLangs);
			nextFailed.delete(preferredLang);
			return { ...prev, failedLangs: nextFailed };
		});
		setRetrySeq((s) => s + 1);
	}, [chapterKey, preferredLang]);

	return {
		tracks,
		loadingTracks: needsFetch,
		trackError: hasFailed ? "Audio track list could not be loaded." : null,
		retryTracks,
	};
}

interface UseHumanAudioOptions {
	tracks: AudioTrackOption[];
	chapterKey?: string;
	isLoadingTracks?: boolean;
	preferredLang?: TranslationLanguage;
	onPreferredLangChange?: (lang: TranslationLanguage) => void;
	playbackRate?: number;
	onPlaybackRateChange?: (rate: number) => void;
	visibleVerse?: number;
	autoSync?: boolean;
	isolateTime?: boolean;
	onChapterEnded?: () => boolean;
}

export function useHumanAudio({
	tracks,
	chapterKey,
	isLoadingTracks = false,
	preferredLang: controlledLang,
	onPreferredLangChange,
	playbackRate: controlledRate,
	onPlaybackRateChange,
	visibleVerse = 1,
	autoSync = true,
	isolateTime = false,
	onChapterEnded,
}: UseHumanAudioOptions) {
	const claimIdRef = useRef<symbol | null>(null);
	if (claimIdRef.current === null) claimIdRef.current = Symbol("human-audio");

	const audioRef = useRef<HTMLAudioElement | null>(null);
	const shouldAutoPlayOnTrackSwapRef = useRef(false);
	const autoAdvancingChapterRef = useRef(false);
	const pendingSyncRef = useRef<{ verse: number; forLangSwap: boolean } | null>(null);
	const playSeqRef = useRef(0);
	const prevChapterKeyRef = useRef(chapterKey);

	const [uncontrolledLang, setUncontrolledLang] = useState<TranslationLanguage>("ko");
	const preferredLang = controlledLang ?? uncontrolledLang;
	const [uncontrolledRate, setUncontrolledRate] = useState(1.0);
	const playbackRate = controlledRate ?? uncontrolledRate;

	const [isPlaying, setIsPlaying] = useState(false);
	const isPlayingRef = useRef(false);
	const [isLoading, setIsLoading] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const [activeVerse, setActiveVerse] = useState<number | null>(null);
	const [isFollowingAudio, setIsFollowingAudio] = useState(true);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	const timeSnapRef = useRef<AudioTimeSnapshot>({ currentTime: 0, duration: 0 });
	const timeListenersRef = useRef<Set<() => void>>(new Set());
	const timeStore = useMemo<AudioTimeStore>(
		() => ({
			subscribe: (listener) => {
				timeListenersRef.current.add(listener);
				return () => {
					timeListenersRef.current.delete(listener);
				};
			},
			getSnapshot: () => timeSnapRef.current,
		}),
		[],
	);

	const publishTime = useCallback(
		(nextTime: number, nextDuration: number, playingNow?: boolean) => {
			const prev = timeSnapRef.current;
			if (prev.currentTime !== nextTime || prev.duration !== nextDuration) {
				timeSnapRef.current = { currentTime: nextTime, duration: nextDuration };
				for (const listener of timeListenersRef.current) listener();
			}
			if (!isolateTime) {
				setCurrentTime((cur) => (cur === nextTime ? cur : nextTime));
				setDuration((cur) => (cur === nextDuration ? cur : nextDuration));
			}
			const isNowPlaying = playingNow ?? isPlayingRef.current;
			const nextVerse = isNowPlaying
				? resolveVerseAtTime(latestRef.current.activeTrack?.verseTimings, nextTime)
				: null;
			setActiveVerse((cur) => (cur === nextVerse ? cur : nextVerse));
		},
		[isolateTime],
	);

	const activeTrack = useMemo(
		() => tracks.find((t) => t.language === preferredLang) ?? null,
		[tracks, preferredLang],
	);

	const latest = {
		onChapterEnded,
		visibleVerse,
		autoSync,
		isLoadingTracks,
		preferredLang,
		playbackRate,
		activeTrack,
		isPlaying,
		activeVerse,
		publishTime,
	};
	const latestRef = useRef(latest);
	latestRef.current = latest;

	// Clear stale language-swap intent when user manually navigates to a different chapter mid-fetch.
	useEffect(() => {
		if (chapterKey === undefined || prevChapterKeyRef.current === chapterKey) return;
		prevChapterKeyRef.current = chapterKey;
		if (autoAdvancingChapterRef.current) {
			autoAdvancingChapterRef.current = false;
			return;
		}
		shouldAutoPlayOnTrackSwapRef.current = false;
		pendingSyncRef.current = null;
		if (audioRef.current) audioRef.current.muted = false;
	}, [chapterKey]);

	const pause = useCallback(() => {
		shouldAutoPlayOnTrackSwapRef.current = false;
		autoAdvancingChapterRef.current = false;
		playSeqRef.current++;
		const claimId = claimIdRef.current;
		if (claimId) releaseAudioPlayback(claimId);
		const audio = audioRef.current;
		if (audio) {
			audio.pause();
			audio.muted = false;
		}
		setIsLoading(false);
	}, []);
	const pauseRef = useRef(pause);
	pauseRef.current = pause;

	useEffect(() => {
		if (typeof Audio === "undefined") return;
		const audio = new Audio();
		audio.preload = "metadata";
		audioRef.current = audio;

		const readDuration = () =>
			Number.isFinite(audio.duration) && audio.duration > 0
				? audio.duration
				: timeSnapRef.current.duration;

		const applyPendingVerseSeek = () => {
			const pending = pendingSyncRef.current;
			if (pending === null) return;
			const track = latestRef.current.activeTrack;
			let nextSec = timeSnapRef.current.currentTime;
			if (hasVerseTimings(track?.verseTimings)) {
				const targetSec = resolveTimeForVerse(track.verseTimings, pending.verse);
				if (targetSec !== null) {
					nextSec = safeSetCurrentTime(audio, targetSec);
				}
			}
			pendingSyncRef.current = null;
			audio.muted = false;
			latestRef.current.publishTime(nextSec, readDuration());
		};
		const handlers: Record<string, () => void> = {
			loadedmetadata: () => {
				applyPlaybackRate(audio, latestRef.current.playbackRate);
				latestRef.current.publishTime(audio.currentTime || 0, readDuration());
				applyPendingVerseSeek();
			},
			timeupdate: () => {
				if (pendingSyncRef.current === null) {
					latestRef.current.publishTime(audio.currentTime || 0, readDuration());
				}
			},
			durationchange: () => {
				const nextDur = Number.isFinite(audio.duration) ? audio.duration : 0;
				latestRef.current.publishTime(timeSnapRef.current.currentTime, nextDur);
			},
			play: () => {
				const claimId = claimIdRef.current;
				if (claimId) claimAudioPlayback(claimId, () => pauseRef.current());
				applyPlaybackRate(audio, latestRef.current.playbackRate);
				isPlayingRef.current = true;
				setIsPlaying(true);
				setIsLoading(false);
				setErrorMessage(null);
				latestRef.current.publishTime(audio.currentTime || 0, readDuration(), true);
			},
			pause: () => {
				const claimId = claimIdRef.current;
				if (claimId) releaseAudioPlayback(claimId);
				isPlayingRef.current = false;
				setIsPlaying(false);
				setIsLoading(false);
				setActiveVerse(null);
			},
			waiting: () => setIsLoading(true),
			canplay: () => {
				setIsLoading(false);
				latestRef.current.publishTime(timeSnapRef.current.currentTime, readDuration());
				applyPendingVerseSeek();
			},
			ended: () => {
				const claimId = claimIdRef.current;
				if (claimId) releaseAudioPlayback(claimId);
				isPlayingRef.current = false;
				setIsPlaying(false);
				setActiveVerse(null);
				if (latestRef.current.onChapterEnded?.()) {
					shouldAutoPlayOnTrackSwapRef.current = true;
					autoAdvancingChapterRef.current = true;
					pendingSyncRef.current = null;
				}
			},
			error: () => {
				if (!audio.getAttribute("src")) return;
				const claimId = claimIdRef.current;
				if (claimId) releaseAudioPlayback(claimId);
				pendingSyncRef.current = null;
				audio.muted = false;
				isPlayingRef.current = false;
				setIsPlaying(false);
				setIsLoading(false);
				setActiveVerse(null);
				setErrorMessage(
					/audio_renderer_error|audio render error/i.test(audio.error?.message ?? "")
						? "Audio output failed. Check system sound and tap Play to retry."
						: "Audio stream could not be loaded for this chapter.",
				);
			},
		};

		const detach = attachAudioListeners(audio, handlers);
		const claimId = claimIdRef.current;
		return () => {
			if (claimId) releaseAudioPlayback(claimId);
			detach();
			clearAudioSource(audio);
			audioRef.current = null;
		};
	}, []);

	const playAudio = useCallback((audio: HTMLAudioElement, blockedMessage?: string) => {
		const claimId = claimIdRef.current;
		if (claimId) claimAudioPlayback(claimId, () => pauseRef.current());
		const seq = ++playSeqRef.current;
		setErrorMessage(null);
		setIsLoading(true);
		audio.play().catch((err: unknown) => {
			if (audioRef.current !== audio || seq !== playSeqRef.current) return;
			if (claimId) releaseAudioPlayback(claimId);
			audio.muted = false;
			setIsLoading(false);
			setIsPlaying(false);
			setActiveVerse(null);
			if (err instanceof Error && err.name === "AbortError") return;
			if (blockedMessage) setErrorMessage(blockedMessage);
		});
	}, []);

	const activeTrackKey = activeTrack ? `${activeTrack.id}|${activeTrack.url}` : "";

	// Sync audio src when activeTrack changes without resetting position on speed changes.
	useEffect(() => {
		const audio = audioRef.current;
		if (!audio) return;

		latestRef.current.publishTime(0, 0, false);
		setErrorMessage(null);
		setIsFollowingAudio(true);

		if (pendingSyncRef.current && !pendingSyncRef.current.forLangSwap) {
			pendingSyncRef.current = null;
		}
		const track = latestRef.current.activeTrack;
		if (!track?.url || !isSafeAudioSrc(track.url)) {
			if (!latestRef.current.isLoadingTracks) {
				shouldAutoPlayOnTrackSwapRef.current = false;
				pendingSyncRef.current = null;
			}
			playSeqRef.current++;
			audio.muted = false;
			clearAudioSource(audio);
			const claimId = claimIdRef.current;
			if (claimId) releaseAudioPlayback(claimId);
			setIsPlaying(false);
			setIsLoading(false);
			setActiveVerse(null);
			if (track?.url) {
				setErrorMessage("Audio stream URL was rejected.");
			}
			return;
		}

		const srcChanged = audio.getAttribute("src") !== track.url;
		if (!hasVerseTimings(track.verseTimings)) {
			pendingSyncRef.current = null;
			audio.muted = false;
		} else if (pendingSyncRef.current?.forLangSwap) {
			pendingSyncRef.current = { verse: pendingSyncRef.current.verse, forLangSwap: false };
			audio.muted = srcChanged || (typeof audio.readyState === "number" && audio.readyState < 1);
		}

		const resumePlayback = shouldAutoPlayOnTrackSwapRef.current;
		shouldAutoPlayOnTrackSwapRef.current = false;

		if (srcChanged) {
			audio.src = track.url;
			audio.load();
		} else if (
			pendingSyncRef.current !== null &&
			(typeof audio.readyState !== "number" || audio.readyState >= 1) &&
			hasVerseTimings(track.verseTimings)
		) {
			const targetSec = resolveTimeForVerse(track.verseTimings, pendingSyncRef.current.verse);
			if (targetSec !== null) {
				latestRef.current.publishTime(
					safeSetCurrentTime(audio, targetSec),
					timeSnapRef.current.duration,
				);
			}
			pendingSyncRef.current = null;
			audio.muted = false;
		}
		applyPlaybackRate(audio, latestRef.current.playbackRate);

		if (resumePlayback) {
			playAudio(audio);
		} else {
			playSeqRef.current++;
			setIsPlaying(false);
			setIsLoading(false);
			setActiveVerse(null);
		}
	}, [activeTrackKey, playAudio]);

	useEffect(() => {
		if (!isLoadingTracks && !latestRef.current.activeTrack) {
			shouldAutoPlayOnTrackSwapRef.current = false;
			pendingSyncRef.current = null;
			if (audioRef.current) audioRef.current.muted = false;
		}
	}, [isLoadingTracks]);

	useEffect(() => {
		if (audioRef.current) applyPlaybackRate(audioRef.current, playbackRate);
	}, [playbackRate]);

	const seekTo = useCallback((seconds: number) => {
		const audio = audioRef.current;
		if (!audio || !Number.isFinite(seconds)) return;
		pendingSyncRef.current = null;
		audio.muted = false;
		const clamped = safeSetCurrentTime(audio, seconds);
		latestRef.current.publishTime(clamped, timeSnapRef.current.duration);
	}, []);

	const seekOrQueueVerse = useCallback(
		(verseNumber: number, targetSec: number) => {
			const audio = audioRef.current;
			if (!audio) return;
			if (typeof audio.readyState === "number" && audio.readyState < 1) {
				pendingSyncRef.current = { verse: verseNumber, forLangSwap: false };
				audio.muted = true;
				latestRef.current.publishTime(targetSec, timeSnapRef.current.duration);
			} else {
				seekTo(targetSec);
			}
		},
		[seekTo],
	);

	const togglePlay = useCallback(() => {
		const audio = audioRef.current;
		const track = latestRef.current.activeTrack;
		if (!audio || !track || !isSafeAudioSrc(track.url)) return;
		if (!audio.paused) {
			pause();
			return;
		}

		if (audio.error) {
			audio.load();
		}
		setIsFollowingAudio(true);

		if (latestRef.current.autoSync && hasVerseTimings(track.verseTimings)) {
			const targetVerse = latestRef.current.visibleVerse;
			const targetSec = resolveTimeForVerse(track.verseTimings, targetVerse);
			const verseAtAudio = resolveVerseAtTime(track.verseTimings, audio.currentTime || 0);
			const shouldSnap =
				targetSec !== null &&
				(((audio.currentTime || 0) < 0.5 && targetVerse > 1) ||
					(verseAtAudio !== null && verseAtAudio !== targetVerse));
			if (shouldSnap) seekOrQueueVerse(targetVerse, targetSec);
		}

		playAudio(audio, "Playback blocked or unavailable for this chapter.");
	}, [pause, seekOrQueueVerse, playAudio]);

	const skipBy = useCallback(
		(deltaSeconds: number) => {
			const audio = audioRef.current;
			if (audio) seekTo((audio.currentTime || 0) + deltaSeconds);
		},
		[seekTo],
	);

	const selectLanguage = useCallback(
		(lang: TranslationLanguage) => {
			const cur = latestRef.current;
			if (lang === cur.preferredLang) return;
			shouldAutoPlayOnTrackSwapRef.current = cur.isPlaying;
			autoAdvancingChapterRef.current = false;
			pendingSyncRef.current = cur.autoSync
				? { verse: cur.activeVerse ?? cur.visibleVerse, forLangSwap: true }
				: null;
			if (onPreferredLangChange) {
				onPreferredLangChange(lang);
			} else {
				setUncontrolledLang(lang);
			}
		},
		[onPreferredLangChange],
	);

	const jumpToVerse = useCallback(
		(verseNumber: number) => {
			const audio = audioRef.current;
			const track = latestRef.current.activeTrack;
			if (!audio || !track || !isSafeAudioSrc(track.url)) return false;
			const startSec = resolveTimeForVerse(track.verseTimings, verseNumber);
			if (startSec === null) return false;
			setIsFollowingAudio(true);
			seekOrQueueVerse(verseNumber, startSec);
			if (audio.paused) {
				if (audio.error) {
					audio.load();
				}
				playAudio(audio, "Playback blocked or unavailable for this chapter.");
			}
			return true;
		},
		[seekOrQueueVerse, playAudio],
	);

	const selectPlaybackRate = useCallback(
		(rate: number) => {
			const next = normalizePlaybackRate(rate);
			if (next === null) return;
			if (onPlaybackRateChange) {
				onPlaybackRateChange(next);
			} else {
				setUncontrolledRate(next);
			}
		},
		[onPlaybackRateChange],
	);

	return useMemo(
		() => ({
			preferredLang,
			activeTrack,
			activeVerse,
			isPlaying,
			isLoading,
			currentTime,
			duration,
			timeStore,
			playbackRate,
			isFollowingAudio,
			errorMessage,
			setIsFollowingAudio,
			togglePlay,
			pause,
			seekTo,
			skipBy,
			selectLanguage,
			jumpToVerse,
			setPlaybackRate: selectPlaybackRate,
		}),
		[
			preferredLang,
			activeTrack,
			activeVerse,
			isPlaying,
			isLoading,
			currentTime,
			duration,
			timeStore,
			playbackRate,
			isFollowingAudio,
			errorMessage,
			togglePlay,
			pause,
			seekTo,
			skipBy,
			selectLanguage,
			jumpToVerse,
			selectPlaybackRate,
		],
	);
}
