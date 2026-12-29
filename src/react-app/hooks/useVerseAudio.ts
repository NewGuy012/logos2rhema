import { useCallback, useEffect, useRef, useState } from "react";

import { resolveVerseSliceBounds } from "../../shared/audio-timings";
import type { TranslationLanguage } from "../../shared/types";
import { isSafeAudioSrc } from "../../shared/url";
import {
	attachAudioListeners,
	claimAudioPlayback,
	clearAudioSource,
	releaseAudioPlayback,
	safeSetCurrentTime,
} from "../lib/audio";
import { loadSyncedChapterAudio } from "../lib/bible-loader";
import { speakKoreanWord, stopKoreanSpeech } from "../lib/speech";

export interface VerseAudioTarget {
	usfm: string;
	chapter: number;
	verseStart: number;
	verseEnd?: number;
	language?: TranslationLanguage;
	fallbackKoText?: string;
}

export function getVerseAudioTargetKey(
	target: Pick<VerseAudioTarget, "usfm" | "chapter" | "verseStart" | "verseEnd" | "language">,
): string {
	const base = `${target.usfm}:${target.chapter}:${target.verseStart}-${target.verseEnd ?? target.verseStart}`;
	return target.language && target.language !== "ko" ? `${base}:${target.language}` : base;
}

/**
 * Plays verse-level narration: Supertonic 3 Korean chapter audio sliced to the target verse range
 * (falling back to `ko-KR` Web Speech if unavailable), or targeted Crossway ESV verse audio for English.
 */
