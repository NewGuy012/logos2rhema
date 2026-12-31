import AppKit
import Foundation
import Logos2RhemaCore
import Observation

public enum PopoverRoute: Equatable, Sendable {
	case reader
	case passagePicker
	case settings
}

@MainActor
@Observable
public final class AppState {
	public let prefs: PreferencesStore
	public let audio = AudioPlayerController()
	public let nowPlaying = NowPlayingBridge()
	public let hotKey = GlobalHotKeyManager()
	public let launchAtLogin = LaunchAtLoginManager()

	public private(set) var book: BookMeta
	public private(set) var chapter: Int
	public private(set) var koVerses: [VerseEntry] = []
	public private(set) var enVerses: [VerseEntry] = []
	public private(set) var alignedVerses: [AlignedVerse] = []
	public private(set) var koTimings: [Int: Double]?
	public private(set) var esvError: String?
	public private(set) var isLoadingEsv = false
	public private(set) var isLoadingAudioTrack = false
	public private(set) var audioNotice: String?
	public private(set) var sleepTimer = SleepTimerState()
	public private(set) var isFollowingAudio = true
	public private(set) var isDetached = false
	public var route: PopoverRoute = .reader
	public var showDisplayPopover = false

	public var onMiniPlayerChanged: ((Bool) -> Void)?
	public var onRouteChanged: ((PopoverRoute) -> Void)?
	public var onResizeExpanded: ((NSSize) -> Void)?
	public var onToggleDetached: (() -> Void)?
	public var onPinnedChanged: ((Bool) -> Void)?
	public var onPlaybackIconChanged: ((Bool) -> Void)?
	public var onToggleWindowHotKey: (() -> Void)?

	private let dataStore = BundledDataStore()
	private let apiClient: LogosAPIClient
	private var esvTask: Task<Void, Never>?
	private var audioTask: Task<Void, Never>?
	private var sleepTask: Task<Void, Never>?
	private var audioLoadSeq = 0
	private var lastSavedSecond = -1.0
	private var lastReportedPlaying = false
	private var hasBootstrapped = false

	public init(prefs: PreferencesStore = PreferencesStore()) {
		let initialBook = CanonCatalog.bookOrDefault(number: prefs.bookNumber)
		self.prefs = prefs
		self.book = initialBook
		self.chapter = CanonCatalog.clampChapter(initialBook, chapter: prefs.chapter)
		self.apiClient = LogosAPIClient(baseURL: prefs.serverBaseURL)
		self.audio.setPlaybackRate(prefs.playbackRate)

		audio.onStateChange = { [weak self] in
			self?.handleAudioStateChanged()
		}
		audio.onTrackEnded = { [weak self] in
			self?.handleTrackEnded()
		}

		nowPlaying.configure(callbacks: .init(
			onPlay: { [weak self] in self?.playOrLoadAudio() },
			onPause: { [weak self] in self?.audio.pause() },
			onTogglePlayPause: { [weak self] in self?.togglePlayPause() },
			onSkipForward: { [weak self] in self?.audio.skip(by: 10) },
			onSkipBackward: { [weak self] in self?.audio.skip(by: -10) },
			onNextChapter: { [weak self] in self?.stepChapter(1, preservePlayback: true) },
			onPreviousChapter: { [weak self] in self?.stepChapter(-1, preservePlayback: true) },
			onSeek: { [weak self] seconds in self?.audio.seek(to: seconds) }
		))

		hotKey.onTrigger = { [weak self] in
			self?.onToggleWindowHotKey?()
		}
		hotKey.setEnabled(prefs.globalHotKeyEnabled)
	}

	public var canGoPreviousChapter: Bool {
		CanonCatalog.adjacentChapter(bookNumber: book.number, chapter: chapter, delta: -1) != nil
	}

	public var canGoNextChapter: Bool {
		CanonCatalog.adjacentChapter(bookNumber: book.number, chapter: chapter, delta: 1) != nil
	}

	public var currentRefLabel: String {
		"\(book.koShort) \(chapter) · \(book.enShort) \(chapter)"
	}

