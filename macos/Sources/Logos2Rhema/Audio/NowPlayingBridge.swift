import Foundation
import Logos2RhemaCore
import MediaPlayer

@MainActor
public final class NowPlayingBridge {
	public struct Callbacks {
		public var onPlay: () -> Void
		public var onPause: () -> Void
		public var onTogglePlayPause: () -> Void
		public var onSkipForward: () -> Void
		public var onSkipBackward: () -> Void
		public var onNextChapter: () -> Void
		public var onPreviousChapter: () -> Void
		public var onSeek: (Double) -> Void
	}

	private let commandCenter = MPRemoteCommandCenter.shared()
	private var tokens: [Any] = []
	private var callbacks: Callbacks?

	public init() {}

	public func configure(callbacks: Callbacks) {
		invalidate()
		self.callbacks = callbacks

		tokens.append(commandCenter.playCommand.addTarget { [weak self] _ in
			self?.callbacks?.onPlay()
			return .success
		})
		tokens.append(commandCenter.pauseCommand.addTarget { [weak self] _ in
			self?.callbacks?.onPause()
			return .success
		})
		tokens.append(commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
			self?.callbacks?.onTogglePlayPause()
			return .success
		})

		commandCenter.skipForwardCommand.preferredIntervals = [10]
		tokens.append(commandCenter.skipForwardCommand.addTarget { [weak self] _ in
			self?.callbacks?.onSkipForward()
			return .success
		})

		commandCenter.skipBackwardCommand.preferredIntervals = [10]
		tokens.append(commandCenter.skipBackwardCommand.addTarget { [weak self] _ in
			self?.callbacks?.onSkipBackward()
			return .success
		})

		tokens.append(commandCenter.nextTrackCommand.addTarget { [weak self] _ in
			self?.callbacks?.onNextChapter()
			return .success
		})
		tokens.append(commandCenter.previousTrackCommand.addTarget { [weak self] _ in
			self?.callbacks?.onPreviousChapter()
			return .success
		})
		tokens.append(commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
			guard let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
				return .commandFailed
			}
			self?.callbacks?.onSeek(positionEvent.positionTime)
			return .success
		})
	}

	public func update(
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

	public func clear() {
		let center = MPNowPlayingInfoCenter.default()
		center.nowPlayingInfo = nil
		center.playbackState = .stopped
	}

	public func invalidate() {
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
		tokens.removeAll()
		callbacks = nil
	}
}
