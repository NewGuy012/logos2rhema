import AppKit
import Logos2RhemaCore
import SwiftUI

struct MainPopoverView: View {
	@Bindable var state: AppState
	@Environment(\.colorScheme) private var systemScheme

	var body: some View {
		let palette = LogosPalette.resolve(theme: state.prefs.theme, systemScheme: systemScheme)

		ZStack {
			backgroundLayer(palette: palette)

			Group {
				switch state.route {
				case .reader:
					readerScreen(palette: palette)
						.transition(.opacity.combined(with: .move(edge: .leading)))
				case .passagePicker:
					PassagePickerView(state: state, palette: palette)
						.transition(.opacity.combined(with: .move(edge: .trailing)))
				case .settings:
					SettingsView(state: state, palette: palette)
						.transition(.opacity.combined(with: .move(edge: .trailing)))
				}
			}
			.clipped()
		}
		.frame(minWidth: 360, minHeight: state.prefs.isMiniPlayer ? 152 : 360)
		.preferredColorScheme(palette.preferredColorScheme)
		.animation(.spring(response: 0.26, dampingFraction: 0.92), value: state.route)
		.animation(.easeInOut(duration: 0.18), value: state.prefs.isMiniPlayer)
		.background(shortcutButtons)
		.onAppear {
			state.bootstrapIfNeeded()
		}
	}

	private func readerScreen(palette: LogosPalette) -> some View {
		VStack(spacing: 0) {
			TopHeaderView(state: state, palette: palette)
			HairlineDivider(color: palette.border)

			if !state.prefs.isMiniPlayer {
				ReaderScrollView(state: state, palette: palette)
					.frame(maxWidth: .infinity, maxHeight: .infinity)
				HairlineDivider(color: palette.border)
			}

			AudioPlayerBar(state: state, palette: palette)
		}
	}

	@ViewBuilder
	private func backgroundLayer(palette: LogosPalette) -> some View {
		if palette.usesSystemMaterial {
			Rectangle()
				.fill(.regularMaterial)
				.ignoresSafeArea()
		} else {
			palette.background
				.ignoresSafeArea()
		}
	}

	// Hidden buttons supply native macOS shortcuts inside both NSPopover and NSPanel.
	private var shortcutButtons: some View {
		Group {
			Button("") { state.openPassagePicker() }
				.keyboardShortcut("k", modifiers: .command)
				.opacity(0)
				.frame(width: 0, height: 0)

			Button("") { state.openSettings() }
				.keyboardShortcut(",", modifiers: .command)
				.opacity(0)
				.frame(width: 0, height: 0)

			Button("") { NSApp.terminate(nil) }
				.keyboardShortcut("q", modifiers: .command)
				.opacity(0)
				.frame(width: 0, height: 0)

			Button("") {
				if state.showDisplayPopover {
					state.showDisplayPopover = false
				} else if state.route != .reader {
					state.returnToReader()
				}
			}
			.keyboardShortcut(.escape, modifiers: [])
			.opacity(0)
			.frame(width: 0, height: 0)

			if state.route == .reader && !state.showDisplayPopover {
				Button("") { state.togglePlayPause() }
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