	public var compactRefLabel: String {
		switch prefs.readingMode {
		case .bilingual:
			return "\(book.koShort) \(chapter) · \(book.enShort) \(chapter)"
		case .koOnly:
			return "\(book.ko) \(chapter)장"
		case .enOnly:
			return "\(book.en) \(chapter)"
		}
	}

	public func openPassagePicker() {
		showDisplayPopover = false
		route = route == .passagePicker ? .reader : .passagePicker
		onRouteChanged?(route)
	}

	public func openSettings() {
		showDisplayPopover = false
		route = route == .settings ? .reader : .settings
		onRouteChanged?(route)
	}

	public func returnToReader() {
		route = .reader
		onRouteChanged?(route)
	}

	public var expandedSize: NSSize {
		NSSize(width: prefs.expandedWidth, height: prefs.expandedHeight)
	}

	public func resizeExpanded(to rawSize: NSSize, persist: Bool) {
		let clamped = NSSize(
			width: min(PreferencesStore.maxExpandedWidth, max(PreferencesStore.minExpandedWidth, rawSize.width)),
			height: min(PreferencesStore.maxExpandedHeight, max(PreferencesStore.minExpandedHeight, rawSize.height))
		)
		if persist {
			prefs.expandedWidth = clamped.width
			prefs.expandedHeight = clamped.height
		}
		onResizeExpanded?(clamped)
	}

	public var hasKoreanTimings: Bool {
		guard let koTimings else { return false }
		return !koTimings.isEmpty
	}

	public var highlightedVerse: Int? {
		if let active = audio.activeVerse, prefs.audioLang == .ko {
			return active
		}
		return nil
	}

	public var currentArtistLabel: String {
		if prefs.audioLang == .ko {
			return AudioTimings.supertonicTrackLabel
		}
		return audio.activeTrack?.label ?? "David Cochran Heath (ESV)"
	}

	public func bootstrapIfNeeded() {
		guard !hasBootstrapped else { return }
		hasBootstrapped = true
		Task {
			await loadCurrentChapter(
				targetVerse: prefs.verse,
				restoreAudioSeconds: prefs.lastAudioSeconds,
				autoPlay: false
			)
		}
	}

	public func shutdown() {
		savePlaybackSnapshot()
		esvTask?.cancel()
		audioTask?.cancel()
		sleepTask?.cancel()
		hotKey.unregister()
		nowPlaying.invalidate()
		nowPlaying.clear()
		audio.shutdown()
	}

	public func setDetached(_ detached: Bool) {
		isDetached = detached
	}

	public func toggleDetached() {
		onToggleDetached?()
	}

	public func toggleMiniPlayer() {
		prefs.isMiniPlayer.toggle()
		onMiniPlayerChanged?(prefs.isMiniPlayer)
	}

	public func togglePinnedOnTop() {
		prefs.isPinnedOnTop.toggle()
		onPinnedChanged?(prefs.isPinnedOnTop)
	}

	public func setGlobalHotKeyEnabled(_ enabled: Bool) {
		prefs.globalHotKeyEnabled = enabled
		hotKey.setEnabled(enabled)
	}

	public func setReadingMode(_ mode: ReadingMode) {
		prefs.readingMode = mode
		if mode != .koOnly && enVerses.isEmpty && !isLoadingEsv {
			fetchEsvForCurrentChapter()
		}
	}

	public func toggleStackOrder() {
		prefs.stackOrder = prefs.stackOrder.toggled
	}

	public func setPlaybackRate(_ rate: Double) {
		guard let normalized = PlaybackSpeed.normalize(rate) else { return }
		prefs.playbackRate = normalized
		audio.setPlaybackRate(normalized)
	}

	public func setSleepTimer(_ preset: SleepTimerPreset) {
		sleepTask?.cancel()
		sleepTask = nil
		audio.resetSleepVolume()
		sleepTimer.set(preset)

		guard case .minutes = preset else { return }
		sleepTask = Task { [weak self] in
			while !Task.isCancelled {
				try? await Task.sleep(for: .seconds(1))
				guard let self, !Task.isCancelled else { return }
				guard self.audio.isPlaying else { continue }
				let expired = self.sleepTimer.tick(by: 1.0)
				self.audio.setSleepVolumeMultiplier(self.sleepTimer.fadeVolume())
				if expired {
					self.audio.pause()
					self.sleepTimer.reset()
					self.audio.resetSleepVolume()
					self.sleepTask = nil
					return
				}
			}
		}
	}