export function useVerseAudio() {
	const claimIdRef = useRef<symbol | null>(null);
	if (claimIdRef.current === null) claimIdRef.current = Symbol("verse-audio");

	const [isPlaying, setIsPlaying] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [activeTargetKey, setActiveTargetKey] = useState<string | null>(null);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	const audioRef = useRef<HTMLAudioElement | null>(null);
	const cleanupAudioRef = useRef<(() => void) | null>(null);
	const abortRef = useRef<AbortController | null>(null);
	const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const playSeqRef = useRef(0);
	const activeTargetKeyRef = useRef<string | null>(null);
	const pendingSeekRef = useRef<number | null>(null);
	const boundsRef = useRef<{
		seq: number;
		language: TranslationLanguage;
		stopAtSec: number | null;
		fallbackKoText?: string;
	} | null>(null);

	const isPlayingRef = useRef(isPlaying);
	isPlayingRef.current = isPlaying;
	const isLoadingRef = useRef(isLoading);
	isLoadingRef.current = isLoading;

	const clearStopTimer = useCallback(() => {
		if (stopTimerRef.current !== null) {
			clearTimeout(stopTimerRef.current);
			stopTimerRef.current = null;
		}
	}, []);

	const setActiveTarget = useCallback((key: string | null) => {
		activeTargetKeyRef.current = key;
		setActiveTargetKey(key);
	}, []);

	const finishSlicePlayback = useCallback(() => {
		clearStopTimer();
		boundsRef.current = null;
		const claimId = claimIdRef.current;
		if (claimId) releaseAudioPlayback(claimId);
		if (audioRef.current) audioRef.current.pause();
		setActiveTarget(null);
		setIsPlaying(false);
		setIsLoading(false);
	}, [clearStopTimer, setActiveTarget]);

	const scheduleStopGuard = useCallback(
		(audio: HTMLAudioElement) => {
			clearStopTimer();
			const bounds = boundsRef.current;
			if (!bounds || bounds.seq !== playSeqRef.current || bounds.stopAtSec === null) return;
			if (pendingSeekRef.current !== null || audio.paused) return;
			const remainingSec = bounds.stopAtSec - (audio.currentTime || 0);
			if (remainingSec <= 0) {
				finishSlicePlayback();
				return;
			}
			const rate =
				Number.isFinite(audio.playbackRate) && audio.playbackRate > 0 ? audio.playbackRate : 1;
			stopTimerRef.current = setTimeout(
				() => {
					if (boundsRef.current?.seq === bounds.seq && !audio.paused) {
						finishSlicePlayback();
					}
				},
				Math.max(0, Math.round((remainingSec / rate) * 1000)),
			);
		},
		[clearStopTimer, finishSlicePlayback],
	);

	const playFallbackSpeech = useCallback(
		(text: string | undefined, seq: number) => {
			const trimmed = text?.trim();
			if (!trimmed) {
				if (seq === playSeqRef.current) {
					const claimId = claimIdRef.current;
					if (claimId) releaseAudioPlayback(claimId);
					setIsPlaying(false);
					setIsLoading(false);
					setActiveTarget(null);
				}
				return;
			}
			if (seq !== playSeqRef.current) return;
			// Hand off audio claim to speech without stopRef cancelling the fallback utterance itself.
			const claimId = claimIdRef.current;
			if (claimId) releaseAudioPlayback(claimId);
			setIsLoading(false);
			speakKoreanWord(trimmed, {
				onStart: () => {
					if (seq === playSeqRef.current) {
						setIsPlaying(true);
						setIsLoading(false);
					}
				},
				onEnd: () => {
					if (seq === playSeqRef.current) {
						setIsPlaying(false);
						setIsLoading(false);
						setActiveTarget(null);
					}
				},
				onError: () => {
					if (seq === playSeqRef.current) {
						setIsPlaying(false);
						setIsLoading(false);
						setActiveTarget(null);
					}
				},
			});
		},
		[setActiveTarget],
	);

	const handleAudioFailure = useCallback(
		(language: TranslationLanguage, fallbackKoText: string | undefined, seq: number) => {
			clearStopTimer();
			if (language === "ko") {
				playFallbackSpeech(fallbackKoText, seq);
				return;
			}
			if (seq === playSeqRef.current) {
				const claimId = claimIdRef.current;
				if (claimId) releaseAudioPlayback(claimId);
				setIsPlaying(false);
				setIsLoading(false);
				setActiveTarget(null);
				setErrorMessage("English (ESV) audio unavailable.");
			}
		},
		[clearStopTimer, playFallbackSpeech, setActiveTarget],
	);

	const stop = useCallback(() => {
		playSeqRef.current++;
		clearStopTimer();
		const claimId = claimIdRef.current;
		if (claimId) releaseAudioPlayback(claimId);
		setActiveTarget(null);
		setErrorMessage(null);
		pendingSeekRef.current = null;
		boundsRef.current = null;
		abortRef.current?.abort();
		abortRef.current = null;
		stopKoreanSpeech();
		const audio = audioRef.current;
		if (audio) {
			audio.pause();
			audio.muted = false;
		}
		setIsPlaying(false);
		setIsLoading(false);
	}, [clearStopTimer, setActiveTarget]);
	const stopRef = useRef(stop);
	stopRef.current = stop;

	const ensureAudioElement = useCallback((): HTMLAudioElement | null => {
		if (audioRef.current) return audioRef.current;
		if (typeof Audio === "undefined") return null;
		const audio = new Audio();
		audio.preload = "auto";

		const applyPendingSeek = () => {
			const pending = pendingSeekRef.current;
			if (pending !== null && (typeof audio.readyState !== "number" || audio.readyState >= 1)) {
				safeSetCurrentTime(audio, pending);
				pendingSeekRef.current = null;
				audio.muted = false;
				scheduleStopGuard(audio);
			}
		};

		const handlers: Record<string, () => void> = {
			loadedmetadata: applyPendingSeek,
			canplay: applyPendingSeek,
			play: () => {
				if (!boundsRef.current || boundsRef.current.seq !== playSeqRef.current) return;
				setIsPlaying(true);
				setIsLoading(false);
				scheduleStopGuard(audio);
			},
			pause: () => {
				clearStopTimer();
				if (boundsRef.current && boundsRef.current.seq === playSeqRef.current) {
					setIsPlaying(false);
				}
			},
			waiting: () => {
				clearStopTimer();
				if (boundsRef.current && boundsRef.current.seq === playSeqRef.current) {
					setIsLoading(true);
				}
			},
			timeupdate: () => {
				if (pendingSeekRef.current !== null) {
					applyPendingSeek();
					return;
				}
				const bounds = boundsRef.current;
				if (
					bounds &&
					bounds.seq === playSeqRef.current &&
					bounds.stopAtSec !== null &&
					(audio.currentTime || 0) >= bounds.stopAtSec
				) {
					finishSlicePlayback();
					return;
				}
				scheduleStopGuard(audio);
			},
			ended: () => {
				if (boundsRef.current && boundsRef.current.seq === playSeqRef.current) {
					finishSlicePlayback();
				}
			},
			error: () => {
				if (!audio.getAttribute("src")) return;
				const bounds = boundsRef.current;
				if (!bounds || bounds.seq !== playSeqRef.current) return;
				audio.muted = false;
				pendingSeekRef.current = null;
				boundsRef.current = null;
				handleAudioFailure(bounds.language, bounds.fallbackKoText, bounds.seq);
			},
		};

		cleanupAudioRef.current = attachAudioListeners(audio, handlers);
		audioRef.current = audio;
		return audio;
	}, [clearStopTimer, finishSlicePlayback, handleAudioFailure, scheduleStopGuard]);

	useEffect(() => {
		return () => {
			stop();
			cleanupAudioRef.current?.();
			cleanupAudioRef.current = null;
			if (audioRef.current) {
				clearAudioSource(audioRef.current);
				audioRef.current = null;
			}
		};
	}, [stop]);

	const togglePlay = useCallback(
		(target: VerseAudioTarget) => {
			const language: TranslationLanguage = target.language ?? "ko";
			const targetKey = getVerseAudioTargetKey({ ...target, language });
			if (
				(isPlayingRef.current || isLoadingRef.current) &&
				activeTargetKeyRef.current === targetKey
			) {
				stop();
				return;
			}

			stop();
			const claimId = claimIdRef.current;
			if (claimId) claimAudioPlayback(claimId, () => stopRef.current());
			const seq = ++playSeqRef.current;
			setActiveTarget(targetKey);
			setIsLoading(true);

			const controller = new AbortController();
			abortRef.current = controller;

			const verseRange =
				target.verseEnd && target.verseEnd > target.verseStart
					? `${target.verseStart}-${target.verseEnd}`
					: String(target.verseStart);

			loadSyncedChapterAudio({
				usfm: target.usfm,
				chapter: target.chapter,
				language,
				...(language === "en" ? { verseRange } : {}),
				signal: controller.signal,
			})
				.then((res) => {
					if (controller.signal.aborted || seq !== playSeqRef.current) return;
					const track = res.tracks.find((t) => t.language === language && isSafeAudioSrc(t.url));
					const slice =
						language === "ko"
							? resolveVerseSliceBounds(track?.verseTimings, target.verseStart, target.verseEnd)
							: { startSec: 0, stopAtSec: null };
					const audio = track && slice ? ensureAudioElement() : null;

					if (!track || !slice || !audio) {
						handleAudioFailure(language, target.fallbackKoText, seq);
						return;
					}

					boundsRef.current = {
						seq,
						language,
						stopAtSec: slice.stopAtSec,
						fallbackKoText: target.fallbackKoText,
					};

					const srcChanged = audio.getAttribute("src") !== track.url;
					if (srcChanged || audio.error) {
						if (srcChanged) audio.src = track.url;
						audio.load();
					}

					if (
						slice.startSec > 0 &&
						(srcChanged || (typeof audio.readyState === "number" && audio.readyState < 1))
					) {
						pendingSeekRef.current = slice.startSec;
						audio.muted = true;
					} else {
						pendingSeekRef.current = null;
						audio.muted = false;
						safeSetCurrentTime(audio, slice.startSec);
					}

					audio.play().catch((err: unknown) => {
						if (seq !== playSeqRef.current) return;
						clearStopTimer();
						audio.muted = false;
						pendingSeekRef.current = null;
						boundsRef.current = null;
						if (err instanceof Error && err.name === "AbortError") {
							const id = claimIdRef.current;
							if (id) releaseAudioPlayback(id);
							setIsPlaying(false);
							setIsLoading(false);
							setActiveTarget(null);
							return;
						}
						handleAudioFailure(language, target.fallbackKoText, seq);
					});
				})
				.catch(() => {
					if (controller.signal.aborted || seq !== playSeqRef.current) return;
					handleAudioFailure(language, target.fallbackKoText, seq);
				});
		},
		[clearStopTimer, stop, setActiveTarget, ensureAudioElement, handleAudioFailure],
	);

	return {
		isPlaying,
		isLoading,
		activeTargetKey,
		errorMessage,
		togglePlay,
		stop,
	};
}
