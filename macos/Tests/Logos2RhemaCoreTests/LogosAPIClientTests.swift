import Foundation
import Testing
@testable import Logos2RhemaCore

@Suite("LogosAPIClient")
struct LogosAPIClientTests {
	@Test func cachesEsvAndFiltersUnsafeAudioURLs() async throws {
		let calls = CallCounter()
		let base = URL(string: "https://logos2rhema.juyoung-m-yoo.workers.dev")!
		let client = LogosAPIClient(baseURL: base) { url in
			await calls.increment()
			if url.path.hasPrefix("/api/esv/") {
				let body = """
				{"translationId":"esv","bookNumber":43,"usfm":"JHN","chapter":3,"verses":[{"verse":16,"text":"For God so loved"}]}
				"""
				return (Data(body.utf8), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
			}
			let body = """
			{"tracks":[
				{"id":"ko","label":"KRV","language":"ko","url":"/api/audio/krv/JHN/3","isAiGenerated":true},
				{"id":"bad","label":"Evil","language":"en","url":"https://evil.example/x.mp3"}
			]}
			"""
			return (Data(body.utf8), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
		}

		let john = CanonCatalog.book(usfm: "JHN")!
		let first = try await client.fetchEsvChapter(book: john, chapter: 3)
		let second = try await client.fetchEsvChapter(book: john, chapter: 3)
		#expect(first == second)
		#expect(await calls.value == 1)

		let tracks = try await client.fetchAudioTracks(usfm: "JHN", chapter: 3, language: .ko)
		#expect(tracks.count == 1)
		#expect(tracks[0].url == "https://logos2rhema.juyoung-m-yoo.workers.dev/api/audio/krv/JHN/3")
	}

	@Test func mapsRateLimitError() async {
		let base = URL(string: "https://logos2rhema.juyoung-m-yoo.workers.dev")!
		let client = LogosAPIClient(baseURL: base) { url in
			(Data(), HTTPURLResponse(url: url, statusCode: 429, httpVersion: nil, headerFields: nil)!)
		}
		let gen = CanonCatalog.book(usfm: "GEN")!
		await #expect(throws: LogosAPIError.rateLimited) {
			_ = try await client.fetchEsvChapter(book: gen, chapter: 1)
		}
	}

	@Test func rejectsOversizedPayloadsAndInvalidUSFM() async {
		let base = URL(string: "https://logos2rhema.juyoung-m-yoo.workers.dev")!
		let oversized = Data(repeating: 0x20, count: LogosAPIClient.maxResponseBytes + 1)
		let client = LogosAPIClient(baseURL: base) { url in
			(oversized, HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
		}
		let gen = CanonCatalog.book(usfm: "GEN")!
		await #expect(throws: LogosAPIError.decodingFailed) {
			_ = try await client.fetchEsvChapter(book: gen, chapter: 1)
		}
		await #expect(throws: LogosAPIError.invalidURL) {
			_ = try await client.fetchAudioTracks(usfm: "../../esv", chapter: 1, language: .ko)
		}
	}
}

private actor CallCounter {
	var value = 0
	func increment() { value += 1 }
}
