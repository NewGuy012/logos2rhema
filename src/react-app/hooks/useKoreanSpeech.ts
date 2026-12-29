import { useCallback, useEffect, useRef, useState } from "react";

import { speakKoreanWord, stopKoreanSpeech } from "../lib/speech";

/** Tracks active Korean pronunciation playback target and speech availability errors. */
export function useKoreanSpeech<T extends string = string>() {
	const [speakingKey, setSpeakingKey] = useState<T | null>(null);
	const [speechErrorKey, setSpeechErrorKey] = useState<T | null>(null);
	const activeKeyRef = useRef<T | null>(null);

	useEffect(() => {
		return () => {
			if (activeKeyRef.current !== null) {
				activeKeyRef.current = null;
				stopKoreanSpeech();
			}
		};
	}, []);

	const speak = useCallback((text: string, key: T) => {
		setSpeechErrorKey(null);
		activeKeyRef.current = key;
		speakKoreanWord(text, {
			onStart: () => setSpeakingKey(key),
			onEnd: () => {
				if (activeKeyRef.current === key) activeKeyRef.current = null;
				setSpeakingKey((cur) => (cur === key ? null : cur));
			},
			onError: () => {
				if (activeKeyRef.current === key) activeKeyRef.current = null;
				setSpeakingKey((cur) => (cur === key ? null : cur));
				setSpeechErrorKey(key);
			},
		});
	}, []);

	const clearSpeechError = useCallback(() => {
		setSpeechErrorKey(null);
	}, []);

	return { speakingKey, speechErrorKey, speak, clearSpeechError };
}
