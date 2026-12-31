import AVFoundation
import Foundation
import Logos2RhemaCore
import Observation

@MainActor
@Observable
final class AudioPlayerController {
	private(set) var activeTrack: AudioTrackOption?
	private(set) var isPlaying = false
	private(set) var isBuffering = false
	private(set) var currentTime: Double = 0
	private(set) var duration: Double = 0
	private(set) var activeVerse: Int?
	private(set) var errorMessage: String?
	private(set) var playbackRate: Double = 1.0

	var onStateChange: ((_ isPeriodicTick: Bool) -> Void)?
	var onTrackEnded: (() -> Void)?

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

	init() {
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

	func shutdown() {
		if let token = timeObserverToken {
			player.removeTimeObserver(token)
			timeObserverToken = nil
		}
		statusObservation?.invalidate()
		statusObservation = nil
		onStateChange = nil
		onTrackEnded = nil
		clear()
	}

	func loadTrack(
		_ track: AudioTrackOption,
		timings: [Int: Double]?,
		seekTo initialSeconds: Double? = nil,
		autoPlay: Bool
	) {
		guard let url = URL(string: track.url), URLSafety.isSafeAudioPlaybackURL(url) else {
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
			autoPlay ? play() : pause()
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

		let item = AVPlayerItem(asset: AVURLAsset(url: url))
		item.audioTimePitchAlgorithm = .timeDomain

		observeItem(item)
		player.replaceCurrentItem(with: item)
		player.volume = sleepVolumeMultiplier

		if autoPlay {
			player.playImmediately(atRate: Float(playbackRate))
		}
		onStateChange?(false)
	}

	func clear() {
		stopObservingItem()
		player.pause()
		player.replaceCurrentItem(with: nil)
		activeTrack = nil
		currentTimings = nil
		pendingSeekSeconds = nil
		stopPlaybackFlags()
		currentTime = 0
		duration = 0
		activeVerse = nil
		errorMessage = nil
		onStateChange?(false)
	}

	func play() {
		guard player.currentItem != nil else { return }
		if player.currentItem?.status == .failed, let track = activeTrack {
			loadTrack(track, timings: currentTimings, seekTo: currentTime, autoPlay: true)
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
		onStateChange?(false)
	}

	func pause() {
		player.pause()
		stopPlaybackFlags()
		onStateChange?(false)
	}

	func togglePlay() {
		if isPlaying || isBuffering {
			pause()
		} else {
			play()
		}
	}

	func seek(to seconds: Double) {
		guard seconds.isFinite else { return }
		let maxBound = duration > 0 ? duration : .greatestFiniteMagnitude
		let clamped = max(0, min(seconds, maxBound))
		currentTime = clamped
		updateActiveVerse(at: clamped)

		guard let item = player.currentItem else { return }
		if item.status != .readyToPlay {
			pendingSeekSeconds = clamped
			onStateChange?(false)
			return
		}
		pendingSeekSeconds = nil
		seekPlayer(to: clamped, notifyOnCompletion: true)
	}

	func skip(by deltaSeconds: Double) {
		seek(to: currentTime + deltaSeconds)
	}

	func jumpToVerse(_ verseNumber: Int, autoPlay: Bool = true) -> Bool {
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

	func setPlaybackRate(_ rawRate: Double) {
		guard let normalized = PlaybackSpeed.normalize(rawRate) else { return }
		playbackRate = normalized
		player.defaultRate = Float(normalized)
		if isPlaying {
			player.rate = Float(normalized)
		}
		onStateChange?(false)
	}

	func setSleepVolumeMultiplier(_ multiplier: Float) {
		let clamped = max(0, min(1, multiplier))
		sleepVolumeMultiplier = clamped
		player.volume = clamped
	}

	func resetSleepVolume() {
		sleepVolumeMultiplier = 1.0
		player.volume = 1.0
	}

	func updateTimings(_ timings: [Int: Double]?) {
		currentTimings = timings
		if isPlaying || currentTime > 0 {
			updateActiveVerse(at: currentTime)
		} else {
			activeVerse = nil
		}
	}

	private func observeItem(_ item: AVPlayerItem) {
		itemStatusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
			let status = item.status
			let dur = item.duration.seconds
			let hasError = item.error != nil
			Task { @MainActor [weak self] in
				self?.handleItemStatus(status, durationSeconds: dur, hasError: hasError)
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

	private func stopPlaybackFlags() {
		shouldPlayWhenReady = false
		isPlaying = false
		isBuffering = false
	}

	private func seekPlayer(to seconds: Double, notifyOnCompletion: Bool) {
		let target = CMTime(seconds: max(0, seconds), preferredTimescale: 600)
		player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
			guard notifyOnCompletion else { return }
			Task { @MainActor [weak self] in
				self?.onStateChange?(false)
			}
		}
	}

	private func handleTimeControlStatus(_ status: AVPlayer.TimeControlStatus) {
		switch status {
		case .playing:
			isPlaying = true
			isBuffering = false
			errorMessage = nil
			updateActiveVerse(at: currentTime)
		case .waitingToPlayAtSpecifiedRate:
			isBuffering = true
		case .paused:
			isPlaying = false
			isBuffering = false
		@unknown default:
			break
		}
		onStateChange?(false)
	}

	private func handleItemStatus(
		_ status: AVPlayerItem.Status,
		durationSeconds: Double,
		hasError: Bool
	) {
		switch status {
		case .readyToPlay:
			if durationSeconds.isFinite && durationSeconds > 0 {
				duration = durationSeconds
			}
			if let pending = pendingSeekSeconds {
				pendingSeekSeconds = nil
				let clamped = max(0, duration > 0 ? min(pending, duration) : pending)
				seekPlayer(to: clamped, notifyOnCompletion: false)
				currentTime = clamped
				updateActiveVerse(at: clamped)
			}
			if shouldPlayWhenReady && player.timeControlStatus != .playing {
				player.playImmediately(atRate: Float(playbackRate))
			}
			onStateChange?(false)
		case .failed:
			stopPlaybackFlags()
			errorMessage = hasError
				? "Audio stream could not be loaded for this chapter."
				: "Audio stream unavailable."
			onStateChange?(false)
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
			updateActiveVerse(at: seconds)
		}
		onStateChange?(true)
	}

	private func handleDidPlayToEnd() {
		stopPlaybackFlags()
		if duration > 0 { currentTime = duration }
		onStateChange?(false)
		onTrackEnded?()
	}

	private func handlePlaybackFailed() {
		stopPlaybackFlags()
		errorMessage = "Audio playback failed. Check your connection and press Play."
		onStateChange?(false)
	}

	private func updateActiveVerse(at seconds: Double) {
		guard let currentTimings, !currentTimings.isEmpty else {
			activeVerse = nil
			return
		}
		activeVerse = AudioTimings.resolveVerseAtTime(currentTimings, seconds: seconds)
	}
}
