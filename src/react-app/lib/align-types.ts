import type { FootnoteVocabEntry, GlossToken, KrvGrammarNote } from "../../shared/types";

export interface ChapterAnalysisResult {
	tokensByVerse: Map<number, GlossToken[]>;
	footnotes: FootnoteVocabEntry[];
	grammarNotes: KrvGrammarNote[];
}
