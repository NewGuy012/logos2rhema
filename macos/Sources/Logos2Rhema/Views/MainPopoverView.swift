import AppKit
import Logos2RhemaCore
import SwiftUI

struct MainPopoverView: View {
	@Bindable var state: AppState
	@Environment(\.colorScheme) private var systemScheme

	var body: some View {
		let palette = LogosPalette.resolve(theme: state.prefs.theme, systemScheme: systemScheme)

		let isAttachedMini = !state.isDetached && state.prefs.isMiniPlayer && state.route == .reader
		let minW: CGFloat = isAttachedMini ? 356 : 384
		let minH: CGFloat = (state.prefs.isMiniPlayer && state.route == .reader) ? 140 : 300

		return ZStack {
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

			if !state.isDetached && !(state.prefs.isMiniPlayer && state.route == .reader) {
				PopoverResizeOverlay(state: state, palette: palette)
			}
		}
		.frame(minWidth: minW, minHeight: minH)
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

private struct PopoverResizeOverlay: View {
	let state: AppState
	let palette: LogosPalette

	var body: some View {
		VStack {
			Spacer()
			HStack(spacing: 0) {
				resizeCorner(horizontalSign: -1)
				resizeBottomEdge
				resizeCorner(horizontalSign: 1)
			}
		}
		.ignoresSafeArea()
	}

	private var resizeBottomEdge: some View {
		ResizeDragStrip(
			state: state,
			horizontalSign: 0,
			cursor: .resizeUpDown
		)
		.frame(maxWidth: .infinity)
		.frame(height: 6)
	}

	private func resizeCorner(horizontalSign: CGFloat) -> some View {
		ResizeCornerHandle(
			state: state,
			palette: palette,
			horizontalSign: horizontalSign
		)
	}
}

private struct ResizeCornerHandle: View {
	let state: AppState
	let palette: LogosPalette
	let horizontalSign: CGFloat
	@State private var isHovered = false

	var body: some View {
		ZStack(alignment: horizontalSign < 0 ? .bottomLeading : .bottomTrailing) {
			ResizeDragStrip(
				state: state,
				horizontalSign: horizontalSign,
				cursor: .crosshair
			)
			.frame(width: 14, height: 14)

			// Subtle two-line grip revealed gently on hover.
			Path { path in
				if horizontalSign < 0 {
					path.move(to: CGPoint(x: 3, y: 7))
					path.addLine(to: CGPoint(x: 7, y: 11))
					path.move(to: CGPoint(x: 3, y: 3))
					path.addLine(to: CGPoint(x: 11, y: 11))
				} else {
					path.move(to: CGPoint(x: 11, y: 7))
					path.addLine(to: CGPoint(x: 7, y: 11))
					path.move(to: CGPoint(x: 11, y: 3))
					path.addLine(to: CGPoint(x: 3, y: 11))
				}
			}
			.stroke(palette.textMuted.opacity(isHovered ? 0.85 : 0.28), style: StrokeStyle(lineWidth: 1, lineCap: .round))
			.frame(width: 14, height: 14)
			.allowsHitTesting(false)
		}
		.onHover { isHovered = $0 }
		.help("Drag to resize")
	}
}

private struct ResizeDragStrip: View {
	let state: AppState
	let horizontalSign: CGFloat
	let cursor: NSCursor

	@State private var startMouse: NSPoint?
	@State private var startSize: NSSize?
	@State private var isHovered = false
	@State private var cursorPushed = false

	var body: some View {
		Color.clear
			.contentShape(Rectangle())
			.onHover { hovering in
				isHovered = hovering
				if hovering && !cursorPushed {
					cursor.push()
					cursorPushed = true
				} else if !hovering && cursorPushed && startMouse == nil {
					NSCursor.pop()
					cursorPushed = false
				}
			}
			.onDisappear {
				if cursorPushed {
					NSCursor.pop()
					cursorPushed = false
				}
			}
			.gesture(
				DragGesture(minimumDistance: 0)
					.onChanged { _ in
						let current = NSEvent.mouseLocation
						if startMouse == nil {
							startMouse = current
							startSize = state.expandedSize
						}
						guard let origin = startMouse, let base = startSize else { return }
						let newWidth = base.width + horizontalSign * (current.x - origin.x)
						let newHeight = base.height + (origin.y - current.y)
						state.resizeExpanded(to: NSSize(width: newWidth, height: newHeight), persist: false)
					}
					.onEnded { _ in
						if let origin = startMouse, let base = startSize {
							let current = NSEvent.mouseLocation
							let newWidth = base.width + horizontalSign * (current.x - origin.x)
							let newHeight = base.height + (origin.y - current.y)
							state.resizeExpanded(to: NSSize(width: newWidth, height: newHeight), persist: true)
						}
						startMouse = nil
						startSize = nil
						if !isHovered && cursorPushed {
							NSCursor.pop()
							cursorPushed = false
						}
					}
			)
	}
}
