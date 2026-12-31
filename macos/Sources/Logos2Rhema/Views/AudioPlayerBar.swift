import Logos2RhemaCore
import SwiftUI

struct AudioPlayerBar: View {
	@Bindable var state: AppState
	let palette: LogosPalette
	@State private var speedHovered = false
	@State private var sleepHovered = false
	@State private var dragPreviewTime: Double?

	var body: some View {
		VStack(spacing: 10) {
			if let error = state.audio.errorMessage ?? state.audioNotice {
				HStack(spacing: 5) {
					Image(systemName: "exclamationmark.triangle")
						.font(.system(size: 10))
					Text(error)
						.font(.system(size: 10.5))
						.lineLimit(1)
					Spacer()
				}
				.foregroundStyle(palette.danger)
				.help(error)
			}

			scrubberBlock
			controlBar
		}
		.padding(.horizontal, 14)
		.padding(.vertical, 12)
		.background(palette.surface.opacity(palette.usesSystemMaterial ? 0.35 : 0.72))
	}

	private var displayedVerse: Int? {
		if let preview = dragPreviewTime, state.prefs.audioLang == .ko {
			return state.koTimings.flatMap { AudioTimings.resolveVerseAtTime($0, seconds: preview) }
		}
		return state.highlightedVerse
	}

	private var scrubberBlock: some View {
		let duration = max(state.audio.duration, 0)
		let displayedTime = dragPreviewTime ?? state.audio.currentTime

		return VStack(spacing: 4) {
			SlimScrubber(
				currentTime: state.audio.currentTime,
				duration: duration,
				trackColor: palette.scrubberTrack,
				fillColor: palette.scrubberFill,
				dragPreviewTime: $dragPreviewTime
			) { target in
				state.audio.seek(to: target)
			}

			HStack {
				Text(formatClock(displayedTime))
					.font(.system(size: 10, weight: .medium).monospacedDigit())
					.foregroundStyle(palette.textMuted)
				Spacer()
				if let activeVerse = displayedVerse {
					Text("\(activeVerse)절")
						.font(.system(size: 9.5, weight: .semibold).monospacedDigit())
						.foregroundStyle(palette.accent)
				}
				Spacer()
				Text(duration > 0 ? formatClock(duration) : "--:--")
					.font(.system(size: 10, weight: .medium).monospacedDigit())
					.foregroundStyle(palette.textMuted)
			}
		}
	}

	private var controlBar: some View {
		ZStack {
			HStack(spacing: 10) {
				Button {
					state.audio.skip(by: -10)
				} label: {
					Image(systemName: "gobackward.10")
						.font(.system(size: 15, weight: .medium))
						.foregroundStyle(palette.textSecondary)
				}
				.buttonStyle(HoverButtonStyle.icon(hoverFill: palette.hoverFill, size: 30, cornerRadius: 15))
				.help("Back 10 seconds")

				Button {
					state.togglePlayPause()
				} label: {
					ZStack {
						Circle()
							.fill(palette.playButtonFill)
							.frame(width: 34, height: 34)
							.shadow(color: .black.opacity(0.16), radius: 5, y: 1.5)
						if state.isLoadingAudioTrack || state.audio.isBuffering {
							ProgressView()
								.controlSize(.small)
								.tint(palette.playButtonForeground)
						} else {
							Image(systemName: state.audio.isPlaying ? "pause.fill" : "play.fill")
								.font(.system(size: 13.5, weight: .semibold))
								.foregroundStyle(palette.playButtonForeground)
								.offset(x: state.audio.isPlaying ? 0 : 1)
						}
					}
				}
				.buttonStyle(.plain)
				.help(state.audio.isPlaying ? "Pause (Space)" : "Play (Space)")

				Button {
					state.audio.skip(by: 10)
				} label: {
					Image(systemName: "goforward.10")
						.font(.system(size: 15, weight: .medium))
						.foregroundStyle(palette.textSecondary)
				}
				.buttonStyle(HoverButtonStyle.icon(hoverFill: palette.hoverFill, size: 30, cornerRadius: 15))
				.help("Forward 10 seconds")
			}

			HStack {
				audioLanguageToggle
				Spacer()
				HStack(spacing: 4) {
					speedMenu
					sleepMenu
				}
			}
		}
		.frame(height: 36)
	}

