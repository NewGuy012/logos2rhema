import Foundation

public enum TranslationLanguage: String, Codable, Sendable, CaseIterable, Identifiable {
	case ko
	case en

	public var id: String { rawValue }

	public var shortLabel: String {
		switch self {
		case .ko: "한"
		case .en: "EN"
		}
	}

	public var codeLabel: String {
		switch self {
		case .ko: "개역한글"
		case .en: "ESV"
		}
	}
}

public enum ReadingMode: String, Codable, Sendable, CaseIterable, Identifiable {
	case bilingual
	case koOnly
	case enOnly

	public var id: String { rawValue }

	public var label: String {
		switch self {
		case .bilingual: "한+EN"
		case .koOnly: "한"
		case .enOnly: "EN"
		}
	}
}

public enum StackOrder: String, Codable, Sendable, CaseIterable, Identifiable {
	case enFirst = "en-first"
	case koFirst = "ko-first"

	public var id: String { rawValue }

	public var label: String {
		switch self {
		case .enFirst: "EN / 한"
		case .koFirst: "한 / EN"
		}
	}

	public var toggled: StackOrder {
		self == .enFirst ? .koFirst : .enFirst
	}
}

public enum ReaderTheme: String, Codable, Sendable, CaseIterable, Identifiable {
	case system
	case paper
	case sepia
	case dark

	public var id: String { rawValue }

	public var label: String {
		switch self {
		case .system: "System"
		case .paper: "Paper"
		case .sepia: "Sepia"
		case .dark: "Dark"
		}
	}
}

public enum FontScale: Double, Codable, Sendable, CaseIterable, Identifiable {
	case small = 0.9
	case medium = 1.0
	case large = 1.12
	case extraLarge = 1.24

	public var id: Double { rawValue }

	public var label: String {
		switch self {
		case .small: "S"
		case .medium: "M"
		case .large: "L"
		case .extraLarge: "XL"
		}
	}
}

public enum FontStyle: String, Codable, Sendable, CaseIterable, Identifiable {
	case sans
	case serif

	public var id: String { rawValue }

	public var label: String {
		switch self {
		case .sans: "Sans"
		case .serif: "Serif"
		}
	}
}

public enum PlaybackSpeed {
	public static let minRate: Double = 0.1
	public static let maxRate: Double = 2.0
	public static let presets: [Double] = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0]

	public static func normalize(_ rate: Double) -> Double? {
		guard rate.isFinite else { return nil }
		let clamped = min(maxRate, max(minRate, rate))
		return (clamped * 100).rounded() / 100
	}

	public static func format(_ rate: Double) -> String {
		let formatted = String(format: "%.2f", rate)
		if formatted.hasSuffix(".00") {
			return "\(Int(rate))x"
		}
		if formatted.hasSuffix("0") {
			return "\(formatted.dropLast())x"
		}
		return "\(formatted)x"
	}
}

public struct VerseEntry: Codable, Sendable, Hashable {
	public let verse: Int
	public let text: String
	public let heading: String?

	public init(verse: Int, text: String, heading: String? = nil) {
		self.verse = verse
		self.text = text
		self.heading = heading
	}
}

public struct AlignedVerse: Sendable, Identifiable, Hashable {
	public let verse: Int
	public let heading: String?
	public let enText: String?
	public let koText: String?

	public var id: Int { verse }

	public init(verse: Int, heading: String? = nil, enText: String? = nil, koText: String? = nil) {
		self.verse = verse
		self.heading = heading
		self.enText = enText
		self.koText = koText
	}

	public static func align(ko: [VerseEntry], en: [VerseEntry]) -> [AlignedVerse] {
		var koByVerse: [Int: VerseEntry] = [:]
		koByVerse.reserveCapacity(ko.count)
		for entry in ko { koByVerse[entry.verse] = entry }

		var enByVerse: [Int: VerseEntry] = [:]
		enByVerse.reserveCapacity(en.count)
		for entry in en { enByVerse[entry.verse] = entry }

		let numbers = Set(koByVerse.keys).union(enByVerse.keys).sorted()
		return numbers.map { v in
			AlignedVerse(
				verse: v,
				heading: enByVerse[v]?.heading ?? koByVerse[v]?.heading,
				enText: enByVerse[v]?.text,
				koText: koByVerse[v]?.text
			)
		}
	}
}

public struct BookBibleData: Codable, Sendable {
	public let translationId: String
	public let bookNumber: Int
	public let usfm: String
	public let chapters: [String: [VerseEntry]]
}

public struct BookAudioTimingsData: Codable, Sendable {
	public let chapters: [String: [String: Double]]
}

public struct ChapterTextResponse: Codable, Sendable {
	public let translationId: String
	public let bookNumber: Int
	public let usfm: String
	public let chapter: Int
	public let verses: [VerseEntry]
}

public struct AudioTrackOption: Codable, Sendable, Hashable {
	public let id: String
	public let label: String
	public let language: TranslationLanguage
	public let url: String
	public let isAiGenerated: Bool?
	public let attribution: String?

	public init(
		id: String,
		label: String,
		language: TranslationLanguage,
		url: String,
		isAiGenerated: Bool? = nil,
		attribution: String? = nil
	) {
		self.id = id
		self.label = label
		self.language = language
		self.url = url
		self.isAiGenerated = isAiGenerated
		self.attribution = attribution
	}
}

public struct ChapterAudioResponse: Codable, Sendable {
	public let tracks: [AudioTrackOption]
}

public struct ReadingRibbon: Codable, Sendable, Hashable {
	public let bookNumber: Int
	public let chapter: Int
	public let verse: Int
	public let updatedAt: Double

	public init(bookNumber: Int, chapter: Int, verse: Int, updatedAt: Double = Date().timeIntervalSince1970) {
		self.bookNumber = bookNumber
		self.chapter = chapter
		self.verse = verse
		self.updatedAt = updatedAt
	}

	public func matches(bookNumber: Int, chapter: Int, verse: Int) -> Bool {
		self.bookNumber == bookNumber && self.chapter == chapter && self.verse == verse
	}
}
