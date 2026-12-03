import { useCallback, useEffect, useRef, useState } from "react";

import { copyTextToClipboard } from "../lib/copy";

const COPY_FEEDBACK_MS = 1800;

/** Tracks transient copy confirmation state with automatic timer cleanup. */
export function useCopyFeedback<T extends string = string>() {
	const [copiedKey, setCopiedKey] = useState<T | null>(null);
	const timerRef = useRef<number | null>(null);
	const seqRef = useRef(0);

	const clearTimer = useCallback(() => {
		if (timerRef.current !== null) {
			window.clearTimeout(timerRef.current);
			timerRef.current = null;
		}
	}, []);

	useEffect(
		() => () => {
			seqRef.current++;
			clearTimer();
		},
		[clearTimer],
	);

	const copy = useCallback(
		async (text: string, key: T): Promise<boolean> => {
			if (!text) return false;
			const seq = ++seqRef.current;
			const ok = await copyTextToClipboard(text);
			if (!ok || seq !== seqRef.current) return false;
			setCopiedKey(key);
			clearTimer();
			timerRef.current = window.setTimeout(() => {
				timerRef.current = null;
				setCopiedKey((cur) => (cur === key ? null : cur));
			}, COPY_FEEDBACK_MS);
			return true;
		},
		[clearTimer],
	);

	const resetCopied = useCallback(() => {
		seqRef.current++;
		clearTimer();
		setCopiedKey(null);
	}, [clearTimer]);

	return { copiedKey, copy, resetCopied };
}
