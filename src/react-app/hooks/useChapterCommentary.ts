import type { ChapterCommentaryResponse, CommentaryId } from "../../shared/types";
import { loadChapterCommentary, peekCachedCommentary } from "../lib/bible-loader";
import { useAsyncResource } from "./useAsyncResource";

export function useChapterCommentary({
	commentaryId,
	usfm,
	chapter,
	enabled = true,
}: {
	commentaryId: CommentaryId;
	usfm: string;
	chapter: number;
	enabled?: boolean;
}) {
	return useAsyncResource<ChapterCommentaryResponse | null>(
		`${commentaryId}:${usfm}:${chapter}`,
		enabled ? (signal) => loadChapterCommentary({ commentaryId, usfm, chapter, signal }) : null,
		null,
		"Unable to load commentary.",
		enabled ? () => peekCachedCommentary(commentaryId, usfm, chapter) : undefined,
	);
}
