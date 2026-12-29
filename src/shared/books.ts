import type { BookMeta, ParsedReference, Testament, VerseRef } from "./types";

export const MAX_VERSE_NUMBER = 200;
export const MAX_PASSAGE_VERSE_SPAN = 10;

export type CompactVerseRef = readonly [
	bookNumber: number,
	chapter: number,
	verseStart: number,
	verseEnd?: number,
];

export function toVerseRefs(specs: readonly CompactVerseRef[]): readonly VerseRef[] {
	return specs.map(([bookNumber, chapter, verseStart, verseEnd]) =>
		verseEnd !== undefined
			? { bookNumber, chapter, verseStart, verseEnd }
			: { bookNumber, chapter, verseStart },
	);
}

type BookRow = readonly [
	usfm: string,
	en: string,
	ko: string,
	enShort: string,
	koShort: string,
	verseCounts: readonly number[],
];

const BOOK_ROWS: readonly BookRow[] = [
	[
		"GEN",
		"Genesis",
		"창세기",
		"Gen",
		"창",
		[
			31, 25, 24, 26, 32, 22, 24, 22, 29, 32, 32, 20, 18, 24, 21, 16, 27, 33, 38, 18, 34, 24, 20,
			67, 34, 35, 46, 22, 35, 43, 55, 32, 20, 31, 29, 43, 36, 30, 23, 23, 57, 38, 34, 34, 28, 34,
			31, 22, 33, 26,
		],
	],
	[
		"EXO",
		"Exodus",
		"출애굽기",
		"Exod",
		"출",
		[
			22, 25, 22, 31, 23, 30, 25, 32, 35, 29, 10, 51, 22, 31, 27, 36, 16, 27, 25, 26, 36, 31, 33,
			18, 40, 37, 21, 43, 46, 38, 18, 35, 23, 35, 35, 38, 29, 31, 43, 38,
		],
	],
	[
		"LEV",
		"Leviticus",
		"레위기",
		"Lev",
		"레",
		[
			17, 16, 17, 35, 19, 30, 38, 36, 24, 20, 47, 8, 59, 57, 33, 34, 16, 30, 37, 27, 24, 33, 44, 23,
			55, 46, 34,
		],
	],
	[
		"NUM",
		"Numbers",
		"민수기",
		"Num",
		"민",
		[
			54, 34, 51, 49, 31, 27, 89, 26, 23, 36, 35, 16, 33, 45, 41, 50, 13, 32, 22, 29, 35, 41, 30,
			25, 18, 65, 23, 31, 40, 16, 54, 42, 56, 29, 34, 13,
		],
	],
	[
		"DEU",
		"Deuteronomy",
		"신명기",
		"Deut",
		"신",
		[
			46, 37, 29, 49, 33, 25, 26, 20, 29, 22, 32, 32, 18, 29, 23, 22, 20, 22, 21, 20, 23, 30, 25,
			22, 19, 19, 26, 68, 29, 20, 30, 52, 29, 12,
		],
	],
	[
		"JOS",
		"Joshua",
		"여호수아",
		"Josh",
		"수",
		[18, 24, 17, 24, 15, 27, 26, 35, 27, 43, 23, 24, 33, 15, 63, 10, 18, 28, 51, 9, 45, 34, 16, 33],
	],
	[
		"JDG",
		"Judges",
		"사사기",
		"Judg",
		"삿",
		[36, 23, 31, 24, 31, 40, 25, 35, 57, 18, 40, 15, 25, 20, 20, 31, 13, 31, 30, 48, 25],
	],
	["RUT", "Ruth", "룻기", "Ruth", "룻", [22, 23, 18, 22]],
	[
		"1SA",
		"1 Samuel",
		"사무엘상",
		"1Sam",
		"삼상",
		[
			28, 36, 21, 22, 12, 21, 17, 22, 27, 27, 15, 25, 23, 52, 35, 23, 58, 30, 24, 42, 15, 23, 29,
			22, 44, 25, 12, 25, 11, 31, 13,
		],
	],
	[
		"2SA",
		"2 Samuel",
		"사무엘하",
		"2Sam",
		"삼하",
		[
			27, 32, 39, 12, 25, 23, 29, 18, 13, 19, 27, 31, 39, 33, 37, 23, 29, 33, 43, 26, 22, 51, 39,
			25,
		],
	],
	[
		"1KI",
		"1 Kings",
		"열왕기상",
		"1Kgs",
		"왕상",
		[53, 46, 28, 34, 18, 38, 51, 66, 28, 29, 43, 33, 34, 31, 34, 34, 24, 46, 21, 43, 29, 53],
	],
	[
		"2KI",
		"2 Kings",
		"열왕기하",
		"2Kgs",
		"왕하",
		[
			18, 25, 27, 44, 27, 33, 20, 29, 37, 36, 21, 21, 25, 29, 38, 20, 41, 37, 37, 21, 26, 20, 37,
			20, 30,
		],
	],
	[
		"1CH",
		"1 Chronicles",
		"역대상",
		"1Chr",
		"대상",
		[
			54, 55, 24, 43, 26, 81, 40, 40, 44, 14, 47, 40, 14, 17, 29, 43, 27, 17, 19, 8, 30, 19, 32, 31,
			31, 32, 34, 21, 30,
		],
	],
	[
		"2CH",
		"2 Chronicles",
		"역대하",
		"2Chr",
		"대하",
		[
			17, 18, 17, 22, 14, 42, 22, 18, 31, 19, 23, 16, 22, 15, 19, 14, 19, 34, 11, 37, 20, 12, 21,
			27, 28, 23, 9, 27, 36, 27, 21, 33, 25, 33, 27, 23,
		],
	],
	["EZR", "Ezra", "에스라", "Ezra", "스", [11, 70, 13, 24, 17, 22, 28, 36, 15, 44]],
	[
		"NEH",
		"Nehemiah",
		"느헤미야",
		"Neh",
		"느",
		[11, 20, 32, 23, 19, 19, 73, 18, 38, 39, 36, 47, 31],
	],
	["EST", "Esther", "에스더", "Esth", "에", [22, 23, 15, 17, 14, 14, 10, 17, 32, 3]],
	[
		"JOB",
		"Job",
		"욥기",
		"Job",
		"욥",
		[
			22, 13, 26, 21, 27, 30, 21, 22, 35, 22, 20, 25, 28, 22, 35, 22, 16, 21, 29, 29, 34, 30, 17,
			25, 6, 14, 23, 28, 25, 31, 40, 22, 33, 37, 16, 33, 24, 41, 30, 24, 34, 17,
		],
	],
	[
		"PSA",
		"Psalms",
		"시편",
		"Ps",
		"시",
		[
			6, 12, 8, 8, 12, 10, 17, 9, 20, 18, 7, 8, 6, 7, 5, 11, 15, 50, 14, 9, 13, 31, 6, 10, 22, 12,
			14, 9, 11, 12, 24, 11, 22, 22, 28, 12, 40, 22, 13, 17, 13, 11, 5, 26, 17, 11, 9, 14, 20, 23,
			19, 9, 6, 7, 23, 13, 11, 11, 17, 12, 8, 12, 11, 10, 13, 20, 7, 35, 36, 5, 24, 20, 28, 23, 10,
			12, 20, 72, 13, 19, 16, 8, 18, 12, 13, 17, 7, 18, 52, 17, 16, 15, 5, 23, 11, 13, 12, 9, 9, 5,
			8, 28, 22, 35, 45, 48, 43, 13, 31, 7, 10, 10, 9, 8, 18, 19, 2, 29, 176, 7, 8, 9, 4, 8, 5, 6,
			5, 6, 8, 8, 3, 18, 3, 3, 21, 26, 9, 8, 24, 13, 10, 7, 12, 15, 21, 10, 20, 14, 9, 6,
		],
	],
	[
		"PRO",
		"Proverbs",
		"잠언",
		"Prov",
		"잠",
		[
			33, 22, 35, 27, 23, 35, 27, 36, 18, 32, 31, 28, 25, 35, 33, 33, 28, 24, 29, 30, 31, 29, 35,
			34, 28, 28, 27, 28, 27, 33, 31,
		],
	],
	["ECC", "Ecclesiastes", "전도서", "Eccl", "전", [18, 26, 22, 16, 20, 12, 29, 17, 18, 20, 10, 14]],
	["SNG", "Song of Solomon", "아가", "Song", "아", [17, 17, 11, 16, 16, 14, 13, 14]],
	[
		"ISA",
		"Isaiah",
		"이사야",
		"Isa",
		"사",
		[
			31, 22, 26, 6, 30, 13, 25, 22, 21, 34, 16, 6, 22, 32, 9, 14, 14, 7, 25, 6, 17, 25, 18, 23, 12,
			21, 13, 29, 24, 33, 9, 20, 24, 17, 10, 22, 38, 22, 8, 31, 29, 25, 28, 28, 25, 13, 15, 22, 26,
			11, 23, 15, 12, 17, 13, 12, 21, 14, 21, 22, 11, 12, 19, 12, 25, 24,
		],
	],
	[
		"JER",
		"Jeremiah",
		"예레미야",
		"Jer",
		"렘",
		[
			19, 37, 25, 31, 31, 30, 34, 22, 26, 25, 23, 17, 27, 22, 21, 21, 27, 23, 15, 18, 14, 30, 40,
			10, 38, 24, 22, 17, 32, 24, 40, 44, 26, 22, 19, 32, 21, 28, 18, 16, 18, 22, 13, 30, 5, 28, 7,
			47, 39, 46, 64, 34,
		],
	],
	["LAM", "Lamentations", "예레미야애가", "Lam", "애", [22, 22, 66, 22, 22]],
	[
		"EZK",
		"Ezekiel",
		"에스겔",
		"Ezek",
		"겔",
		[
			28, 10, 27, 17, 17, 14, 27, 18, 11, 22, 25, 28, 23, 23, 8, 63, 24, 32, 14, 49, 32, 31, 49, 27,
			17, 21, 36, 26, 21, 26, 18, 32, 33, 31, 15, 38, 28, 23, 29, 49, 26, 20, 27, 31, 25, 24, 23,
			35,
		],
	],
	["DAN", "Daniel", "다니엘", "Dan", "단", [21, 49, 30, 37, 31, 28, 28, 27, 27, 21, 45, 13]],
	["HOS", "Hosea", "호세아", "Hos", "호", [11, 23, 5, 19, 15, 11, 16, 14, 17, 15, 12, 14, 16, 9]],
	["JOL", "Joel", "요엘", "Joel", "욜", [20, 32, 21]],
	["AMO", "Amos", "아모스", "Amos", "암", [15, 16, 15, 13, 27, 14, 17, 14, 15]],
	["OBA", "Obadiah", "오바댜", "Obad", "옵", [21]],
	["JON", "Jonah", "요나", "Jonah", "욘", [17, 10, 10, 11]],
	["MIC", "Micah", "미가", "Mic", "미", [16, 13, 12, 13, 15, 16, 20]],
	["NAM", "Nahum", "나훔", "Nah", "나", [15, 13, 19]],
	["HAB", "Habakkuk", "하박국", "Hab", "합", [17, 20, 19]],
	["ZEP", "Zephaniah", "스바냐", "Zeph", "습", [18, 15, 20]],
	["HAG", "Haggai", "학개", "Hag", "학", [15, 23]],
	[
		"ZEC",
		"Zechariah",
		"스가랴",
		"Zech",
		"슥",
		[21, 13, 10, 14, 11, 15, 14, 23, 17, 12, 17, 14, 9, 21],
	],
	["MAL", "Malachi", "말라기", "Mal", "말", [14, 17, 18, 6]],
	[
		"MAT",
		"Matthew",
		"마태복음",
		"Matt",
		"마",
		[
			25, 23, 17, 25, 48, 34, 29, 34, 38, 42, 30, 50, 58, 36, 39, 28, 27, 35, 30, 34, 46, 46, 39,
			51, 46, 75, 66, 20,
		],
	],
	[
		"MRK",
		"Mark",
		"마가복음",
		"Mark",
		"막",
		[45, 28, 35, 41, 43, 56, 37, 38, 50, 52, 33, 44, 37, 72, 47, 20],
	],
	[
		"LUK",
		"Luke",
		"누가복음",
		"Luke",
		"눅",
		[
			80, 52, 38, 44, 39, 49, 50, 56, 62, 42, 54, 59, 35, 35, 32, 31, 37, 43, 48, 47, 38, 71, 56,
			53,
		],
	],
	[
		"JHN",
		"John",
		"요한복음",
		"John",
		"요",
		[51, 25, 36, 54, 47, 71, 53, 59, 41, 42, 57, 50, 38, 31, 27, 33, 26, 40, 42, 31, 25],
	],
	[
		"ACT",
		"Acts",
		"사도행전",
		"Acts",
		"행",
		[
			26, 47, 26, 37, 42, 15, 60, 40, 43, 48, 30, 25, 52, 28, 41, 40, 34, 28, 41, 38, 40, 30, 35,
			27, 27, 32, 44, 31,
		],
	],
	[
		"ROM",
		"Romans",
		"로마서",
		"Rom",
		"롬",
		[32, 29, 31, 25, 21, 23, 25, 39, 33, 21, 36, 21, 14, 23, 33, 27],
	],
	[
		"1CO",
		"1 Corinthians",
		"고린도전서",
		"1Cor",
		"고전",
		[31, 16, 23, 21, 13, 20, 40, 13, 27, 33, 34, 31, 13, 40, 58, 24],
	],
	[
		"2CO",
		"2 Corinthians",
		"고린도후서",
		"2Cor",
		"고후",
		[24, 17, 18, 18, 21, 18, 16, 24, 15, 18, 33, 21, 14],
	],
	["GAL", "Galatians", "갈라디아서", "Gal", "갈", [24, 21, 29, 31, 26, 18]],
	["EPH", "Ephesians", "에베소서", "Eph", "엡", [23, 22, 21, 32, 33, 24]],
	["PHP", "Philippians", "빌립보서", "Phil", "빌", [30, 30, 21, 23]],
	["COL", "Colossians", "골로새서", "Col", "골", [29, 23, 25, 18]],
	["1TH", "1 Thessalonians", "데살로니가전서", "1Thess", "살전", [10, 20, 13, 18, 28]],
	["2TH", "2 Thessalonians", "데살로니가후서", "2Thess", "살후", [12, 17, 18]],
	["1TI", "1 Timothy", "디모데전서", "1Tim", "딤전", [20, 15, 16, 16, 25, 21]],
	["2TI", "2 Timothy", "디모데후서", "2Tim", "딤후", [18, 26, 17, 22]],
	["TIT", "Titus", "디도서", "Titus", "딛", [16, 15, 15]],
	["PHM", "Philemon", "빌레몬서", "Phlm", "몬", [25]],
	["HEB", "Hebrews", "히브리서", "Heb", "히", [14, 18, 19, 16, 14, 20, 28, 13, 28, 39, 40, 29, 25]],
	["JAS", "James", "야고보서", "Jas", "약", [27, 26, 18, 17, 20]],
	["1PE", "1 Peter", "베드로전서", "1Pet", "벧전", [25, 25, 22, 19, 14]],
	["2PE", "2 Peter", "베드로후서", "2Pet", "벧후", [21, 22, 18]],
	["1JN", "1 John", "요한일서", "1John", "요일", [10, 29, 24, 21, 21]],
	["2JN", "2 John", "요한이서", "2John", "요이", [13]],
	["3JN", "3 John", "요한삼서", "3John", "요삼", [15]],
	["JUD", "Jude", "유다서", "Jude", "유", [25]],
	[
		"REV",
		"Revelation",
		"요한계시록",
		"Rev",
		"계",
		[20, 29, 22, 11, 14, 17, 17, 13, 21, 11, 19, 17, 18, 20, 8, 21, 18, 24, 21, 15, 27, 21],
	],
];

