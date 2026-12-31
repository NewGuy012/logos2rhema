import Foundation
import Testing
@testable import Logos2RhemaCore

@Suite("URLSafety")
struct URLSafetyTests {
	let prodBase = URL(string: "https://logos2rhema.juyoung-m-yoo.workers.dev")!

	@Test func validatesServerBaseURLs() {
		#expect(URLSafety.validateServerBaseURL("https://logos2rhema.juyoung-m-yoo.workers.dev/") == prodBase)
		#expect(URLSafety.validateServerBaseURL("http://127.0.0.1:5173")?.absoluteString == "http://127.0.0.1:5173")
		#expect(URLSafety.validateServerBaseURL("http://localhost:8787")?.absoluteString == "http://localhost:8787")
		#expect(URLSafety.validateServerBaseURL("http://example.com") == nil)
		#expect(URLSafety.validateServerBaseURL("https://user:pass@example.com") == nil)
		#expect(URLSafety.validateServerBaseURL("https://127.0.0.1") == nil)
		#expect(URLSafety.validateServerBaseURL("https://127.1") == nil)
		#expect(URLSafety.validateServerBaseURL("https://0177.0.0.1") == nil)
		#expect(URLSafety.validateServerBaseURL("https://0x7f.0.0.1") == nil)
		#expect(URLSafety.validateServerBaseURL("https://example.com?foo=bar") == nil)
		#expect(URLSafety.validateServerBaseURL("https://example.com#frag") == nil)
		#expect(URLSafety.validateServerBaseURL("https://example.com/../secret") == nil)
		#expect(URLSafety.validateServerBaseURL("http://127.0.0.1:0") == nil)
	}

	@Test func resolvesSafeAudioURLsAndBlocksTraversal() {
		#expect(
			URLSafety.resolveSafeAudioURL("/api/audio/krv/GEN/1", baseURL: prodBase)?.absoluteString
				== "https://logos2rhema.juyoung-m-yoo.workers.dev/api/audio/krv/GEN/1"
		)
		#expect(
			URLSafety.resolveSafeAudioURL("https://audio.esv.org/track.mp3", baseURL: prodBase)?.host
				== "audio.esv.org"
		)
		#expect(URLSafety.resolveSafeAudioURL("/api/audio/../../etc/passwd", baseURL: prodBase) == nil)
		#expect(URLSafety.resolveSafeAudioURL("/api/audio/%2e%2e/secret", baseURL: prodBase) == nil)
		#expect(URLSafety.resolveSafeAudioURL("/api/audio/%252e%252e/secret", baseURL: prodBase) == nil)
		#expect(URLSafety.resolveSafeAudioURL("https://evil.example/a.mp3", baseURL: prodBase) == nil)
		#expect(URLSafety.resolveSafeAudioURL("https://0x7f.0.0.1/a.mp3", baseURL: prodBase) == nil)
		#expect(URLSafety.resolveSafeAudioURL("//evil.example/api/audio/a.mp3", baseURL: prodBase) == nil)
		#expect(URLSafety.resolveSafeAudioURL("/api/esv/GEN/1", baseURL: prodBase) == nil)
	}

	@Test func guardsAudioPlaybackURLsAndDeepLinks() {
		#expect(URLSafety.isSafeAudioPlaybackURL(URL(string: "https://audio.esv.org/track.mp3")!))
		#expect(URLSafety.isSafeAudioPlaybackURL(URL(string: "http://127.0.0.1:5173/api/audio/krv/GEN/1")!))
		#expect(!URLSafety.isSafeAudioPlaybackURL(URL(string: "file:///etc/passwd")!))
		#expect(!URLSafety.isSafeAudioPlaybackURL(URL(string: "http://example.com/a.mp3")!))
		#expect(!URLSafety.isSafeAudioPlaybackURL(URL(string: "https://127.1/a.mp3")!))

		#expect(
			URLSafety.webDeepLink(baseURL: prodBase, usfm: "JHN", chapter: 3, verse: 16)?.absoluteString
				== "https://logos2rhema.juyoung-m-yoo.workers.dev/#/JHN/3/16"
		)
		#expect(URLSafety.webDeepLink(baseURL: prodBase, usfm: "../../etc", chapter: 1) == nil)
		#expect(URLSafety.webDeepLink(baseURL: prodBase, usfm: "GEN", chapter: 0) == nil)
	}
}
