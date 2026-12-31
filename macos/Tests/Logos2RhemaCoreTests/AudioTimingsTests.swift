import Testing
@testable import Logos2RhemaCore

@Suite("AudioTimings")
struct AudioTimingsTests {
	let sample: [Int: Double] = [1: 1.5, 2: 4.5, 3: 11.2, 5: 18.0]

	@Test func resolvesVerseAtTimeWithLeadTolerance() {
		#expect(AudioTimings.resolveVerseAtTime(sample, seconds: 0.0) == nil)
		#expect(AudioTimings.resolveVerseAtTime(sample, seconds: 1.25) == 1)
		#expect(AudioTimings.resolveVerseAtTime(sample, seconds: 4.24) == 1)
		#expect(AudioTimings.resolveVerseAtTime(sample, seconds: 4.26) == 2)
		#expect(AudioTimings.resolveVerseAtTime(sample, seconds: 99.0) == 5)
	}

	@Test func resolvesTimeForVerseWithBackwardFallback() {
		#expect(AudioTimings.resolveTimeForVerse(sample, verseNumber: 2) == 4.5)
		#expect(AudioTimings.resolveTimeForVerse(sample, verseNumber: 4) == 11.2)
		#expect(AudioTimings.resolveTimeForVerse(sample, verseNumber: 1) == 1.5)
		#expect(AudioTimings.resolveTimeForVerse([:], verseNumber: 1) == nil)
	}

	@Test func normalizesRawTimingKeys() {
		let cleaned = AudioTimings.normalize(["1": 1.2, "0": 0.1, "-2": 3.0, "bad": 4.0, "3": .nan])
		#expect(cleaned == [1: 1.2])
	}
}