	public func selectAudioLanguage(_ lang: TranslationLanguage) {
		guard lang != prefs.audioLang else { return }
		let wasPlaying = audio.isPlaying || audio.isBuffering
		let syncVerse = audio.activeVerse ?? prefs.verse
		prefs.audioLang = lang
		audioNotice = nil
		isFollowingAudio = true
		Task {
			await loadAudioTrack(
				for: book,
				chapter: chapter,
				language: lang,
				targetVerse: lang == .ko ? syncVerse : nil,
				seekSeconds: nil,
				autoPlay: wasPlaying
			)
		}
	}

	public func togglePlayPause() {
		if audio.activeTrack != nil && audio.activeTrack?.language == prefs.audioLang {
			audio.togglePlay()
		} else {
			playOrLoadAudio()
		}
	}

	public func playOrLoadAudio() {
		if audio.activeTrack != nil && audio.activeTrack?.language == prefs.audioLang {
			audio.play()
			return
		}
		let restore = prefs.lastAudioSeconds > 0.5 ? prefs.lastAudioSeconds : nil
		Task {
			await loadAudioTrack(
				for: book,
				chapter: chapter,
				language: prefs.audioLang,
				targetVerse: restore == nil ? prefs.verse : nil,
				seekSeconds: restore,
				autoPlay: true
			)
		}
	}

	public func jumpTo(
		bookNumber: Int,
		chapter rawChapter: Int,
		verse rawVerse: Int? = nil,
		autoPlay: Bool? = nil
	) {
		let nextBook = CanonCatalog.bookOrDefault(number: bookNumber)
		let nextChapter = CanonCatalog.clampChapter(nextBook, chapter: rawChapter)
		let maxV = CanonCatalog.maxVerse(book: nextBook, chapter: nextChapter)
		let nextVerse = rawVerse.map { max(1, min(maxV, $0)) } ?? 1

		let sameChapter = nextBook.number == book.number && nextChapter == chapter
		route = .reader
		onRouteChanged?(route)
		showDisplayPopover = false

		if sameChapter {
			prefs.verse = nextVerse
			if prefs.audioLang == .ko {
				_ = selectVerse(nextVerse, autoPlay: autoPlay ?? (audio.isPlaying || rawVerse != nil))
			}
			return
		}

		let shouldAutoPlay = autoPlay ?? (audio.isPlaying || audio.isBuffering)
		book = nextBook
		chapter = nextChapter
		prefs.bookNumber = nextBook.number
		prefs.chapter = nextChapter
		prefs.verse = nextVerse
		prefs.lastAudioSeconds = 0
		isFollowingAudio = true

		Task {
			await loadCurrentChapter(
				targetVerse: rawVerse,
				restoreAudioSeconds: nil,
				autoPlay: shouldAutoPlay
			)
		}
	}

	public func stepChapter(_ delta: Int, preservePlayback: Bool? = nil) {
		guard let target = CanonCatalog.adjacentChapter(
			bookNumber: book.number,
			chapter: chapter,
			delta: delta
		) else {
			return
		}
		jumpTo(
			bookNumber: target.bookNumber,
			chapter: target.chapter,
			verse: 1,
			autoPlay: preservePlayback ?? (audio.isPlaying || audio.isBuffering)
		)
	}

	@discardableResult
	public func selectVerse(_ verseNumber: Int, autoPlay: Bool = true) -> Bool {
		prefs.verse = verseNumber
		isFollowingAudio = true
		if prefs.audioLang == .ko {
			if audio.activeTrack?.language == .ko {
				return audio.jumpToVerse(verseNumber, autoPlay: autoPlay)
			}
			Task {
				await loadAudioTrack(
					for: book,
					chapter: chapter,
					language: .ko,
					targetVerse: verseNumber,
					seekSeconds: nil,
					autoPlay: autoPlay
				)
			}
			return true
		}
		return false
	}

