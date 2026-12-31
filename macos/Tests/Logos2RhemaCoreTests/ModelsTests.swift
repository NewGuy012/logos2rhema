import Testing
@testable import Logos2RhemaCore

@Suite("Models")
struct ModelsTests {
	@Test func normalizesAndFormatsPlaybackSpeed() {
		#expect(PlaybackSpeed.normalize(0.05) == 0.1)
		#expect(PlaybackSpeed.normalize(5.0) == 2.0)
		#expect(PlaybackSpeed.normalize(1.256) == 1.26)
		#expect(PlaybackSpeed.normalize(.nan) == nil)
		#expect(PlaybackSpeed.normalize(.infinity) == nil)

		#expect(PlaybackSpeed.format(1.0) == "1x")
		#expect(PlaybackSpeed.format(2.0) == "2x")
		#expect(PlaybackSpeed.format(1.5) == "1.5x")
		#expect(PlaybackSpeed.format(1.25) == "1.25x")
	}

	@Test func alignsMismatchedKoreanAndEnglishVerses() {
		let ko = [
			VerseEntry(verse: 1, text: "태초에", heading: "창조"),
			VerseEntry(verse: 3, text: "빛이 있으라"),
		]
		let en = [
			VerseEntry(verse: 1, text: "In the beginning", heading: "Creation"),
			VerseEntry(verse: 2, text: "The earth was without form"),
		]

		let aligned = AlignedVerse.align(ko: ko, en: en)
		#expect(aligned.map(\.verse) == [1, 2, 3])
		#expect(aligned[0].heading == "Creation")
		#expect(aligned[0].koText == "태초에")
		#expect(aligned[1].koText == nil)
		#expect(aligned[1].enText == "The earth was without form")
		#expect(aligned[2].enText == nil)
	}

	@Test func matchesReadingRibbonCoordinates() {
		let ribbon = ReadingRibbon(bookNumber: 43, chapter: 3, verse: 16)
		#expect(ribbon.matches(bookNumber: 43, chapter: 3, verse: 16))
		#expect(!ribbon.matches(bookNumber: 43, chapter: 3, verse: 17))
	}

	@Test func evictsLeastRecentlyUsedEntriesInLRUCache() {
		var cache = LRUCache<String, Int>(capacity: 2)
		cache.set("a", value: 1)
		cache.set("b", value: 2)
		#expect(cache.get("a") == 1)
		cache.set("c", value: 3)

		#expect(cache.count == 2)
		#expect(cache.get("a") == 1)
		#expect(cache.get("b") == nil)
		#expect(cache.get("c") == 3)
	}
}
