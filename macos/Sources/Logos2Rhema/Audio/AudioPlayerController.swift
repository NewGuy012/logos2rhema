import AVFoundation
import Foundation
import Logos2RhemaCore
import Observation

@MainActor
@Observable
public final class AudioPlayerController {
	public private(set) var activeTrack: AudioTrackOption?
	public private(set) var isPlaying = false
	public private(set) var isBuffering = false
	public private(set) var currentTime: Double = 0
	public private(set) var duration: Double = 0
	public private(set) var activeVerse: Int?
	public private(set) var errorMessage: String?
	public private(set) var playbackRate: Double = 1.0

	public var onStateChange: (() -> Void)?
	public var onTrackEnded: (() -> Void)?

	private let player = AVPlayer()
	private var currentTimings: [Int: Double]?
	private var pendingSeekSeconds: Double?
	private var shouldPlayWhenReady = false
	private var sleepVolumeMultiplier: Float = 1.0

	private var timeObserverToken: Any?
	private var statusObservation: NSKeyValueObservation?
	private var itemStatusObservation: NSKeyValueObservation?
	private var endObserver: NSObjectProtocol?
	private var failedObserver: NSObjectProtocol?

	public init() {
		player.actionAtItemEnd = .pause
		player.automaticallyWaitsToMinimizeStalling = true

		statusObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
			let status = player.timeControlStatus
			Task { @MainActor [weak self] in
				self?.handleTimeControlStatus(status)
			}
		}

