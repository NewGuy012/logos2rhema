import Foundation
import Logos2RhemaCore
import MediaPlayer

@MainActor
final class NowPlayingBridge {
	struct Callbacks {
		var onPlay: () -> Void
		var onPause: () -> Void
		var onTogglePlayPause: () -> Void
		var onSkipForward: () -> Void
		var onSkipBackward: () -> Void
		var onNextChapter: () -> Void
		var onPreviousChapter: () -> Void
		var onSeek: (Double) -> Void
	}

	private let commandCenter = MPRemoteCommandCenter.shared()
	private var callbacks: Callbacks?

	func configure(callbacks: Callbacks) {
		invalidate()
		self.callbacks = callbacks

		register(commandCenter.playCommand) { $0.onPlay() }
		register(commandCenter.pauseCommand) { $0.onPause() }
		register(commandCenter.togglePlayPauseCommand) { $0.onTogglePlayPause() }

		commandCenter.skipForwardCommand.preferredIntervals = [10]
		register(commandCenter.skipForwardCommand) { $0.onSkipForward() }

		commandCenter.skipBackwardCommand.preferredIntervals = [10]
		register(commandCenter.skipBackwardCommand) { $0.onSkipBackward() }

		register(commandCenter.nextTrackCommand) { $0.onNextChapter() }
		register(commandCenter.previousTrackCommand) { $0.onPreviousChapter() }

		commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
			guard let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
				return .commandFailed
			}
			self?.callbacks?.onSeek(positionEvent.positionTime)
			return .success
		}
	}

	func update(
		book: BookMeta,
		chapter: Int,
		activeVerse: Int?,
		artist: String,
		elapsedTime: Double,
		duration: Double,
		playbackRate: Double,
		isPlaying: Bool
	) {
		let ref = CanonCatalog.formatBilingualReference(book: book, chapter: chapter, verse: activeVerse)
		var info: [String: Any] = [
			MPMediaItemPropertyTitle: "\(ref.ko) · \(ref.en)",
			MPMediaItemPropertyArtist: artist,
			MPMediaItemPropertyAlbumTitle: "Logos2Rhema",
			MPNowPlayingInfoPropertyElapsedPlaybackTime: max(0, elapsedTime),
			MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? playbackRate : 0.0,
			MPNowPlayingInfoPropertyDefaultPlaybackRate: playbackRate,
		]
		if duration.isFinite && duration > 0 {
			info[MPMediaItemPropertyPlaybackDuration] = duration
		}
		let center = MPNowPlayingInfoCenter.default()
		center.nowPlayingInfo = info
		center.playbackState = isPlaying ? .playing : .paused
	}

	func clear() {
		let center = MPNowPlayingInfoCenter.default()
		center.nowPlayingInfo = nil
		center.playbackState = .stopped
	}

	func invalidate() {
		let commands: [MPRemoteCommand] = [
			commandCenter.playCommand,
			commandCenter.pauseCommand,
			commandCenter.togglePlayPauseCommand,
			commandCenter.skipForwardCommand,
			commandCenter.skipBackwardCommand,
			commandCenter.nextTrackCommand,
			commandCenter.previousTrackCommand,
			commandCenter.changePlaybackPositionCommand,
		]
		for command in commands {
			command.removeTarget(nil)
		}
		callbacks = nil
	}

	private func register(_ command: MPRemoteCommand, action: @escaping (Callbacks) -> Void) {
		command.addTarget { [weak self] _ in
			guard let callbacks = self?.callbacks else { return .commandFailed }
			action(callbacks)
			return .success
		}
	}
}