	public func setFollowingAudio(_ following: Bool) {
		isFollowingAudio = following
	}

	public func toggleReadingRibbon(verse: Int) {
		if let existing = prefs.readingRibbon,
			existing.matches(bookNumber: book.number, chapter: chapter, verse: verse)
		{
			prefs.readingRibbon = nil
		} else {
			prefs.readingRibbon = ReadingRibbon(bookNumber: book.number, chapter: chapter, verse: verse)
		}
	}

	public func jumpToReadingRibbon() {
		guard let ribbon = prefs.readingRibbon else { return }
		jumpTo(bookNumber: ribbon.bookNumber, chapter: ribbon.chapter, verse: ribbon.verse, autoPlay: false)
	}

	public func copyText(_ text: String) {
		let board = NSPasteboard.general
		board.clearContents()
		board.setString(text, forType: .string)
	}

	public func copyVerse(_ verse: AlignedVerse, mode: ReadingMode) {
		let ref = CanonCatalog.formatBilingualReference(book: book, chapter: chapter, verse: verse.verse)
		let body: String
		switch mode {
		case .koOnly:
			body = "\(verse.koText ?? "") — \(ref.ko)"
		case .enOnly:
			body = "\(verse.enText ?? "") — \(ref.en) (ESV)"
		case .bilingual:
			let lines = [verse.enText, verse.koText].compactMap { $0 }.joined(separator: "\n")
			body = "\(lines)\n— \(ref.en) (ESV) · \(ref.ko)"
		}
		copyText(body)
	}

	public func openInWeb(verse: Int? = nil) {
		let targetVerse = verse ?? audio.activeVerse ?? prefs.verse
		guard let url = URLSafety.webDeepLink(
			baseURL: prefs.serverBaseURL,
			usfm: book.usfm,
			chapter: chapter,
			verse: targetVerse
		) else {
			return
		}
		NSWorkspace.shared.open(url)
	}

	@discardableResult
	public func updateServerBaseURL(_ raw: String) -> Bool {
		guard let valid = URLSafety.validateServerBaseURL(raw) else { return false }
		prefs.serverBaseURLString = valid.absoluteString
		Task {
			await apiClient.setBaseURL(valid)
			enVerses = []
			rebuildAlignedVerses()
			if prefs.readingMode != .koOnly {
				fetchEsvForCurrentChapter()
			}
			await loadAudioTrack(
				for: book,
				chapter: chapter,
				language: prefs.audioLang,
				targetVerse: nil,
				seekSeconds: audio.currentTime,
				autoPlay: audio.isPlaying
			)
		}
		return true
	}

	public func resetServerBaseURL() {
		_ = updateServerBaseURL(URLSafety.defaultServerBaseURL.absoluteString)
	}

	private func loadCurrentChapter(
		targetVerse: Int?,
		restoreAudioSeconds: Double?,
		autoPlay: Bool
	) async {
		let activeBook = book
		let activeChapter = chapter

		let verses = await dataStore.krvChapter(usfm: activeBook.usfm, chapter: activeChapter)
		let timings = await dataStore.krvTimings(usfm: activeBook.usfm, chapter: activeChapter)
		guard activeBook.number == book.number, activeChapter == chapter else { return }

		koVerses = verses
		koTimings = timings
		enVerses = []
		esvError = nil
		audioNotice = nil
		audio.updateTimings(timings)
		rebuildAlignedVerses()

		if prefs.readingMode != .koOnly {
			fetchEsvForCurrentChapter()
		}
		await loadAudioTrack(
			for: activeBook,
			chapter: activeChapter,
			language: prefs.audioLang,
			targetVerse: restoreAudioSeconds == nil ? targetVerse : nil,
			seekSeconds: restoreAudioSeconds,
			autoPlay: autoPlay
		)
	}

