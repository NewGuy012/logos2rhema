import type { AlignedVerse, LexiconMap, VerseEntry } from "../../shared/types";
import type { ChapterAnalysisResult } from "./align-types";

export const EMPTY_ANALYSIS: ChapterAnalysisResult = {
	tokensByVerse: new Map(),
	footnotes: [],
	grammarNotes: [],
};

export type AnalyzeChapterFn = (
	koreanVerses: VerseEntry[],
	lexicon?: LexiconMap,
) => ChapterAnalysisResult;

export function alignChapterVerses(
	enVerses: VerseEntry[],
	koVerses: VerseEntry[],
	lexicon: LexiconMap,
	tokenize = true,
	analyzeChapter?: AnalyzeChapterFn,
): { aligned: AlignedVerse[]; analysis: ChapterAnalysisResult } {
	const analysis = tokenize && analyzeChapter ? analyzeChapter(koVerses, lexicon) : EMPTY_ANALYSIS;
	const enMap = new Map<number, VerseEntry>(enVerses.map((v) => [v.verse, v]));
	const koMap = new Map<number, VerseEntry>(koVerses.map((v) => [v.verse, v]));

	const allVerseNumbers = [...new Set([...enMap.keys(), ...koMap.keys()])].sort((a, b) => a - b);

	const aligned: AlignedVerse[] = allVerseNumbers.map((verseNum) => {
		const enEntry = enMap.get(verseNum);
		const koEntry = koMap.get(verseNum);
		return {
			verse: verseNum,
			heading: enEntry?.heading ?? koEntry?.heading,
			enText: enEntry?.text ?? null,
			koText: koEntry?.text ?? null,
			tokens: analysis.tokensByVerse.get(verseNum) ?? [],
		};
	});

	return { aligned, analysis };
}
