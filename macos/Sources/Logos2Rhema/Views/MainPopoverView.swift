import Logos2RhemaCore
import SwiftUI

struct MainPopoverView: View {
	@Bindable var state: AppState
	@Environment(\.colorScheme) private var systemScheme

	var body: some View {
		let palette = LogosPalette.resolve(theme: state.prefs.theme, systemScheme: systemScheme)

		ZStack {
			backgroundLayer(palette: palette)

			VStack(spacing: 0) {
				TopHeaderView(state: state, palette: palette)

				Rectangle()
					.fill(palette.border)
					.frame(height: 1)

				if !state.prefs.isMiniPlayer {
					ReaderScrollView(state: state, palette: palette)
						.frame(maxWidth: .infinity, maxHeight: .infinity)

					Rectangle()
						.fill(palette.border)
						.frame(height: 1)
				}

				AudioPlayerBar(state: state, palette: palette)
			}

			if state.showPassagePicker {
				overlayScrim {
					state.showPassagePicker = false
				}
				PassagePickerView(state: state, palette: palette)
					.transition(.opacity.combined(with: .scale(scale: 0.98)))
			} else if state.showSettings {
				overlayScrim {
					state.showSettings = false
				}
				SettingsView(state: state, palette: palette)
					.transition(.opacity.combined(with: .scale(scale: 0.98)))
			}
		}
		.frame(minWidth: 340, minHeight: state.prefs.isMiniPlayer ? 168 : 340)
		.preferredColorScheme(palette.preferredColorScheme)
		.animation(.easeInOut(duration: 0.16), value: state.showPassagePicker)
		.animation(.easeInOut(duration: 0.16), value: state.showSettings)
		.animation(.easeInOut(duration: 0.18), value: state.prefs.isMiniPlayer)
		.background(shortcutButtons)
		.onAppear {
			state.bootstrapIfNeeded()
		}
	}

	@ViewBuilder
	private func backgroundLayer(palette: LogosPalette) -> some View {
		if palette.usesSystemMaterial {
			Rectangle()
				.fill(.ultraThinMaterial)
				.ignoresSafeArea()
		} else {
			palette.background
				.ignoresSafeArea()
		}
	}

	private func overlayScrim(onTap: @escaping () -> Void) -> some View {
		Color.black.opacity(0.22)
			.ignoresSafeArea()
			.onTapGesture(perform: onTap)
	}

	// Hidden buttons supply native macOS shortcuts inside both NSPopover and NSPanel.
	private var shortcutButtons: some View {
		Group {
			Button("") {
				state.showSettings = false
				state.showPassagePicker.toggle()
			}
			.keyboardShortcut("k", modifiers: .command)
			.opacity(0)
			.frame(width: 0, height: 0)

			Button("") {
				if state.showPassagePicker || state.showSettings {
					state.showPassagePicker = false
					state.showSettings = false
				}
			}
			.keyboardShortcut(.escape, modifiers: [])
			.opacity(0)
			.frame(width: 0, height: 0)

			if !state.showPassagePicker && !state.showSettings {
				Button("") {
					state.togglePlayPause()
				}
				.keyboardShortcut(.space, modifiers: [])
				.opacity(0)
				.frame(width: 0, height: 0)

				Button("") {
					if state.audio.isPlaying {
						state.audio.skip(by: -10)
					} else {
						state.stepChapter(-1)
					}
				}
				.keyboardShortcut(.leftArrow, modifiers: [])
				.opacity(0)
				.frame(width: 0, height: 0)

				Button("") {
					if state.audio.isPlaying {
						state.audio.skip(by: 10)
					} else {
						state.stepChapter(1)
					}
				}
				.keyboardShortcut(.rightArrow, modifiers: [])
				.opacity(0)
				.frame(width: 0, height: 0)
			}
		}
	}
}
