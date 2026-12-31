import Foundation

public enum AudioTimings {
	public static let supertonicTrackID = "custom:krv:supertonic"
	public static let supertonicTrackLabel = "개역한글 · AI 낭독 (Supertonic 3)"
	public static let supertonicAttribution = "AI 낭독 · Supertonic 3"
	public static let supertonicLicenseName = "BigScience OpenRAIL-M"
	public static let supertonicLicenseURL = URL(
		string: "https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE"
	)!
	public static let krvAttribution = "대한성서공회 (Korean Bible Society) · 개역한글 (1961)"
	public static let esvAttribution =
		"Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. ESV Text Edition: 2025. Used by permission. All rights reserved."

	public static let verseLeadTolerance: Double = 0.25

	public static func normalize(_ raw: [String: Double]) -> [Int: Double] {
		var result: [Int: Double] = [:]
		result.reserveCapacity(raw.count)
		for (key, sec) in raw {
			guard let verse = Int(key), verse >= 1, sec.isFinite, sec >= 0 else { continue }
			result[verse] = sec
		}
		return result
	}

	public static func resolveVerseAtTime(_ timings: [Int: Double], seconds: Double) -> Int? {
		guard !timings.isEmpty, seconds.isFinite else { return nil }
		var current: Int?
		var bestTime = -1.0
		for (verse, startSec) in timings {
			if startSec <= seconds + verseLeadTolerance && startSec >= bestTime {
				bestTime = startSec
				current = verse
			}
		}
		return current
	}

	public static func resolveTimeForVerse(_ timings: [Int: Double], verseNumber: Int) -> Double? {
		guard !timings.isEmpty else { return nil }
		if let exact = timings[verseNumber] {
			return exact
		}
		// Walk backward to nearest preceding timed verse if a verse was merged in metadata.
		var bestVerse = -1
		var bestTime: Double?
		for (verse, startSec) in timings where verse <= verseNumber && verse > bestVerse {
			bestVerse = verse
			bestTime = startSec
		}
		return bestTime
	}
}
