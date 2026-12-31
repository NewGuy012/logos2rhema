import AppKit
import Foundation
import Logos2RhemaCore
import Observation

enum PopoverRoute: Equatable, Sendable {
	case reader
	case passagePicker
	case settings
}

struct ScrollRequest: Equatable {
	let token: Int
	let verse: Int?
}

@MainActor
@Observable
final class AppState {
	private struct NowPlayingSignature: Equatable {
		let bookNumber: Int
		let chapter: Int
		let activeVerse: Int?
		let artist: String
		let durationSeconds: Int
		let playbackRate: Double
		let isPlaying: Bool
	}

	let prefs: PreferencesStore
	let audio = AudioPlayerController()
	let nowPlaying = NowPlayingBridge()
	let hotKey = GlobalHotKeyManager()
	let launchAtLogin = LaunchAtLoginManager()

	private(set) var book: BookMeta
	private(set) var chapter: Int
	private(set) var koVerses: [VerseEntry] = []
	private(set) var enVerses: [VerseEntry] = []
	private(set) var alignedVerses: [AlignedVerse] = []
	private(set) var koTimings: [Int: Double]?
	private(set) var esvError: String?
	private(set) var isLoadingEsv = false
	private(set) var isLoadingAudioTrack = false
	private(set) var audioNotice: String?
	private(set) var sleepTimer = SleepTimerState()
	private(set) var route: PopoverRoute = .reader
	private(set) var scrollRequest: ScrollRequest?
	var isFollowingAudio = true
	var isDetached = false
	var showDisplayPopover = false

	var onLayoutNeedsUpdate: (() -> Void)?
	var onResizeExpanded: ((NSSize) -> Void)?
	var onToggleDetached: (() -> Void)?
	var onPinnedChanged: ((Bool) -> Void)?
	var onPlaybackIconChanged: ((Bool) -> Void)?
	var onToggleWindowHotKey: (() -> Void)?

	private let dataStore = BundledDataStore()
	private let apiClient: LogosAPIClient
	private var chapterTask: Task<Void, Never>?
	private var esvTask: Task<Void, Never>?
	private var audioTask: Task<Void, Never>?
	private var sleepTask: Task<Void, Never>?
	private var audioLoadSeq = 0
	private var scrollToken = 0
	private var lastSavedSecond = -1.0
	private var lastReportedPlaying = false
	private var lastNowPlayingSignature: NowPlayingSignature?
	private var hasBootstrapped = false