export const BIBLE_BOOKS: readonly BookMeta[] = BOOK_ROWS.map(
	([usfm, en, ko, enShort, koShort, verseCounts], idx) => ({
		number: idx + 1,
		usfm,
		en,
		ko,
		enShort,
		koShort,
		chapters: verseCounts.length,
		verseCounts,
		testament: idx < 39 ? "OT" : "NT",
	}),
);

interface BibleGenre {
	id: string;
	nameEn: string;
	nameKo: string;
	testament: Testament;
	bookNumbers: readonly number[];
}

type GenreSpec = readonly [
	id: string,
	nameEn: string,
	nameKo: string,
	testament: Testament,
	startBook: number,
	endBook: number,
];

const GENRE_SPECS: readonly GenreSpec[] = [
	["law", "Law (Pentateuch)", "모세오경", "OT", 1, 5],
	["ot-history", "History", "역사서", "OT", 6, 17],
	["poetry-wisdom", "Poetry & Wisdom", "시가서", "OT", 18, 22],
	["major-prophets", "Major Prophets", "대선지서", "OT", 23, 27],
	["minor-prophets", "Minor Prophets", "소선지서", "OT", 28, 39],
	["gospels", "Gospels", "복음서", "NT", 40, 43],
	["nt-history", "Church History", "역사서 (사도행전)", "NT", 44, 44],
	["pauline-epistles", "Pauline Epistles", "바울서신", "NT", 45, 57],
	["general-epistles", "General Epistles", "공동서신", "NT", 58, 65],
	["prophecy", "Prophecy (Apocalyptic)", "예언서 (계시록)", "NT", 66, 66],
];