		let interval = CMTime(seconds: 0.25, preferredTimescale: 600)
		timeObserverToken = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) {
			[weak self] time in
			let seconds = time.seconds
			MainActor.assumeIsolated {
				self?.handlePeriodicTick(seconds: seconds)
			}
		}
	}

	public func shutdown() {
		if let token = timeObserverToken {
			player.removeTimeObserver(token)
			timeObserverToken = nil
		}
		stopObservingItem()
		statusObservation?.invalidate()
		statusObservation = nil
		player.pause()
		player.replaceCurrentItem(with: nil)
	}

	public func loadTrack(
		_ track: AudioTrackOption,
		timings: [Int: Double]?,
		seekTo initialSeconds: Double? = nil,
		autoPlay: Bool
	) {
		guard let url = URL(string: track.url) else {
			errorMessage = "Audio stream URL was rejected."
			return
		}

		let isSameURL = activeTrack?.url == track.url && player.currentItem != nil
		activeTrack = track
		currentTimings = timings
		errorMessage = nil

		if isSameURL {
			if let initialSeconds {
				seek(to: initialSeconds)
			}
			if autoPlay {
				play()
			} else {
				pause()
			}
			onStateChange?()
			return
		}

		stopObservingItem()
		player.pause()
		currentTime = max(0, initialSeconds ?? 0)
		duration = 0
		activeVerse = nil
		pendingSeekSeconds = initialSeconds.flatMap { $0 > 0.1 ? $0 : nil }
		shouldPlayWhenReady = autoPlay
		isBuffering = autoPlay

		let asset = AVURLAsset(url: url)
		let item = AVPlayerItem(asset: asset)
		item.audioTimePitchAlgorithm = .timeDomain

		observeItem(item)
		player.replaceCurrentItem(with: item)
		player.volume = sleepVolumeMultiplier

		if autoPlay {
			player.playImmediately(atRate: Float(playbackRate))
		}
		onStateChange?()
	}

	public func clear() {
		stopObservingItem()
		player.pause()
		player.replaceCurrentItem(with: nil)
		activeTrack = nil
		currentTimings = nil
		pendingSeekSeconds = nil
		shouldPlayWhenReady = false
		isPlaying = false
		isBuffering = false
		currentTime = 0
		duration = 0
		activeVerse = nil
		errorMessage = nil
		onStateChange?()
	}

	public func play() {
		guard player.currentItem != nil else { return }
		if player.currentItem?.status == .failed, let track = activeTrack {
			let savedTime = currentTime
			loadTrack(track, timings: currentTimings, seekTo: savedTime, autoPlay: true)
			return
		}
		// Restart from beginning if at the end of a chapter.
		if duration > 0 && currentTime >= duration - 0.3 {
			seek(to: 0)
		}
		shouldPlayWhenReady = true
		errorMessage = nil
		player.volume = sleepVolumeMultiplier
		player.playImmediately(atRate: Float(playbackRate))
		onStateChange?()
	}

	public func pause() {
		shouldPlayWhenReady = false
		player.pause()
		isPlaying = false
		isBuffering = false
		onStateChange?()
	}

	public func togglePlay() {
		if isPlaying || isBuffering {
			pause()
		} else {
			play()
		}
	}

	public func seek(to seconds: Double) {
		guard seconds.isFinite else { return }
		let maxBound = duration > 0 ? duration : .greatestFiniteMagnitude
		let clamped = max(0, min(seconds, maxBound))
		currentTime = clamped
		updateActiveVerse(at: clamped, isNowPlaying: isPlaying)

		guard let item = player.currentItem else { return }
		if item.status != .readyToPlay {
			pendingSeekSeconds = clamped
			onStateChange?()
			return
		}
		pendingSeekSeconds = nil
		let target = CMTime(seconds: clamped, preferredTimescale: 600)
		player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
			Task { @MainActor [weak self] in
				self?.onStateChange?()
			}
		}
	}

	public func skip(by deltaSeconds: Double) {
		seek(to: currentTime + deltaSeconds)
	}

	public func jumpToVerse(_ verseNumber: Int, autoPlay: Bool = true) -> Bool {
		guard let currentTimings,
			let targetSec = AudioTimings.resolveTimeForVerse(currentTimings, verseNumber: verseNumber)
		else {
			return false
		}
		seek(to: targetSec)
		activeVerse = verseNumber
		if autoPlay && !isPlaying {
			play()
		}
		return true
	}

	public func setPlaybackRate(_ rawRate: Double) {
		guard let normalized = PlaybackSpeed.normalize(rawRate) else { return }
		playbackRate = normalized
		player.defaultRate = Float(normalized)
		if isPlaying {
			player.rate = Float(normalized)
		}
		onStateChange?()
	}

	public func setSleepVolumeMultiplier(_ multiplier: Float) {
		let clamped = max(0, min(1, multiplier))
		sleepVolumeMultiplier = clamped
		player.volume = clamped
	}

	public func resetSleepVolume() {
		sleepVolumeMultiplier = 1.0
		player.volume = 1.0
	}

	public func updateTimings(_ timings: [Int: Double]?) {
		currentTimings = timings
		updateActiveVerse(at: currentTime, isNowPlaying: isPlaying)
	}

	private func observeItem(_ item: AVPlayerItem) {
		itemStatusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
			let status = item.status
			let dur = item.duration.seconds
			let errMessage = item.error?.localizedDescription
			Task { @MainActor [weak self] in
				self?.handleItemStatus(status, durationSeconds: dur, errorMessage: errMessage)
			}
		}

		endObserver = NotificationCenter.default.addObserver(
			forName: .AVPlayerItemDidPlayToEndTime,
			object: item,
			queue: .main
		) { [weak self] _ in
			MainActor.assumeIsolated {
				self?.handleDidPlayToEnd()
			}
		}

		failedObserver = NotificationCenter.default.addObserver(
			forName: .AVPlayerItemFailedToPlayToEndTime,
			object: item,
			queue: .main
		) { [weak self] _ in
			MainActor.assumeIsolated {
				self?.handlePlaybackFailed()
			}
		}
	}

	private func stopObservingItem() {
		itemStatusObservation?.invalidate()
		itemStatusObservation = nil
		if let endObserver {
			NotificationCenter.default.removeObserver(endObserver)
			self.endObserver = nil
		}
		if let failedObserver {
			NotificationCenter.default.removeObserver(failedObserver)
			self.failedObserver = nil
		}
	}

	private func handleTimeControlStatus(_ status: AVPlayer.TimeControlStatus) {
		switch status {
		case .playing:
			isPlaying = true
			isBuffering = false
			errorMessage = nil
			updateActiveVerse(at: currentTime, isNowPlaying: true)
		case .waitingToPlayAtSpecifiedRate:
			isBuffering = true
		case .paused:
			isPlaying = false
			isBuffering = false
		@unknown default:
			break
		}
		onStateChange?()
	}

	private func handleItemStatus(
		_ status: AVPlayerItem.Status,
		durationSeconds: Double,
		errorMessage rawError: String?
	) {
		switch status {
		case .readyToPlay:
			if durationSeconds.isFinite && durationSeconds > 0 {
				duration = durationSeconds
			}
			if let pending = pendingSeekSeconds {
				pendingSeekSeconds = nil
				let clamped = duration > 0 ? min(pending, duration) : pending
				let target = CMTime(seconds: max(0, clamped), preferredTimescale: 600)
				player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero)
				currentTime = max(0, clamped)
			}
			if shouldPlayWhenReady && player.timeControlStatus != .playing {
				player.playImmediately(atRate: Float(playbackRate))
			}
			onStateChange?()
		case .failed:
			isPlaying = false
			isBuffering = false
			shouldPlayWhenReady = false
			errorMessage = rawError.map { _ in "Audio stream could not be loaded for this chapter." }
				?? "Audio stream unavailable."
			onStateChange?()
		default:
			break
		}
	}

	private func handlePeriodicTick(seconds: Double) {
		guard seconds.isFinite, seconds >= 0, pendingSeekSeconds == nil else { return }
		if let dur = player.currentItem?.duration.seconds, dur.isFinite, dur > 0 {
			duration = dur
		}
		currentTime = seconds
		if isPlaying {
			updateActiveVerse(at: seconds, isNowPlaying: true)
		}
		onStateChange?()
	}

	private func handleDidPlayToEnd() {
		shouldPlayWhenReady = false
		isPlaying = false
		isBuffering = false
		if duration > 0 { currentTime = duration }
		onStateChange?()
		onTrackEnded?()
	}

	private func handlePlaybackFailed() {
		shouldPlayWhenReady = false
		isPlaying = false
		isBuffering = false
		errorMessage = "Audio playback failed. Check your connection and press Play."
		onStateChange?()
	}

	private func updateActiveVerse(at seconds: Double, isNowPlaying: Bool) {
		guard let currentTimings, !currentTimings.isEmpty else {
			activeVerse = nil
			return
		}
		if isNowPlaying {
			activeVerse = AudioTimings.resolveVerseAtTime(currentTimings, seconds: seconds)
		}
	}
}
