import Logos2RhemaCore
import SwiftUI

struct AudioPlayerBar: View {
	@Bindable var state: AppState
	let palette: LogosPalette
	@State private var isScrubbing = false
	@State private var scrubValue: Double = 0

	var body: some View {
		VStack(spacing: 7) {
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
			}

			scrubberRow
			transportRow
			utilityRow
		}
		.padding(.horizontal, 12)
		.padding(.vertical, 10)
		.background(palette.surface.opacity(palette.usesSystemMaterial ? 0.55 : 0.7))
	}

	private var scrubberRow: some View {
		let duration = max(state.audio.duration, 0)
		let current = isScrubbing ? scrubValue : state.audio.currentTime

		return VStack(spacing: 2) {
			Slider(
				value: Binding(
					get: { min(current, max(duration, 1)) },
					set: { newValue in
						isScrubbing = true
						scrubValue = newValue
					}
				),
				in: 0...max(duration, 1),
				onEditingChanged: { editing in
					if !editing && isScrubbing {
						isScrubbing = false
						state.audio.seek(to: scrubValue)
					}
				}
			)
			.tint(palette.accent)
			.controlSize(.small)
			.disabled(duration <= 0)

			HStack {
				Text(formatClock(current))
					.font(.system(size: 10).monospacedDigit())
					.foregroundStyle(palette.textMuted)
				Spacer()
				if let activeVerse = state.highlightedVerse {
					Text("\(activeVerse)절")
						.font(.system(size: 10, weight: .semibold).monospacedDigit())
						.foregroundStyle(palette.accent)
						.padding(.horizontal, 6)
						.padding(.vertical, 1)
						.background(palette.accentSoft, in: Capsule())
				} else if state.prefs.audioLang == .ko {
					Text(AudioTimings.supertonicAttribution)
						.font(.system(size: 9.5))
						.foregroundStyle(palette.textMuted)
				} else {
					Text("ESV® Audio")
						.font(.system(size: 9.5))
						.foregroundStyle(palette.textMuted)
				}
				Spacer()
				Text(duration > 0 ? formatClock(duration) : "--:--")
					.font(.system(size: 10).monospacedDigit())
					.foregroundStyle(palette.textMuted)
			}
		}
	}

	private var transportRow: some View {
		HStack(spacing: 14) {
			transportButton(
				systemName: "backward.end.fill",
				size: 13,
				enabled: state.canGoPreviousChapter,
				help: "Previous chapter"
			) {
				state.stepChapter(-1)
			}

			transportButton(systemName: "gobackward.10", size: 15, enabled: true, help: "Back 10 seconds") {
				state.audio.skip(by: -10)
			}

			Button {
				state.togglePlayPause()
			} label: {
				ZStack {
					Circle()
						.fill(palette.accent)
						.frame(width: 36, height: 36)
					if state.isLoadingAudioTrack || state.audio.isBuffering {
						ProgressView()
							.controlSize(.small)
							.tint(.white)
					} else {
						Image(systemName: state.audio.isPlaying ? "pause.fill" : "play.fill")
							.font(.system(size: 14, weight: .semibold))
							.foregroundStyle(.white)
							.offset(x: state.audio.isPlaying ? 0 : 1)
					}
				}
			}
			.buttonStyle(.plain)
			.help(state.audio.isPlaying ? "Pause (Space)" : "Play (Space)")

			transportButton(systemName: "goforward.10", size: 15, enabled: true, help: "Forward 10 seconds") {
				state.audio.skip(by: 10)
			}

			transportButton(
				systemName: "forward.end.fill",
				size: 13,
				enabled: state.canGoNextChapter,
				help: "Next chapter"
			) {
				state.stepChapter(1)
			}
		}
	}

	private var utilityRow: some View {
		HStack(spacing: 8) {
			HStack(spacing: 1) {
				ForEach(TranslationLanguage.allCases) { lang in
					let selected = state.prefs.audioLang == lang
					Button {
						state.selectAudioLanguage(lang)
					} label: {
						Text(lang.shortLabel)
							.font(.system(size: 10.5, weight: selected ? .semibold : .medium))
							.foregroundStyle(selected ? palette.accent : palette.textMuted)
							.padding(.horizontal, 7)
							.padding(.vertical, 3)
							.background(
								selected ? palette.accentSoft : Color.clear,
								in: RoundedRectangle(cornerRadius: 5, style: .continuous)
							)
					}
					.buttonStyle(.plain)
				}
			}
			.padding(2)
			.background(palette.subtle, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
			.help("Audio narration language")

			Spacer()

			Menu {
				ForEach(PlaybackSpeed.presets, id: \.self) { speed in
					Button {
						state.setPlaybackRate(speed)
					} label: {
						if abs(state.prefs.playbackRate - speed) < 0.001 {
							Label(PlaybackSpeed.format(speed), systemImage: "checkmark")
						} else {
							Text(PlaybackSpeed.format(speed))
						}
					}
				}
			} label: {
				Text(PlaybackSpeed.format(state.prefs.playbackRate))
					.font(.system(size: 10.5, weight: .semibold).monospacedDigit())
					.foregroundStyle(palette.textSecondary)
					.padding(.horizontal, 7)
					.padding(.vertical, 3.5)
					.background(palette.subtle, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
			}
			.menuStyle(.borderlessButton)
			.fixedSize()
			.help("Playback speed")

			Menu {
				ForEach(SleepTimerPreset.allPresets) { preset in
					Button {
						state.setSleepTimer(preset)
					} label: {
						if state.sleepTimer.preset == preset {
							Label(preset.label, systemImage: "checkmark")
						} else {
							Text(preset.label)
						}
					}
				}
			} label: {
				HStack(spacing: 3) {
					Image(systemName: state.sleepTimer.isActive ? "moon.fill" : "moon")
						.font(.system(size: 10))
					if let badge = state.sleepTimer.formattedBadge {
						Text(badge)
							.font(.system(size: 10, weight: .semibold).monospacedDigit())
					}
				}
				.foregroundStyle(state.sleepTimer.isActive ? palette.accent : palette.textSecondary)
				.padding(.horizontal, 7)
				.padding(.vertical, 3.5)
				.background(
					state.sleepTimer.isActive ? palette.accentSoft : palette.subtle,
					in: RoundedRectangle(cornerRadius: 6, style: .continuous)
				)
			}
			.menuStyle(.borderlessButton)
			.fixedSize()
			.help("Sleep timer")
		}
	}

	private func transportButton(
		systemName: String,
		size: CGFloat,
		enabled: Bool,
		help: String,
		action: @escaping () -> Void
	) -> some View {
		Button(action: action) {
			Image(systemName: systemName)
				.font(.system(size: size, weight: .medium))
				.foregroundStyle(enabled ? palette.textPrimary : palette.textMuted.opacity(0.45))
				.frame(width: 28, height: 28)
				.contentShape(Rectangle())
		}
		.buttonStyle(.plain)
		.disabled(!enabled)
		.help(help)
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
