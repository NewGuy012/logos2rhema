import Foundation
import Testing
@testable import Logos2RhemaCore

@Suite("BundledDataStore")
struct BundledDataStoreTests {
	@Test func readsRepoKrvAndTimings() async {
		let store = BundledDataStore(bundledDataURL: nil)
		let verses = await store.krvChapter(usfm: "GEN", chapter: 1)
		#expect(verses.count == 31)
		#expect(verses.first?.text.contains("태초에") == true)

		let timings = await store.krvTimings(usfm: "GEN", chapter: 1)
		#expect(timings?[1] != nil)
		#expect(timings?[31] != nil)
	}

	@Test func decompressesRawDeflateBundleFixture() async throws {
		let tmp = FileManager.default.temporaryDirectory
			.appendingPathComponent("logos-zlib-test-\(UUID().uuidString)")
		let krvDir = tmp.appendingPathComponent("krv")
		let timingsDir = tmp.appendingPathComponent("timings")
		try FileManager.default.createDirectory(at: krvDir, withIntermediateDirectories: true)
		try FileManager.default.createDirectory(at: timingsDir, withIntermediateDirectories: true)
		defer { try? FileManager.default.removeItem(at: tmp) }

		let bookJSON = """
		{"translationId":"krv","bookNumber":65,"usfm":"JUD","chapters":{"1":[{"verse":1,"text":"유다"}]}}
		"""
		let timingJSON = """
		{"chapters":{"1":{"1":0.5}}}
		"""
		let compressedBook = try (Data(bookJSON.utf8) as NSData).compressed(using: .zlib) as Data
		let compressedTiming = try (Data(timingJSON.utf8) as NSData).compressed(using: .zlib) as Data
		try compressedBook.write(to: krvDir.appendingPathComponent("JUD.json.zlib"))
		try compressedTiming.write(to: timingsDir.appendingPathComponent("JUD.json.zlib"))

		let store = BundledDataStore(bundledDataURL: tmp, repoPublicDataURL: nil)
		let verses = await store.krvChapter(usfm: "JUD", chapter: 1)
		#expect(verses == [VerseEntry(verse: 1, text: "유다")])
		let timings = await store.krvTimings(usfm: "JUD", chapter: 1)
		#expect(timings == [1: 0.5])
		#expect(await store.krvChapter(usfm: "../../etc/passwd", chapter: 1).isEmpty)
		#expect(await store.krvTimings(usfm: "../krv/JUD", chapter: 1) == nil)
	}
}