export const BIBLE_GENRES: readonly BibleGenre[] = /* @__PURE__ */ GENRE_SPECS.map(
	([id, nameEn, nameKo, testament, startBook, endBook]) => ({
		id,
		nameEn,
		nameKo,
		testament,
		bookNumbers: Array.from({ length: endBook - startBook + 1 }, (_, i) => startBook + i),
	}),
);

const BOOKS_BY_NUMBER = /* @__PURE__ */ new Map<number, BookMeta>(
	BIBLE_BOOKS.map((b) => [b.number, b]),
);
const BOOKS_BY_USFM = /* @__PURE__ */ new Map<string, BookMeta>(
	BIBLE_BOOKS.map((b) => [b.usfm, b]),
);

const BOOK_ALIASES = /* @__PURE__ */ new Map<string, number>([
	["psalm", 19],
	["sos", 22],
	["song of songs", 22],
	["jn", 43],
	["mt", 40],
	["mk", 41],
	["lk", 42],
	["rm", 45],
	["요한1서", 62],
	["요한2서", 63],
	["요한3서", 64],
	["애가", 25],
	["계시록", 66],
]);

export function getBookByNumber(bookNumber: number): BookMeta | undefined {
	return BOOKS_BY_NUMBER.get(bookNumber);
}

export function getBookOrDefault(bookNumber: number): BookMeta {
	return BOOKS_BY_NUMBER.get(bookNumber) ?? BIBLE_BOOKS[0];
}