	private var audioLanguageToggle: some View {
		HStack(spacing: 1) {
			ForEach(TranslationLanguage.allCases) { lang in
				let selected = state.prefs.audioLang == lang
				Button {
					state.selectAudioLanguage(lang)
				} label: {
					Text(lang.shortLabel)
						.font(.system(size: 10.5, weight: selected ? .semibold : .medium))
						.foregroundStyle(selected ? palette.textPrimary : palette.textMuted)
						.padding(.horizontal, 8)
						.padding(.vertical, 4)
						.background(
							selected ? palette.surface : .clear,
							in: RoundedRectangle(cornerRadius: 6, style: .continuous)
						)
						.shadow(color: selected ? .black.opacity(0.08) : .clear, radius: 2, y: 0.5)
				}
				.buttonStyle(.plain)
			}
		}
		.padding(2)
		.background(palette.controlFill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
		.help("Audio narration language")
	}

	private var speedMenu: some View {
		Menu {
			Picker(
				"",
				selection: Binding(
					get: { state.prefs.playbackRate },
					set: { state.setPlaybackRate($0) }
				)
			) {
				ForEach(PlaybackSpeed.presets, id: \.self) { speed in
					Text(PlaybackSpeed.format(speed)).tag(speed)
				}
			}
			.pickerStyle(.inline)
			.labelsHidden()
		} label: {
			Text(PlaybackSpeed.format(state.prefs.playbackRate))
				.font(.system(size: 10.5, weight: .semibold).monospacedDigit())
				.foregroundStyle(palette.textSecondary)
				.padding(.horizontal, 8)
				.padding(.vertical, 5)
				.background(
					speedHovered ? palette.hoverFill : palette.controlFill,
					in: Capsule()
				)
				.contentShape(Capsule())
				.onHover { speedHovered = $0 }
		}
		.menuStyle(.borderlessButton)
		.menuIndicator(.hidden)
		.fixedSize()
		.help("Playback speed")
	}

	private var sleepMenu: some View {
		Menu {
			Picker(
				"",
				selection: Binding(
					get: { state.sleepTimer.preset },
					set: { state.setSleepTimer($0) }
				)
			) {
				ForEach(SleepTimerPreset.allPresets) { preset in
					Text(preset.label).tag(preset)
				}
			}
			.pickerStyle(.inline)
			.labelsHidden()
		} label: {
			HStack(spacing: 3) {
				Image(systemName: state.sleepTimer.isActive ? "moon.fill" : "moon")
					.font(.system(size: 10.5))
				if let badge = state.sleepTimer.formattedBadge {
					Text(badge)
						.font(.system(size: 10, weight: .semibold).monospacedDigit())
				}
			}
			.foregroundStyle(state.sleepTimer.isActive ? palette.accent : palette.textSecondary)
			.padding(.horizontal, state.sleepTimer.isActive ? 8 : 7)
			.padding(.vertical, 5)
			.background(
				state.sleepTimer.isActive
					? palette.accentSoft
					: (sleepHovered ? palette.hoverFill : palette.controlFill),
				in: Capsule()
			)
			.contentShape(Capsule())
			.onHover { sleepHovered = $0 }
		}
		.menuStyle(.borderlessButton)
		.menuIndicator(.hidden)
		.fixedSize()
		.help("Sleep timer")
	}

	private func formatClock(_ seconds: Double) -> String {
		guard seconds.isFinite && seconds >= 0 else { return "0:00" }
		let total = Int(seconds)
		let hours = total / 3600
		let mins = (total % 3600) / 60
		let secs = total % 60
		if hours > 0 {
			return String(format: "%d:%02d:%02d", hours, mins, secs)
		}
		return String(format: "%d:%02d", mins, secs)
	}
}

private struct SlimScrubber: View {
	let currentTime: Double
	let duration: Double
	let trackColor: Color
	let fillColor: Color
	@Binding var dragPreviewTime: Double?
	let onSeek: (Double) -> Void

	@State private var isHovered = false

	private var active: Bool { isHovered || dragPreviewTime != nil }

	private var fraction: Double {
		guard duration > 0 else { return 0 }
		let effectiveTime = dragPreviewTime ?? currentTime
		return min(1, max(0, effectiveTime / duration))
	}

	var body: some View {
		GeometryReader { geo in
			let width = max(geo.size.width, 1)
			let fillWidth = width * fraction
			let trackHeight: CGFloat = active ? 6 : 3.5

			ZStack(alignment: .leading) {
				Capsule()
					.fill(trackColor)
					.frame(height: trackHeight)

				Capsule()
					.fill(fillColor)
					.frame(width: max(0, fillWidth), height: trackHeight)

				if duration > 0 {
					Circle()
						.fill(fillColor)
						.frame(width: active ? 10 : 0, height: active ? 10 : 0)
						.shadow(color: .black.opacity(0.22), radius: 2, y: 0.5)
						.offset(x: min(max(0, fillWidth - 5), max(0, width - 10)))
				}
			}
			.frame(maxHeight: .infinity)
			.contentShape(Rectangle())
			.onHover { isHovered = $0 }
			.gesture(
				DragGesture(minimumDistance: 0)
					.onChanged { value in
						guard duration > 0 else { return }
						dragPreviewTime = min(1, max(0, value.location.x / width)) * duration
					}
					.onEnded { value in
						guard duration > 0 else { return }
						let target = min(1, max(0, value.location.x / width)) * duration
						dragPreviewTime = nil
						onSeek(target)
					}
			)
			.animation(.easeOut(duration: 0.14), value: active)
		}
		.frame(height: 14)
	}
}