	init(prefs: PreferencesStore = PreferencesStore()) {
		let initialBook = CanonCatalog.bookOrDefault(number: prefs.bookNumber)
		self.prefs = prefs
		self.book = initialBook
		self.chapter = CanonCatalog.clampChapter(initialBook, chapter: prefs.chapter)
		self.apiClient = LogosAPIClient(baseURL: prefs.serverBaseURL)
		self.audio.setPlaybackRate(prefs.playbackRate)

		audio.onStateChange = { [weak self] isPeriodicTick in
			self?.handleAudioStateChanged(isPeriodicTick: isPeriodicTick)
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

	var canGoPreviousChapter: Bool {
		CanonCatalog.adjacentChapter(bookNumber: book.number, chapter: chapter, delta: -1) != nil
	}

	var canGoNextChapter: Bool {
		CanonCatalog.adjacentChapter(bookNumber: book.number, chapter: chapter, delta: 1) != nil
	}

	var isCompactPresentation: Bool {
		prefs.isMiniPlayer && route == .reader
	}

	var currentRefLabel: String {
		"\(book.koShort) \(chapter) · \(book.enShort) \(chapter)"
	}

	var compactRefLabel: String {
		switch prefs.readingMode {
		case .bilingual: currentRefLabel
		case .koOnly: "\(book.ko) \(chapter)장"
		case .enOnly: "\(book.en) \(chapter)"
		}
	}

	var expandedSize: NSSize {
		NSSize(width: prefs.expandedWidth, height: prefs.expandedHeight)
	}

	var highlightedVerse: Int? {
		guard prefs.audioLang == .ko else { return nil }
		return audio.activeVerse
	}

	var currentArtistLabel: String {
		if prefs.audioLang == .ko {
			return AudioTimings.supertonicTrackLabel
		}
		return audio.activeTrack?.label ?? "David Cochran Heath (ESV)"
	}

	func openPassagePicker() {
		setRoute(route == .passagePicker ? .reader : .passagePicker)
	}

	func openSettings() {
		setRoute(route == .settings ? .reader : .settings)
	}

	func returnToReader() {
		setRoute(.reader)
	}

	func resizeExpanded(to rawSize: NSSize, persist: Bool) {
		let clamped = NSSize(
			width: min(WindowMetrics.maxExpanded.width, max(WindowMetrics.minExpanded.width, rawSize.width)),
			height: min(WindowMetrics.maxExpanded.height, max(WindowMetrics.minExpanded.height, rawSize.height))
		)
		if persist {
			prefs.expandedWidth = clamped.width
			prefs.expandedHeight = clamped.height
		}
		onResizeExpanded?(clamped)
	}

	func bootstrapIfNeeded() {
		guard !hasBootstrapped else { return }
		hasBootstrapped = true
		startChapterLoad(
			targetVerse: prefs.verse,
			restoreAudioSeconds: prefs.lastAudioSeconds,
			autoPlay: false
		)
	}

	func shutdown() {
		savePlaybackSnapshot()
		chapterTask?.cancel()
		esvTask?.cancel()
		audioTask?.cancel()
		sleepTask?.cancel()
		hotKey.unregister()
		nowPlaying.invalidate()
		nowPlaying.clear()
		audio.shutdown()
	}

	func toggleDetached() {
		onToggleDetached?()
	}

	func toggleMiniPlayer() {
		prefs.isMiniPlayer.toggle()
		onLayoutNeedsUpdate?()
	}

	func togglePinnedOnTop() {
		prefs.isPinnedOnTop.toggle()
		onPinnedChanged?(prefs.isPinnedOnTop)
	}

	func setGlobalHotKeyEnabled(_ enabled: Bool) {
		prefs.globalHotKeyEnabled = enabled
		hotKey.setEnabled(enabled)
	}

	func setReadingMode(_ mode: ReadingMode) {
		prefs.readingMode = mode
		if mode != .koOnly && enVerses.isEmpty && !isLoadingEsv {
			fetchEsvForCurrentChapter()
		}
	}

	func setPlaybackRate(_ rate: Double) {
		guard let normalized = PlaybackSpeed.normalize(rate) else { return }
		prefs.playbackRate = normalized
		audio.setPlaybackRate(normalized)
	}

	func setSleepTimer(_ preset: SleepTimerPreset) {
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

	func selectAudioLanguage(_ lang: TranslationLanguage) {
		guard lang != prefs.audioLang else { return }
		let wasPlaying = audio.isPlaying || audio.isBuffering
		let syncVerse = audio.activeVerse ?? prefs.verse
		prefs.audioLang = lang
		audioNotice = nil
		isFollowingAudio = true
		loadAudioTrack(
			for: book,
			chapter: chapter,
			language: lang,
			targetVerse: lang == .ko ? syncVerse : nil,
			seekSeconds: nil,
			autoPlay: wasPlaying
		)
	}

	func togglePlayPause() {
		if audio.activeTrack?.language == prefs.audioLang {
			audio.togglePlay()
		} else {
			playOrLoadAudio()
		}
	}

	func playOrLoadAudio() {
		if audio.activeTrack?.language == prefs.audioLang {
			audio.play()
			return
		}
		let restore = prefs.lastAudioSeconds > 0.5 ? prefs.lastAudioSeconds : nil
		loadAudioTrack(
			for: book,
			chapter: chapter,
			language: prefs.audioLang,
			targetVerse: restore == nil ? prefs.verse : nil,
			seekSeconds: restore,
			autoPlay: true
		)
	}

	func jumpTo(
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
		setRoute(.reader)

		if sameChapter {
			prefs.verse = nextVerse
			if rawVerse != nil {
				requestScroll(to: nextVerse)
			}
			if prefs.audioLang == .ko {
				_ = selectVerse(nextVerse, autoPlay: autoPlay ?? (audio.isPlaying || rawVerse != nil))
			}
			return
		}

		let shouldAutoPlay = autoPlay ?? (audio.isPlaying || audio.isBuffering)
		audio.clear()
		book = nextBook
		chapter = nextChapter
		prefs.bookNumber = nextBook.number
		prefs.chapter = nextChapter
		prefs.verse = nextVerse
		prefs.lastAudioSeconds = 0
		isFollowingAudio = true

		startChapterLoad(
			targetVerse: rawVerse,
			restoreAudioSeconds: nil,
			autoPlay: shouldAutoPlay
		)
	}

	func stepChapter(_ delta: Int, preservePlayback: Bool? = nil) {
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
	func selectVerse(_ verseNumber: Int, autoPlay: Bool = true) -> Bool {
		prefs.verse = verseNumber
		isFollowingAudio = true
		guard prefs.audioLang == .ko else { return false }
		if audio.activeTrack?.language == .ko {
			return audio.jumpToVerse(verseNumber, autoPlay: autoPlay)
		}
		loadAudioTrack(
			for: book,
			chapter: chapter,
			language: .ko,
			targetVerse: verseNumber,
			seekSeconds: nil,
			autoPlay: autoPlay
		)
		return true
	}

	func toggleReadingRibbon(verse: Int) {
		if let existing = prefs.readingRibbon,
			existing.matches(bookNumber: book.number, chapter: chapter, verse: verse)
		{
			prefs.readingRibbon = nil
		} else {
			prefs.readingRibbon = ReadingRibbon(bookNumber: book.number, chapter: chapter, verse: verse)
		}
	}

	func jumpToReadingRibbon() {
		guard let ribbon = prefs.readingRibbon else { return }
		jumpTo(bookNumber: ribbon.bookNumber, chapter: ribbon.chapter, verse: ribbon.verse, autoPlay: false)
	}

	func copyVerse(_ verse: AlignedVerse, mode: ReadingMode) {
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
		let board = NSPasteboard.general
		board.clearContents()
		board.setString(body, forType: .string)
	}

	func openInWeb(verse: Int? = nil) {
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
	func updateServerBaseURL(_ raw: String) -> Bool {
		guard let valid = URLSafety.validateServerBaseURL(raw) else { return false }
		prefs.serverBaseURLString = valid.absoluteString
		Task {
			await apiClient.setBaseURL(valid)
			enVerses = []
			rebuildAlignedVerses()
			if prefs.readingMode != .koOnly {
				fetchEsvForCurrentChapter()
			}
			loadAudioTrack(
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

	func resetServerBaseURL() {
		_ = updateServerBaseURL(URLSafety.defaultServerBaseURL.absoluteString)
	}

	private func setRoute(_ next: PopoverRoute) {
		showDisplayPopover = false
		route = next
		onLayoutNeedsUpdate?()
	}

	private func requestScroll(to verse: Int?) {
		scrollToken += 1
		scrollRequest = ScrollRequest(token: scrollToken, verse: verse)
	}

	private func startChapterLoad(
		targetVerse: Int?,
		restoreAudioSeconds: Double?,
		autoPlay: Bool
	) {
		chapterTask?.cancel()
		let activeBook = book
		let activeChapter = chapter

		chapterTask = Task { [weak self] in
			guard let self else { return }
			let verses = await self.dataStore.krvChapter(usfm: activeBook.usfm, chapter: activeChapter)
			let timings = await self.dataStore.krvTimings(usfm: activeBook.usfm, chapter: activeChapter)
			guard !Task.isCancelled, activeBook.number == self.book.number, activeChapter == self.chapter else {
				return
			}

			self.koVerses = verses
			self.koTimings = timings
			self.enVerses = []
			self.esvError = nil
			self.audioNotice = nil
			self.audio.updateTimings(timings)
			self.rebuildAlignedVerses()
			self.requestScroll(to: targetVerse.flatMap { $0 > 1 ? $0 : nil })

			if self.prefs.readingMode != .koOnly {
				self.fetchEsvForCurrentChapter()
			}
			self.loadAudioTrack(
				for: activeBook,
				chapter: activeChapter,
				language: self.prefs.audioLang,
				targetVerse: restoreAudioSeconds == nil ? targetVerse : nil,
				seekSeconds: restoreAudioSeconds,
				autoPlay: autoPlay
			)
		}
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
			} catch {
				guard !Task.isCancelled, activeBook.number == self.book.number, activeChapter == self.chapter else {
					return
				}
				self.isLoadingEsv = false
				self.esvError = Self.errorMessage(for: error, fallback: "ESV text unavailable.")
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
	) {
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
			} catch {
				guard !Task.isCancelled, seq == self.audioLoadSeq else { return }
				self.isLoadingAudioTrack = false
				if self.audio.activeTrack?.language != language {
					self.audio.clear()
				}
				self.audioNotice = Self.errorMessage(for: error, fallback: "Audio track could not be loaded.")
			}
		}
	}

	private func rebuildAlignedVerses() {
		alignedVerses = AlignedVerse.align(ko: koVerses, en: enVerses)
	}

	private func handleAudioStateChanged(isPeriodicTick: Bool) {
		if audio.isPlaying != lastReportedPlaying {
			lastReportedPlaying = audio.isPlaying
			onPlaybackIconChanged?(audio.isPlaying)
		}
		if let activeVerse = audio.activeVerse, prefs.audioLang == .ko {
			prefs.verse = activeVerse
		}
		let saveThreshold = audio.isPlaying ? 2.0 : 0.01
		if abs(audio.currentTime - lastSavedSecond) >= saveThreshold {
			savePlaybackSnapshot()
		}

		let activeVerse = prefs.audioLang == .ko ? audio.activeVerse : nil
		let artist = currentArtistLabel
		let signature = NowPlayingSignature(
			bookNumber: book.number,
			chapter: chapter,
			activeVerse: activeVerse,
			artist: artist,
			durationSeconds: audio.duration.isFinite ? Int(audio.duration.rounded()) : 0,
			playbackRate: audio.playbackRate,
			isPlaying: audio.isPlaying
		)
		if !isPeriodicTick || signature != lastNowPlayingSignature {
			lastNowPlayingSignature = signature
			nowPlaying.update(
				book: book,
				chapter: chapter,
				activeVerse: activeVerse,
				artist: artist,
				elapsedTime: audio.currentTime,
				duration: audio.duration,
				playbackRate: audio.playbackRate,
				isPlaying: audio.isPlaying
			)
		}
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

	private static func errorMessage(for error: Error, fallback: String) -> String {
		(error as? LogosAPIError)?.userMessage ?? fallback
	}
}
