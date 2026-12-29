import { useCallback, useMemo } from "react";

import { CANONICAL_BIBLES } from "../../shared/translations";
import type { LexiconMap, VerseEntry, VerseRef } from "../../shared/types";
import { alignChapterVerses, loadTranslationPassage } from "../lib/bible-loader";
import { useAsyncResource, useLexicon } from "./useAsyncResource";
import { useKoreanNlp } from "./useKoreanNlp";

const EMPTY_VERSES: VerseEntry[] = [];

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
	const { nlp } = useKoreanNlp(tokenize);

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
		() =>
			alignChapterVerses(enVerses, koVerses, activeLexicon, tokenize, nlp?.analyzeKoreanChapter),
		[enVerses, koVerses, activeLexicon, tokenize, nlp],
	);

	const retry = useCallback(() => {
		if (!koLoading && (koError || koVerses.length === 0)) retryKo();
		if (loadEn && !enLoading && (enError || enVerses.length === 0)) retryEn();
	}, [
		koLoading,
		koError,
		koVerses.length,
		retryKo,
		loadEn,
		enLoading,
		enError,
		enVerses.length,
		retryEn,
	]);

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
