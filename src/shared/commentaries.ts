import type { CommentaryId } from "./types";

export const DEFAULT_COMMENTARY_ID: CommentaryId = "tyndale";

export function isCommentaryId(value: unknown): value is CommentaryId {
	return value === "tyndale" || value === "matthew-henry";
}
