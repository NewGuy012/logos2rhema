import Testing
@testable import Logos2RhemaCore

@Suite("Canon & Passage Parsing")
struct CanonTests {
	@Test func catalogHas66Books() {
		#expect(CanonCatalog.books.count == 66)
		#expect(CanonCatalog.book(usfm: "GEN")?.ko == "창세기")
		#expect(CanonCatalog.book(usfm: "rev")?.en == "Revelation")
	}

	@Test func parsesBilingualReferences() {
		#expect(CanonCatalog.parsePassageReference("John 3:16") == ParsedReference(bookNumber: 43, chapter: 3, verse: 16))
		#expect(CanonCatalog.parsePassageReference("요 3:16") == ParsedReference(bookNumber: 43, chapter: 3, verse: 16))
		#expect(CanonCatalog.parsePassageReference("시 23") == ParsedReference(bookNumber: 19, chapter: 23, verse: nil))
		#expect(CanonCatalog.parsePassageReference("Psalm 23:1") == ParsedReference(bookNumber: 19, chapter: 23, verse: 1))
		#expect(CanonCatalog.parsePassageReference("창 1장 3절") == ParsedReference(bookNumber: 1, chapter: 1, verse: 3))
		#expect(CanonCatalog.parsePassageReference("요한1서 4:8") == ParsedReference(bookNumber: 62, chapter: 4, verse: 8))
	}

	@Test func parsesSingleChapterShorthand() {
		#expect(CanonCatalog.parsePassageReference("Jude 24") == ParsedReference(bookNumber: 65, chapter: 1, verse: 24))
		#expect(CanonCatalog.parsePassageReference("유 24") == ParsedReference(bookNumber: 65, chapter: 1, verse: 24))
		#expect(CanonCatalog.parsePassageReference("유 1장") == ParsedReference(bookNumber: 65, chapter: 1, verse: nil))
	}

	@Test func rejectsInvalidReferences() {
		#expect(CanonCatalog.parsePassageReference("") == nil)
		#expect(CanonCatalog.parsePassageReference("NotABook 1:1") == nil)
		#expect(CanonCatalog.parsePassageReference(String(repeating: "a", count: 101)) == nil)
	}

	@Test func stepsAcrossBookBoundariesAndStopsAtEdges() {
		#expect(CanonCatalog.adjacentChapter(bookNumber: 1, chapter: 1, delta: -1) == nil)
		#expect(CanonCatalog.adjacentChapter(bookNumber: 1, chapter: 50, delta: 1) == ChapterRef(bookNumber: 2, chapter: 1))
		#expect(CanonCatalog.adjacentChapter(bookNumber: 2, chapter: 1, delta: -1) == ChapterRef(bookNumber: 1, chapter: 50))
		#expect(CanonCatalog.adjacentChapter(bookNumber: 39, chapter: 4, delta: 1) == ChapterRef(bookNumber: 40, chapter: 1))
		#expect(CanonCatalog.adjacentChapter(bookNumber: 66, chapter: 22, delta: 1) == nil)
	}
}
