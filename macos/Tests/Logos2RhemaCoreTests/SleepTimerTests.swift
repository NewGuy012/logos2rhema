import Testing
@testable import Logos2RhemaCore

@Suite("SleepTimer")
struct SleepTimerTests {
	@Test func countsDownExpiresAndFadesVolume() {
		var timer = SleepTimerState(preset: .minutes(1))
		#expect(timer.isActive)
		#expect(timer.formattedBadge == "1:00")
		#expect(timer.fadeVolume(baseVolume: 1.0) == 1.0)

		let expiredEarly = timer.tick(by: 58.5)
		#expect(!expiredEarly)
		#expect(timer.formattedBadge == "0:02")
		let fading = timer.fadeVolume(baseVolume: 1.0)
		#expect(fading > 0.4 && fading < 0.6)

		let expiredFinal = timer.tick(by: 2.0)
		#expect(expiredFinal)
		#expect(timer.remainingSeconds == 0)
		#expect(timer.fadeVolume(baseVolume: 1.0) == 0.0)
	}

	@Test func handlesEndOfChapterPreset() {
		let timer = SleepTimerState(preset: .endOfChapter)
		#expect(timer.isActive)
		#expect(timer.remainingSeconds == nil)
		#expect(timer.formattedBadge == "Ch. End")
		#expect(timer.fadeVolume(baseVolume: 0.8) == 0.8)
	}
}