export function getBookByUsfm(usfm: string): BookMeta | undefined {
	return BOOKS_BY_USFM.get(usfm.toUpperCase());
}

export function clampChapter(book: BookMeta, chapter: number): number {
	if (!Number.isFinite(chapter)) return 1;
	return Math.max(1, Math.min(book.chapters, Math.trunc(chapter)));
}

// Small tolerance covers minor ESV vs KRV 1961 versification deltas (max observed: +1 verse).
const VERSIFICATION_TOLERANCE = 2;

export function getChapterVerseCount(book: BookMeta, chapter: number): number {
	return book.verseCounts[clampChapter(book, chapter) - 1] ?? 0;
}

function getMaxVerseForChapter(book: BookMeta, chapter: number): number {
	const count = getChapterVerseCount(book, chapter);
	return count > 0 ? Math.min(MAX_VERSE_NUMBER, count + VERSIFICATION_TOLERANCE) : MAX_VERSE_NUMBER;
}

export function resolveBookChapter(
	bookNumber: number,
	chapter: number,
): { book: BookMeta; chapter: number } {
	const book = getBookOrDefault(bookNumber);
	return { book, chapter: clampChapter(book, chapter) };
}

export function formatPassageHash(bookNumber: number, chapter: number, verse?: number): string {
	const { book, chapter: clampedChapter } = resolveBookChapter(bookNumber, chapter);
	return verse !== undefined && Number.isInteger(verse) && verse >= 1 && verse <= MAX_VERSE_NUMBER
		? `#/${book.usfm}/${clampedChapter}/${verse}`
		: `#/${book.usfm}/${clampedChapter}`;
}

