import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { BIBLE_BOOKS } from "../src/shared/books";

const CANON_JSON_PATH = join(
	import.meta.dir,
	"..",
	"macos",
	"Sources",
	"Logos2RhemaCore",
	"Resources",
	"canon.json",
);

describe("macOS canon.json sync", () => {
	it("matches BIBLE_BOOKS in src/shared/books.ts verbatim", async () => {
		const raw: unknown = await Bun.file(CANON_JSON_PATH).json();
		expect(raw).toEqual(BIBLE_BOOKS);
	});
});
