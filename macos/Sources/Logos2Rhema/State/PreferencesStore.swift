import AppKit
import Foundation
import Logos2RhemaCore
import Observation

enum WindowMetrics {
	static let defaultExpanded = NSSize(width: 412, height: 440)
	static let minExpanded = NSSize(width: 384, height: 300)
	static let maxExpanded = NSSize(width: 720, height: 900)
	static let attachedMini = NSSize(width: 368, height: 144)
	static let attachedMiniMinWidth: CGFloat = 356
	static let detachedMiniWidth: CGFloat = 432
	static let detachedMinSize = NSSize(width: 424, height: 140)
	static let miniMinHeight: CGFloat = 140
	static let detachedToolbarLeading: CGFloat = 60
	static let detachedHeaderLeading: CGFloat = 64
}

@MainActor
@Observable
final class PreferencesStore {
	private enum Keys {
		static let bookNumber = "logos.bookNumber"
		static let chapter = "logos.chapter"
		static let verse = "logos.verse"
		static let lastAudioSeconds = "logos.lastAudioSeconds"
		static let audioLang = "logos.audioLang"
		static let playbackRate = "logos.playbackRate"
		static let readingMode = "logos.readingMode"
		static let stackOrder = "logos.stackOrder"
		static let theme = "logos.theme"
		static let fontScale = "logos.fontScale"
		static let fontStyle = "logos.fontStyle"
		static let isMiniPlayer = "logos.isMiniPlayer"
		static let autoAdvance = "logos.autoAdvance"
		static let globalHotKeyEnabled = "logos.globalHotKeyEnabled"
		static let serverBaseURL = "logos.serverBaseURL"
		static let readingRibbon = "logos.readingRibbon"
		static let isPinnedOnTop = "logos.isPinnedOnTop"
		static let detachedFrame = "logos.detachedFrame"
		static let expandedWidth = "logos.expandedWidth"
		static let expandedHeight = "logos.expandedHeight"
	}

	private let defaults: UserDefaults

	var bookNumber: Int {
		didSet { defaults.set(bookNumber, forKey: Keys.bookNumber) }
	}
	var chapter: Int {
		didSet { defaults.set(chapter, forKey: Keys.chapter) }
	}
	var verse: Int {
		didSet { defaults.set(verse, forKey: Keys.verse) }
	}
	var lastAudioSeconds: Double {
		didSet { defaults.set(lastAudioSeconds, forKey: Keys.lastAudioSeconds) }
	}
	var audioLang: TranslationLanguage {
		didSet { defaults.set(audioLang.rawValue, forKey: Keys.audioLang) }
	}
	var playbackRate: Double {
		didSet { defaults.set(playbackRate, forKey: Keys.playbackRate) }
	}
	var readingMode: ReadingMode {
		didSet { defaults.set(readingMode.rawValue, forKey: Keys.readingMode) }
	}
	var stackOrder: StackOrder {
		didSet { defaults.set(stackOrder.rawValue, forKey: Keys.stackOrder) }
	}
	var theme: ReaderTheme {
		didSet { defaults.set(theme.rawValue, forKey: Keys.theme) }
	}
	var fontScale: FontScale {
		didSet { defaults.set(fontScale.rawValue, forKey: Keys.fontScale) }
	}
	var fontStyle: FontStyle {
		didSet { defaults.set(fontStyle.rawValue, forKey: Keys.fontStyle) }
	}
	var isMiniPlayer: Bool {
		didSet { defaults.set(isMiniPlayer, forKey: Keys.isMiniPlayer) }
	}
	var autoAdvance: Bool {
		didSet { defaults.set(autoAdvance, forKey: Keys.autoAdvance) }
	}
	var globalHotKeyEnabled: Bool {
		didSet { defaults.set(globalHotKeyEnabled, forKey: Keys.globalHotKeyEnabled) }
	}
	var serverBaseURLString: String {
		didSet { defaults.set(serverBaseURLString, forKey: Keys.serverBaseURL) }
	}
	var readingRibbon: ReadingRibbon? {
		didSet {
			if let readingRibbon, let data = try? JSONEncoder().encode(readingRibbon) {
				defaults.set(data, forKey: Keys.readingRibbon)
			} else {
				defaults.removeObject(forKey: Keys.readingRibbon)
			}
		}
	}
	var isPinnedOnTop: Bool {
		didSet { defaults.set(isPinnedOnTop, forKey: Keys.isPinnedOnTop) }
	}
	var detachedFrameString: String? {
		didSet {
			if let detachedFrameString {
				defaults.set(detachedFrameString, forKey: Keys.detachedFrame)
			} else {
				defaults.removeObject(forKey: Keys.detachedFrame)
			}
		}
	}
	var expandedWidth: Double {
		didSet { defaults.set(expandedWidth, forKey: Keys.expandedWidth) }
	}
	var expandedHeight: Double {
		didSet { defaults.set(expandedHeight, forKey: Keys.expandedHeight) }
	}

