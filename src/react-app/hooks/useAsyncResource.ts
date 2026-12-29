import { useCallback, useEffect, useRef, useState } from "react";

import type { LexiconMap } from "../../shared/types";
import { loadLexicon } from "../lib/bible-loader";

const EMPTY_LEXICON: LexiconMap = {};

export function useLexicon(
	enabled = true,
	externalLexicon?: LexiconMap,
): { lexicon: LexiconMap; loading: boolean; error: string | null; retry: () => void } {
	const [retrySeq, setRetrySeq] = useState(0);
	const [internalLexicon, setInternalLexicon] = useState<LexiconMap>(EMPTY_LEXICON);
	const [loading, setLoading] = useState(() => enabled && externalLexicon === undefined);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!enabled || externalLexicon !== undefined) {
			setLoading(false);
			setError(null);
			return;
		}
		const controller = new AbortController();
		setLoading(true);
		setError(null);
		loadLexicon(controller.signal)
			.then((lex) => {
				if (controller.signal.aborted) return;
				setInternalLexicon(lex);
				setLoading(false);
			})
			.catch((err: unknown) => {
				if (controller.signal.aborted) return;
				setError(err instanceof Error ? err.message : "Failed to load Korean dictionary.");
				setLoading(false);
			});
		return () => controller.abort();
	}, [enabled, externalLexicon, retrySeq]);

	const retry = useCallback(() => setRetrySeq((s) => s + 1), []);
	return {
		lexicon: externalLexicon ?? internalLexicon,
		loading: externalLexicon !== undefined ? false : loading,
		error: externalLexicon !== undefined ? null : error,
		retry,
	};
}

interface AsyncResourceState<T> {
	key: string;
	data: T;
	error: string | null;
	settled: boolean;
}

export function useAsyncResource<T>(
	resourceKey: string,
	fetcher: ((signal: AbortSignal) => Promise<T>) | null,
	initialValue: T,
	fallbackError: string,
	getCached?: () => T | undefined,
): { data: T; loading: boolean; error: string | null; retry: () => void } {
	const [retrySeq, setRetrySeq] = useState(0);
	const requestKey = `${resourceKey}#${retrySeq}`;
	const initialValueRef = useRef(initialValue);
	initialValueRef.current = initialValue;
	const fetcherRef = useRef(fetcher);
	fetcherRef.current = fetcher;
	const getCachedRef = useRef(getCached);
	getCachedRef.current = getCached;
	const enabled = fetcher !== null;

	const [state, setState] = useState<AsyncResourceState<T>>({
		key: "",
		data: initialValue,
		error: null,
		settled: false,
	});

	useEffect(() => {
		const activeFetcher = fetcherRef.current;
		if (!activeFetcher) return;
		const cached = retrySeq === 0 ? getCachedRef.current?.() : undefined;
		if (cached !== undefined) {
			setState({ key: requestKey, data: cached, error: null, settled: true });
			return;
		}
		const controller = new AbortController();
		activeFetcher(controller.signal)
			.then((res) => {
				if (controller.signal.aborted) return;
				setState({ key: requestKey, data: res, error: null, settled: true });
			})
			.catch((err: unknown) => {
				if (controller.signal.aborted) return;
				setState({
					key: requestKey,
					data: initialValueRef.current,
					error: err instanceof Error ? err.message : fallbackError,
					settled: true,
				});
			});
		return () => controller.abort();
	}, [requestKey, enabled, fallbackError, retrySeq]);

	const isCurrent = state.key === requestKey;
	const cachedNow = enabled && !isCurrent && retrySeq === 0 ? getCached?.() : undefined;
	const retry = useCallback(() => setRetrySeq((s) => s + 1), []);
	if (cachedNow !== undefined) {
		return { data: cachedNow, loading: false, error: null, retry };
	}
	return {
		data: enabled && isCurrent ? state.data : initialValueRef.current,
		loading: enabled && !(isCurrent && state.settled),
		error: enabled && isCurrent ? state.error : null,
		retry,
	};
}
