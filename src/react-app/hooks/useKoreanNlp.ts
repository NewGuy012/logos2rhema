import { useEffect, useState } from "react";

import type { KrvGrammarRule } from "../../shared/biblical-glossary";
import type { LexiconMap } from "../../shared/types";
import type { AnalyzeChapterFn } from "../lib/align-chapter";

interface KoreanNlpBundle {
	analyzeKoreanChapter: AnalyzeChapterFn;
	glossary: LexiconMap;
	grammarRules: readonly KrvGrammarRule[];
}

let cachedBundle: KoreanNlpBundle | null = null;
let bundlePromise: Promise<KoreanNlpBundle> | null = null;

export function loadKoreanNlpBundle(): Promise<KoreanNlpBundle> {
	if (cachedBundle) return Promise.resolve(cachedBundle);
	if (!bundlePromise) {
		bundlePromise = Promise.all([
			import("../../shared/korean-morphology"),
			import("../../shared/biblical-glossary"),
		])
			.then(([morph, gloss]) => {
				cachedBundle = {
					analyzeKoreanChapter: morph.analyzeKoreanChapter,
					glossary: gloss.BIBLICAL_GLOSSARY,
					grammarRules: gloss.KRV_GRAMMAR_RULES,
				};
				return cachedBundle;
			})
			.catch((err) => {
				bundlePromise = null;
				throw err;
			});
	}
	return bundlePromise;
}

export function useKoreanNlp(enabled = true): {
	nlp: KoreanNlpBundle | null;
	loading: boolean;
} {
	const [nlp, setNlp] = useState<KoreanNlpBundle | null>(() => (enabled ? cachedBundle : null));

	useEffect(() => {
		if (!enabled || cachedBundle) {
			if (enabled && cachedBundle && nlp !== cachedBundle) setNlp(cachedBundle);
			return;
		}
		let cancelled = false;
		void loadKoreanNlpBundle()
			.then((bundle) => {
				if (!cancelled) setNlp(bundle);
			})
			.catch(() => {
				/* fallback cleanly without crashing UI; next mount retries */
			});
		return () => {
			cancelled = true;
		};
	}, [enabled, nlp]);

	return { nlp, loading: enabled && !nlp };
}