export function filterBooks(query: string, testament?: Testament): BookMeta[] {
	const trimmed = query.trim();
	if (!trimmed) {
		return testament ? BIBLE_BOOKS.filter((b) => b.testament === testament) : [...BIBLE_BOOKS];
	}
	const lower = trimmed.toLowerCase();
	return BIBLE_BOOKS.filter(
		(b) =>
			b.en.toLowerCase().includes(lower) ||
			b.enShort.toLowerCase().includes(lower) ||
			b.ko.includes(trimmed) ||
			b.koShort.includes(trimmed),
	);
}

export function getAdjacentChapter(
	bookNumber: number,
	chapter: number,
	delta: -1 | 1,
): { bookNumber: number; chapter: number } | null {
	const current = getBookByNumber(bookNumber);
	if (!current) return null;
	const targetChapter = chapter + delta;
	if (targetChapter >= 1 && targetChapter <= current.chapters) {
		return { bookNumber, chapter: targetChapter };
	}
	const neighbor = getBookByNumber(bookNumber + delta);
	if (!neighbor) return null;
	return {
		bookNumber: neighbor.number,
		chapter: delta > 0 ? 1 : neighbor.chapters,
	};
}

export function matchBooksByQuery(rawQuery: string): BookMeta[] {
	const trimmed = rawQuery.trim();
	const normalized = trimmed.toLowerCase().replace(/\s+/g, " ");
	if (!normalized) return [];

	const compact = normalized.replace(/\s+/g, "");
	const aliasNum = BOOK_ALIASES.get(normalized) ?? BOOK_ALIASES.get(compact);
	if (aliasNum !== undefined) {
		const aliased = getBookByNumber(aliasNum);
		if (aliased) return [aliased];
	}

	const exact = BIBLE_BOOKS.find(
		(book) =>
			book.en.toLowerCase() === normalized ||
			book.enShort.toLowerCase() === normalized ||
			book.usfm.toLowerCase() === normalized ||
			book.ko === trimmed ||
			book.koShort === trimmed,
	);
	if (exact) return [exact];

	return BIBLE_BOOKS.filter(
		(book) =>
			book.en.toLowerCase().replace(/\s+/g, "").startsWith(compact) || book.ko.startsWith(trimmed),
	);
}

