import Testing
@testable import Logos2RhemaCore

@Suite("EsvComplianceCache")
struct EsvComplianceCacheTests {
	private func verses(_ count: Int, prefix: String) -> [VerseEntry] {
		(1...count).map { VerseEntry(verse: $0, text: "\(prefix) \($0)") }
	}

	@Test func enforcesHalfBookCapForMultiChapterBooks() async {
		let cache = EsvComplianceCache()
		let ruth = CanonCatalog.book(usfm: "RUT")! // 4 chapters -> max 2 cached

		await cache.set(book: ruth, chapter: 1, verses: verses(5, prefix: "c1"))
		await cache.set(book: ruth, chapter: 2, verses: verses(5, prefix: "c2"))
		await cache.set(book: ruth, chapter: 3, verses: verses(5, prefix: "c3"))

		#expect(await cache.get(usfm: "RUT", chapter: 1) == nil)
		#expect(await cache.get(usfm: "RUT", chapter: 2)?.count == 5)
		#expect(await cache.get(usfm: "RUT", chapter: 3)?.count == 5)
		#expect(await cache.cachedChapterCount == 2)
	}

	@Test func enforcesTotalVerseLimitWithLRU() async {
		let cache = EsvComplianceCache()
		let psa = CanonCatalog.book(usfm: "PSA")!

		await cache.set(book: psa, chapter: 1, verses: verses(200, prefix: "a"))
		await cache.set(book: psa, chapter: 2, verses: verses(200, prefix: "b"))
		#expect(await cache.cachedVerseCount == 400)

		// Touch chapter 1 so chapter 2 is evicted first.
		_ = await cache.get(usfm: "PSA", chapter: 1)
		await cache.set(book: psa, chapter: 3, verses: verses(10, prefix: "c"))

		#expect(await cache.get(usfm: "PSA", chapter: 1)?.count == 200)
		#expect(await cache.get(usfm: "PSA", chapter: 2) == nil)
		#expect(await cache.get(usfm: "PSA", chapter: 3)?.count == 10)
		#expect(await cache.cachedVerseCount <= EsvComplianceCache.maxTotalVerses)
	}
}
