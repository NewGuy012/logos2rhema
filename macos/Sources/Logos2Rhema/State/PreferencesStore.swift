import Foundation
import Logos2RhemaCore
import Observation

@MainActor
@Observable
public final class PreferencesStore {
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

	public static let defaultExpandedWidth: Double = 412
	public static let defaultExpandedHeight: Double = 440
	public static let minExpandedWidth: Double = 384
	public static let maxExpandedWidth: Double = 720
	public static let minExpandedHeight: Double = 300
	public static let maxExpandedHeight: Double = 900

	private let defaults: UserDefaults

	public var bookNumber: Int {
		didSet { defaults.set(bookNumber, forKey: Keys.bookNumber) }
	}
	public var chapter: Int {
		didSet { defaults.set(chapter, forKey: Keys.chapter) }
	}
	public var verse: Int {
		didSet { defaults.set(verse, forKey: Keys.verse) }
	}
	public var lastAudioSeconds: Double {
		didSet { defaults.set(lastAudioSeconds, forKey: Keys.lastAudioSeconds) }
	}
	public var audioLang: TranslationLanguage {
		didSet { defaults.set(audioLang.rawValue, forKey: Keys.audioLang) }
	}
	public var playbackRate: Double {
		didSet { defaults.set(playbackRate, forKey: Keys.playbackRate) }
	}
	public var readingMode: ReadingMode {
		didSet { defaults.set(readingMode.rawValue, forKey: Keys.readingMode) }
	}
	public var stackOrder: StackOrder {
		didSet { defaults.set(stackOrder.rawValue, forKey: Keys.stackOrder) }
	}
	public var theme: ReaderTheme {
		didSet { defaults.set(theme.rawValue, forKey: Keys.theme) }
	}
	public var fontScale: FontScale {
		didSet { defaults.set(fontScale.rawValue, forKey: Keys.fontScale) }
	}
	public var fontStyle: FontStyle {
		didSet { defaults.set(fontStyle.rawValue, forKey: Keys.fontStyle) }
	}
	public var isMiniPlayer: Bool {
		didSet { defaults.set(isMiniPlayer, forKey: Keys.isMiniPlayer) }
	}
	public var autoAdvance: Bool {
		didSet { defaults.set(autoAdvance, forKey: Keys.autoAdvance) }
	}
	public var globalHotKeyEnabled: Bool {
		didSet { defaults.set(globalHotKeyEnabled, forKey: Keys.globalHotKeyEnabled) }
	}
	public var serverBaseURLString: String {
		didSet { defaults.set(serverBaseURLString, forKey: Keys.serverBaseURL) }
	}
	public var readingRibbon: ReadingRibbon? {
		didSet {
			if let readingRibbon, let data = try? JSONEncoder().encode(readingRibbon) {
				defaults.set(data, forKey: Keys.readingRibbon)
			} else {
				defaults.removeObject(forKey: Keys.readingRibbon)
			}
		}
	}
	public var isPinnedOnTop: Bool {
		didSet { defaults.set(isPinnedOnTop, forKey: Keys.isPinnedOnTop) }
	}
	public var detachedFrameString: String? {
		didSet {
			if let detachedFrameString {
				defaults.set(detachedFrameString, forKey: Keys.detachedFrame)
			} else {
				defaults.removeObject(forKey: Keys.detachedFrame)
			}
		}
	}
	public var expandedWidth: Double {
		didSet { defaults.set(expandedWidth, forKey: Keys.expandedWidth) }
	}
	public var expandedHeight: Double {
		didSet { defaults.set(expandedHeight, forKey: Keys.expandedHeight) }
	}

	public var serverBaseURL: URL {
		URLSafety.validateServerBaseURL(serverBaseURLString) ?? URLSafety.defaultServerBaseURL
	}

	public init(defaults: UserDefaults = .standard) {
		self.defaults = defaults

		let rawBook = defaults.object(forKey: Keys.bookNumber) as? Int ?? 1
		let resolvedBook = CanonCatalog.bookOrDefault(number: rawBook)
		let rawChapter = defaults.object(forKey: Keys.chapter) as? Int ?? 1
		let resolvedChapter = CanonCatalog.clampChapter(resolvedBook, chapter: rawChapter)
		let rawVerse = defaults.object(forKey: Keys.verse) as? Int ?? 1
		let maxV = CanonCatalog.maxVerse(book: resolvedBook, chapter: resolvedChapter)

		self.bookNumber = resolvedBook.number
		self.chapter = resolvedChapter
		self.verse = max(1, min(maxV, rawVerse))

		let rawSeconds = defaults.double(forKey: Keys.lastAudioSeconds)
		self.lastAudioSeconds = rawSeconds.isFinite && rawSeconds >= 0 ? rawSeconds : 0

		self.audioLang = defaults.string(forKey: Keys.audioLang)
			.flatMap(TranslationLanguage.init(rawValue:)) ?? .ko
		let rawRate = defaults.object(forKey: Keys.playbackRate) as? Double ?? 1.0
		self.playbackRate = PlaybackSpeed.normalize(rawRate) ?? 1.0
		self.readingMode = defaults.string(forKey: Keys.readingMode)
			.flatMap(ReadingMode.init(rawValue:)) ?? .bilingual
		self.stackOrder = defaults.string(forKey: Keys.stackOrder)
			.flatMap(StackOrder.init(rawValue:)) ?? .enFirst
		self.theme = defaults.string(forKey: Keys.theme)
			.flatMap(ReaderTheme.init(rawValue:)) ?? .system
		self.fontScale = (defaults.object(forKey: Keys.fontScale) as? Double)
			.flatMap(FontScale.init(rawValue:)) ?? .medium
		self.fontStyle = defaults.string(forKey: Keys.fontStyle)
			.flatMap(FontStyle.init(rawValue:)) ?? .sans
		self.isMiniPlayer = defaults.bool(forKey: Keys.isMiniPlayer)
		self.autoAdvance = defaults.object(forKey: Keys.autoAdvance) as? Bool ?? true
		self.globalHotKeyEnabled = defaults.object(forKey: Keys.globalHotKeyEnabled) as? Bool ?? true

		let rawURL = defaults.string(forKey: Keys.serverBaseURL)
		if let rawURL, let valid = URLSafety.validateServerBaseURL(rawURL) {
			self.serverBaseURLString = valid.absoluteString
		} else {
			self.serverBaseURLString = URLSafety.defaultServerBaseURL.absoluteString
		}

		if let ribbonData = defaults.data(forKey: Keys.readingRibbon),
			let decoded = try? JSONDecoder().decode(ReadingRibbon.self, from: ribbonData),
			CanonCatalog.book(number: decoded.bookNumber) != nil
		{
			self.readingRibbon = decoded
		} else {
			self.readingRibbon = nil
		}

		self.isPinnedOnTop = defaults.object(forKey: Keys.isPinnedOnTop) as? Bool ?? true
		self.detachedFrameString = defaults.string(forKey: Keys.detachedFrame)
		let rawW = defaults.object(forKey: Keys.expandedWidth) as? Double ?? Self.defaultExpandedWidth
		let rawH = defaults.object(forKey: Keys.expandedHeight) as? Double ?? Self.defaultExpandedHeight
		self.expandedWidth = min(Self.maxExpandedWidth, max(Self.minExpandedWidth, rawW))
		self.expandedHeight = min(Self.maxExpandedHeight, max(Self.minExpandedHeight, rawH))
	}
}