export function findBookByQuery(rawQuery: string): BookMeta | undefined {
	return matchBooksByQuery(rawQuery)[0];
}

export function parsePassageReference(input: string): ParsedReference | null {
	const trimmed = input.trim().replace(/\s+/g, " ");
	if (!trimmed || trimmed.length > 100) return null;

	const match = trimmed.match(/^(.+?)\s?(\d+)(?:\s?([:장편절.])\s?(\d+))?\s?([장편절])?$/);
	if (!match) {
		const bookOnly = findBookByQuery(trimmed);
		return bookOnly ? { bookNumber: bookOnly.number, chapter: 1 } : null;
	}

	const book = findBookByQuery(match[1]);
	const firstNum = Number.parseInt(match[2], 10);
	const sep = match[3];
	const secondNum = match[4] ? Number.parseInt(match[4], 10) : undefined;
	const trailingUnit = match[5];
	if (!book || Number.isNaN(firstNum)) return null;

	// Single-chapter shorthand (e.g. "Jude 24", "유24") maps directly to verse unless marked with 장/편.
	if (
		book.chapters === 1 &&
		secondNum === undefined &&
		trailingUnit !== "장" &&
		trailingUnit !== "편"
	) {
		const maxVerse = getMaxVerseForChapter(book, 1);
		return {
			bookNumber: book.number,
			chapter: 1,
			verse: firstNum >= 1 && firstNum <= maxVerse ? firstNum : undefined,
		};
	}

	const chapter = clampChapter(book, firstNum);
	const maxVerse = getMaxVerseForChapter(book, chapter);
	return {
		bookNumber: book.number,
		chapter,
		verse:
			sep !== undefined && secondNum !== undefined && secondNum >= 1 && secondNum <= maxVerse
				? secondNum
				: undefined,
	};
}