	private func fetchEsvForCurrentChapter() {
		esvTask?.cancel()
		let activeBook = book
		let activeChapter = chapter
		isLoadingEsv = true
		esvError = nil

		esvTask = Task { [weak self] in
			guard let self else { return }
			do {
				let verses = try await self.apiClient.fetchEsvChapter(book: activeBook, chapter: activeChapter)
				guard !Task.isCancelled, activeBook.number == self.book.number, activeChapter == self.chapter else {
					return
				}
				self.enVerses = verses
				self.isLoadingEsv = false
				self.rebuildAlignedVerses()
			} catch is CancellationError {
				return
			} catch let apiError as LogosAPIError {
				guard !Task.isCancelled, activeBook.number == self.book.number, activeChapter == self.chapter else {
					return
				}
				self.isLoadingEsv = false
				self.esvError = apiError.userMessage
			} catch {
				guard !Task.isCancelled, activeBook.number == self.book.number, activeChapter == self.chapter else {
					return
				}
				self.isLoadingEsv = false
				self.esvError = "ESV text unavailable."
			}
		}
	}

	private func loadAudioTrack(
		for activeBook: BookMeta,
		chapter activeChapter: Int,
		language: TranslationLanguage,
		targetVerse: Int?,
		seekSeconds: Double?,
		autoPlay: Bool
	) async {
		audioTask?.cancel()
		audioLoadSeq += 1
		let seq = audioLoadSeq
		isLoadingAudioTrack = true
		audioNotice = nil

		let timings = language == .ko ? koTimings : nil
		var initialSec = seekSeconds
		if initialSec == nil, let targetVerse, let timings {
			initialSec = AudioTimings.resolveTimeForVerse(timings, verseNumber: targetVerse)
		}

		audioTask = Task { [weak self] in
			guard let self else { return }
			do {
				let tracks = try await self.apiClient.fetchAudioTracks(
					usfm: activeBook.usfm,
					chapter: activeChapter,
					language: language
				)
				guard !Task.isCancelled, seq == self.audioLoadSeq else { return }
				self.isLoadingAudioTrack = false
				guard let track = tracks.first(where: { $0.language == language }) else {
					self.audio.clear()
					self.audioNotice = "No \(language.codeLabel) audio available for this chapter."
					return
				}
				self.audio.loadTrack(track, timings: timings, seekTo: initialSec, autoPlay: autoPlay)
			} catch is CancellationError {
				return
			} catch let apiError as LogosAPIError {
				guard !Task.isCancelled, seq == self.audioLoadSeq else { return }
				self.isLoadingAudioTrack = false
				self.audioNotice = apiError.userMessage
			} catch {
				guard !Task.isCancelled, seq == self.audioLoadSeq else { return }
				self.isLoadingAudioTrack = false
				self.audioNotice = "Audio track could not be loaded."
			}
		}
	}

	private func rebuildAlignedVerses() {
		alignedVerses = AlignedVerse.align(ko: koVerses, en: enVerses)
	}

	private func handleAudioStateChanged() {
		if audio.isPlaying != lastReportedPlaying {
			lastReportedPlaying = audio.isPlaying
			onPlaybackIconChanged?(audio.isPlaying)
		}
		if let activeVerse = audio.activeVerse, prefs.audioLang == .ko {
			prefs.verse = activeVerse
		}
		if !audio.isPlaying || abs(audio.currentTime - lastSavedSecond) >= 2.0 {
			savePlaybackSnapshot()
		}
		nowPlaying.update(
			book: book,
			chapter: chapter,
			activeVerse: prefs.audioLang == .ko ? audio.activeVerse : nil,
			artist: currentArtistLabel,
			elapsedTime: audio.currentTime,
			duration: audio.duration,
			playbackRate: audio.playbackRate,
			isPlaying: audio.isPlaying
		)
	}

	private func handleTrackEnded() {
		if sleepTimer.preset == .endOfChapter {
			sleepTimer.reset()
			audio.resetSleepVolume()
			return
		}
		if prefs.autoAdvance && canGoNextChapter {
			stepChapter(1, preservePlayback: true)
		}
	}

	private func savePlaybackSnapshot() {
		lastSavedSecond = audio.currentTime
		prefs.lastAudioSeconds = audio.currentTime
	}
}