	var serverBaseURL: URL {
		URLSafety.validateServerBaseURL(serverBaseURLString) ?? URLSafety.defaultServerBaseURL
	}

	init(defaults: UserDefaults = .standard) {
		self.defaults = defaults

		let resolvedBook = CanonCatalog.bookOrDefault(number: defaults.read(Keys.bookNumber, default: 1))
		let resolvedChapter = CanonCatalog.clampChapter(
			resolvedBook,
			chapter: defaults.read(Keys.chapter, default: 1)
		)
		let maxV = CanonCatalog.maxVerse(book: resolvedBook, chapter: resolvedChapter)

		self.bookNumber = resolvedBook.number
		self.chapter = resolvedChapter
		self.verse = max(1, min(maxV, defaults.read(Keys.verse, default: 1)))

		let rawSeconds = defaults.double(forKey: Keys.lastAudioSeconds)
		self.lastAudioSeconds = rawSeconds.isFinite && rawSeconds >= 0 ? rawSeconds : 0

		self.audioLang = defaults.readEnum(Keys.audioLang, default: .ko)
		self.playbackRate = PlaybackSpeed.normalize(defaults.read(Keys.playbackRate, default: 1.0)) ?? 1.0
		self.readingMode = defaults.readEnum(Keys.readingMode, default: .bilingual)
		self.stackOrder = defaults.readEnum(Keys.stackOrder, default: .enFirst)
		self.theme = defaults.readEnum(Keys.theme, default: .system)
		self.fontScale = defaults.readEnum(Keys.fontScale, default: .medium)
		self.fontStyle = defaults.readEnum(Keys.fontStyle, default: .sans)
		self.isMiniPlayer = defaults.bool(forKey: Keys.isMiniPlayer)
		self.autoAdvance = defaults.read(Keys.autoAdvance, default: true)
		self.globalHotKeyEnabled = defaults.read(Keys.globalHotKeyEnabled, default: true)

		let validatedURL = defaults.string(forKey: Keys.serverBaseURL)
			.flatMap(URLSafety.validateServerBaseURL)
		self.serverBaseURLString = (validatedURL ?? URLSafety.defaultServerBaseURL).absoluteString

		if let ribbonData = defaults.data(forKey: Keys.readingRibbon),
			let decoded = try? JSONDecoder().decode(ReadingRibbon.self, from: ribbonData),
			let ribbonBook = CanonCatalog.book(number: decoded.bookNumber)
		{
			let ch = CanonCatalog.clampChapter(ribbonBook, chapter: decoded.chapter)
			let v = max(1, min(CanonCatalog.maxVerse(book: ribbonBook, chapter: ch), decoded.verse))
			self.readingRibbon = ReadingRibbon(bookNumber: ribbonBook.number, chapter: ch, verse: v)
		} else {
			self.readingRibbon = nil
		}

		self.isPinnedOnTop = defaults.read(Keys.isPinnedOnTop, default: true)
		self.detachedFrameString = defaults.string(forKey: Keys.detachedFrame)
		self.expandedWidth = defaults.readClamped(
			Keys.expandedWidth,
			default: WindowMetrics.defaultExpanded.width,
			in: WindowMetrics.minExpanded.width...WindowMetrics.maxExpanded.width
		)
		self.expandedHeight = defaults.readClamped(
			Keys.expandedHeight,
			default: WindowMetrics.defaultExpanded.height,
			in: WindowMetrics.minExpanded.height...WindowMetrics.maxExpanded.height
		)
	}
}

private extension UserDefaults {
	func read<T>(_ key: String, default fallback: T) -> T {
		object(forKey: key) as? T ?? fallback
	}

	func readEnum<T: RawRepresentable>(_ key: String, default fallback: T) -> T {
		(object(forKey: key) as? T.RawValue).flatMap(T.init(rawValue:)) ?? fallback
	}

	func readClamped(_ key: String, default fallback: Double, in range: ClosedRange<Double>) -> Double {
		guard let raw = object(forKey: key) as? Double, raw.isFinite else { return fallback }
		return min(range.upperBound, max(range.lowerBound, raw))
	}
}
