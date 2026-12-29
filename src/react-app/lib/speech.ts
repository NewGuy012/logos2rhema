import { claimAudioPlayback, releaseAudioPlayback } from "./audio";

const SPEECH_CLAIM_ID = Symbol("korean-speech");

let activeSpeechSeq = 0;
let activeSpeechOnEnd: (() => void) | null = null;
// Retain utterance reference to prevent GC from swallowing `onend` mid-playback in Chromium/Safari.
let activeUtterance: SpeechSynthesisUtterance | null = null;

function clearActiveUtterance(): void {
	if (activeUtterance) {
		activeUtterance.onstart = null;
		activeUtterance.onend = null;
		activeUtterance.onerror = null;
		activeUtterance = null;
	}
}

function flushActiveSpeechOnEnd(): void {
	const onEnd = activeSpeechOnEnd;
	activeSpeechOnEnd = null;
	clearActiveUtterance();
	releaseAudioPlayback(SPEECH_CLAIM_ID);
	onEnd?.();
}

function getSpeechApis(): {
	synth: SpeechSynthesis;
	UtteranceCtor: typeof SpeechSynthesisUtterance;
} | null {
	if (typeof window === "undefined") return null;
	const win = window as {
		speechSynthesis?: SpeechSynthesis;
		SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
	};
	const synth = win.speechSynthesis;
	const UtteranceCtor = win.SpeechSynthesisUtterance ?? globalThis.SpeechSynthesisUtterance;
	if (!synth || typeof synth.speak !== "function" || typeof UtteranceCtor !== "function") {
		return null;
	}
	return { synth, UtteranceCtor };
}

function pickKoreanVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
	if (typeof synth.getVoices !== "function") return null;
	const voices = synth.getVoices();
	if (!voices || voices.length === 0) return null;
	return (
		voices.find((v) => v.lang.toLowerCase() === "ko-kr" && v.localService) ??
		voices.find((v) => v.lang.toLowerCase() === "ko-kr") ??
		voices.find((v) => v.lang.toLowerCase().startsWith("ko")) ??
		null
	);
}

export function stopKoreanSpeech(): void {
	activeSpeechSeq++;
	flushActiveSpeechOnEnd();
	if (typeof window === "undefined") return;
	try {
		window.speechSynthesis?.cancel?.();
	} catch {
		/* speechSynthesis may throw in restricted environments */
	}
}

export function speakKoreanWord(
	text: string,
	options?: {
		rate?: number;
		onStart?: () => void;
		onEnd?: () => void;
		onError?: () => void;
	},
): boolean {
	const trimmed = text.trim();
	const apis = getSpeechApis();
	if (!trimmed || !apis) {
		options?.onError?.();
		return false;
	}

	const seq = ++activeSpeechSeq;
	flushActiveSpeechOnEnd();
	claimAudioPlayback(SPEECH_CLAIM_ID, stopKoreanSpeech);
	activeSpeechOnEnd = options?.onEnd ?? null;
	try {
		apis.synth.cancel?.();
		const utterance = new apis.UtteranceCtor(trimmed);
		activeUtterance = utterance;
		utterance.lang = "ko-KR";
		utterance.rate = options?.rate ?? 0.92;
		const voice = pickKoreanVoice(apis.synth);
		if (voice) utterance.voice = voice;
		let started = false;
		utterance.onstart = () => {
			if (seq === activeSpeechSeq && !started) {
				started = true;
				options?.onStart?.();
			}
		};
		utterance.onend = () => {
			if (seq === activeSpeechSeq) flushActiveSpeechOnEnd();
		};
		utterance.onerror = (event) => {
			if (seq !== activeSpeechSeq) return;
			const errorCode = (event as SpeechSynthesisErrorEvent | undefined)?.error;
			if (errorCode === "canceled" || errorCode === "interrupted") {
				flushActiveSpeechOnEnd();
				return;
			}
			activeSpeechOnEnd = null;
			clearActiveUtterance();
			releaseAudioPlayback(SPEECH_CLAIM_ID);
			options?.onError?.();
		};
		apis.synth.speak(utterance);
		return true;
	} catch {
		if (seq === activeSpeechSeq) {
			activeSpeechOnEnd = null;
			clearActiveUtterance();
			releaseAudioPlayback(SPEECH_CLAIM_ID);
			options?.onError?.();
		}
		return false;
	}
}
