import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CANONICAL_BIBLES } from "../../shared/translations";
import type { LexiconMap, VerseEntry, VerseRef } from "../../shared/types";
import { alignChapterVerses, loadLexicon, loadTranslationPassage } from "../lib/bible-loader";

const EMPTY_LEXICON: LexiconMap = {};
const EMPTY_VERSES: VerseEntry[] = [];

export function useLexicon(
	enabled = true,
	externalLexicon?: LexiconMap,
): { lexicon: LexiconMap; loading: boolean } {
	const [internalLexicon, setInternalLexicon] = useState<LexiconMap>(EMPTY_LEXICON);
	const [loading, setLoading] = useState(() => enabled && externalLexicon === undefined);

	useEffect(() => {
		if (!enabled || externalLexicon !== undefined) {
			setLoading(false);
			return;
		}
		let cancelled = false;
		setLoading(true);
		void loadLexicon().then((lex) => {
			if (cancelled) return;
			setInternalLexicon(lex);
			setLoading(false);
		});
		return () => {
			cancelled = true;
		};
	}, [enabled, externalLexicon]);

	return {
		lexicon: externalLexicon ?? internalLexicon,
		loading: externalLexicon !== undefined ? false : loading,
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
): { data: T; loading: boolean; error: string | null; retry: () => void } {
	const [retrySeq, setRetrySeq] = useState(0);
	const requestKey = `${resourceKey}#${retrySeq}`;
	const [state, setState] = useState<AsyncResourceState<T>>({
		key: "",
		data: initialValue,
		error: null,
		settled: false,
	});
	const fetcherRef = useRef(fetcher);
	fetcherRef.current = fetcher;
	const enabled = fetcher !== null;

	useEffect(() => {
		const activeFetcher = fetcherRef.current;
		if (!activeFetcher) return;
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
					data: initialValue,
					error: err instanceof Error ? err.message : fallbackError,
					settled: true,
				});
			});
		return () => controller.abort();
	}, [requestKey, enabled, fallbackError, initialValue]);

	const isCurrent = state.key === requestKey;
	const retry = useCallback(() => setRetrySeq((s) => s + 1), []);
	return {
		data: enabled && isCurrent ? state.data : initialValue,
		loading: enabled && !(isCurrent && state.settled),
		error: enabled && isCurrent ? state.error : null,
		retry,
	};
}

function usePassageSide({
	translationId,
	shouldLoad,
	bookNumber,
	chapter,
	verseStart,
	verseEnd,
	fallbackError,
}: {
	translationId: string;
	shouldLoad: boolean;
	bookNumber: number;
	chapter: number;
	verseStart: number;
	verseEnd: number;
	fallbackError: string;
}) {
	const { data, loading, error, retry } = useAsyncResource<VerseEntry[]>(
		shouldLoad ? `${translationId}:${bookNumber}:${chapter}:${verseStart}-${verseEnd}` : "",
		shouldLoad
			? (signal) =>
					loadTranslationPassage(translationId, bookNumber, chapter, verseStart, verseEnd, signal)
			: null,
		EMPTY_VERSES,
		fallbackError,
	);
	return { verses: data, loading, error, triggerRetry: retry };
}

export function useBilingualPassage({
	passageRef,
	lexicon: externalLexicon,
	loadEn = true,
	tokenize = true,
}: {
	passageRef: VerseRef | null;
	lexicon?: LexiconMap;
	loadEn?: boolean;
	tokenize?: boolean;
}) {
	const { lexicon: activeLexicon } = useLexicon(tokenize, externalLexicon);

	const bookNumber = passageRef?.bookNumber ?? 0;
	const chapter = passageRef?.chapter ?? 0;
	const verseStart = passageRef?.verseStart ?? 0;
	const verseEnd = passageRef?.verseEnd ?? verseStart;
	const isValidRef = bookNumber >= 1 && chapter >= 1 && verseStart >= 1;

	const {
		verses: koVerses,
		loading: koLoading,
		error: koError,
		triggerRetry: retryKo,
	} = usePassageSide({
		translationId: CANONICAL_BIBLES.ko.id,
		shouldLoad: isValidRef,
		bookNumber,
		chapter,
		verseStart,
		verseEnd,
		fallbackError: "Could not load Korean text.",
	});

	const {
		verses: enVerses,
		loading: enLoading,
		error: enError,
		triggerRetry: retryEn,
	} = usePassageSide({
		translationId: CANONICAL_BIBLES.en.id,
		shouldLoad: isValidRef && loadEn,
		bookNumber,
		chapter,
		verseStart,
		verseEnd,
		fallbackError: "English (ESV) unavailable.",
	});

	const { aligned } = useMemo(
		() => alignChapterVerses(enVerses, koVerses, activeLexicon, tokenize),
		[enVerses, koVerses, activeLexicon, tokenize],
	);

	const retry = useCallback(() => {
		if (koError || koVerses.length === 0) retryKo();
		if (loadEn && (enError || enVerses.length === 0)) retryEn();
	}, [koError, koVerses.length, retryKo, loadEn, enError, enVerses.length, retryEn]);

	const combinedKo = useMemo(
		() =>
			aligned
				.map((v) => v.koText)
				.filter((t): t is string => Boolean(t))
				.join(" "),
		[aligned],
	);

	return {
		aligned,
		combinedKo,
		koLoading,
		enLoading,
		koError,
		enError,
		retry,
	};
}
