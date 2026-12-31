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

	@Test func setBaseURLInvalidatesBothEsvAndAudioCaches() async throws {
		let calls = CallCounter()
		let baseA = URL(string: "https://a.example.com")!
		let baseB = URL(string: "https://b.example.com")!
		let client = LogosAPIClient(baseURL: baseA) { url in
			await calls.increment()
			if url.path.hasPrefix("/api/esv/") {
				let host = url.host ?? ""
				let body = "{\"verses\":[{\"verse\":1,\"text\":\"from \(host)\"}]}"
				return (Data(body.utf8), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
			}
			let body = "{\"tracks\":[{\"id\":\"ko\",\"label\":\"KRV\",\"language\":\"ko\",\"url\":\"/api/audio/krv/GEN/1\"}]}"
			return (Data(body.utf8), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
		}

		let gen = CanonCatalog.book(usfm: "GEN")!
		let esvA = try await client.fetchEsvChapter(book: gen, chapter: 1)
		let tracksA = try await client.fetchAudioTracks(usfm: "GEN", chapter: 1, language: .ko)
		#expect(esvA.first?.text == "from a.example.com")
		#expect(tracksA.first?.url == "https://a.example.com/api/audio/krv/GEN/1")
		#expect(await calls.value == 2)

		await client.setBaseURL(baseB)
		let esvB = try await client.fetchEsvChapter(book: gen, chapter: 1)
		let tracksB = try await client.fetchAudioTracks(usfm: "GEN", chapter: 1, language: .ko)
		#expect(esvB.first?.text == "from b.example.com")
		#expect(tracksB.first?.url == "https://b.example.com/api/audio/krv/GEN/1")
		#expect(await calls.value == 4)
	}
}

private actor CallCounter {
	var value = 0
	func increment() { value += 1 }
}