export function normalizeVerseRef(
	ref: VerseRef,
	maxSpan = MAX_PASSAGE_VERSE_SPAN,
): VerseRef | null {
	const book = getBookByNumber(ref.bookNumber);
	if (!book) return null;
	if (!Number.isInteger(ref.chapter) || ref.chapter < 1 || ref.chapter > book.chapters) {
		return null;
	}
	const maxVerse = getMaxVerseForChapter(book, ref.chapter);
	if (!Number.isInteger(ref.verseStart) || ref.verseStart < 1 || ref.verseStart > maxVerse) {
		return null;
	}
	const end = ref.verseEnd;
	if (end !== undefined) {
		if (
			!Number.isInteger(end) ||
			end < ref.verseStart ||
			end > maxVerse ||
			end - ref.verseStart + 1 > maxSpan
		) {
			return null;
		}
	}
	return end !== undefined && end > ref.verseStart
		? { bookNumber: book.number, chapter: ref.chapter, verseStart: ref.verseStart, verseEnd: end }
		: { bookNumber: book.number, chapter: ref.chapter, verseStart: ref.verseStart };
}

export function formatPassageRefBilingual(
	bookNumber: number,
	chapter: number,
	verseStart?: number,
	verseEnd?: number,
): { refEn: string; refKo: string } {
	const book = getBookOrDefault(bookNumber);
	if (verseStart === undefined) {
		return { refEn: `${book.en} ${chapter}`, refKo: `${book.ko} ${chapter}장` };
	}
	const hasRange = verseEnd !== undefined && verseEnd > verseStart;
	return {
		refEn: hasRange
			? `${book.en} ${chapter}:${verseStart}–${verseEnd}`
			: `${book.en} ${chapter}:${verseStart}`,
		refKo: hasRange
			? `${book.ko} ${chapter}장 ${verseStart}–${verseEnd}절`
			: `${book.ko} ${chapter}장 ${verseStart}절`,
	};
}

export function formatVerseRefBilingual(ref: VerseRef): { refEn: string; refKo: string } {
	return formatPassageRefBilingual(ref.bookNumber, ref.chapter, ref.verseStart, ref.verseEnd);
}

export function parseVerseRangeReference(
	input: string,
	maxSpan = MAX_PASSAGE_VERSE_SPAN,
): VerseRef | null {
	const trimmed = input.trim().replace(/\s+/g, " ");
	if (!trimmed || trimmed.length > 100) return null;

	const chVerseMatch = trimmed.match(
		/^(.+?)\s*(\d+)\s*(?::|[장편]\s*|\.)\s*(\d+)\s*절?(?:\s*[-–—~]\s*(\d+))?\s*절?$/,
	);
	if (chVerseMatch) {
		const book = findBookByQuery(chVerseMatch[1]);
		if (!book) return null;
		const chapter = Number.parseInt(chVerseMatch[2], 10);
		const verseStart = Number.parseInt(chVerseMatch[3], 10);
		const verseEnd = chVerseMatch[4] ? Number.parseInt(chVerseMatch[4], 10) : undefined;
		return normalizeVerseRef({ bookNumber: book.number, chapter, verseStart, verseEnd }, maxSpan);
	}

	const singleChapMatch = trimmed.match(/^(.+?)\s*(\d+)\s*절?(?:\s*[-–—~]\s*(\d+))?\s*절?$/);
	if (singleChapMatch) {
		const book = findBookByQuery(singleChapMatch[1]);
		if (!book || book.chapters !== 1) return null;
		const verseStart = Number.parseInt(singleChapMatch[2], 10);
		const verseEnd = singleChapMatch[3] ? Number.parseInt(singleChapMatch[3], 10) : undefined;
		return normalizeVerseRef(
			{ bookNumber: book.number, chapter: 1, verseStart, verseEnd },
			maxSpan,
		);
	}

	return null;
}
