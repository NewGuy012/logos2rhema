import { matchBooksByQuery } from "../../src/shared/books";
import type { BookMeta } from "../../src/shared/types";

/** Resolve a single book token (USFM, English, Korean, alias, or unambiguous prefix). */
export function resolveBookToken(rawToken: string): BookMeta {
	if (!rawToken.trim()) {
		throw new Error("Empty book identifier.");
	}

	const matches = matchBooksByQuery(rawToken);
	if (matches.length === 1) return matches[0];
	if (matches.length > 1) {
		const preview = matches
			.slice(0, 5)
			.map((b) => `${b.usfm} (${b.en})`)
			.join(", ");
		const suffix = matches.length > 5 ? ", ..." : "";
		throw new Error(`Ambiguous book identifier "${rawToken}" (matches: ${preview}${suffix})`);
	}

	throw new Error(`Unknown book identifier: "${rawToken}"`);
}

/** Parse repeatable or comma-separated `--book` / `--books` tokens into unique `BookMeta` entries. */
export function resolveBookList(rawValues: readonly string[]): BookMeta[] {
	const seen = new Set<string>();
	const resolved: BookMeta[] = [];

	for (const raw of rawValues) {
		for (const part of raw.split(",")) {
			const token = part.trim();
			if (!token) continue;
			const book = resolveBookToken(token);
			if (!seen.has(book.usfm)) {
				seen.add(book.usfm);
				resolved.push(book);
			}
		}
	}

	if (resolved.length === 0) {
		throw new Error("Expected at least one book identifier after --book / --books.");
	}

	return resolved;
}
