import AppKit
import Logos2RhemaCore
import SwiftUI

struct MainPopoverView: View {
	@Bindable var state: AppState
	@Environment(\.colorScheme) private var systemScheme

	var body: some View {
		let palette = LogosPalette.resolve(theme: state.prefs.theme, systemScheme: systemScheme)
		let isCompact = state.isCompactPresentation
		let minW: CGFloat = (!state.isDetached && isCompact)
			? WindowMetrics.attachedMiniMinWidth
			: WindowMetrics.minExpanded.width
		let minH: CGFloat = isCompact ? WindowMetrics.miniMinHeight : WindowMetrics.minExpanded.height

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

			if !state.isDetached && !isCompact {
				PopoverResizeOverlay(state: state, palette: palette)
			}
		}
		.frame(minWidth: minW, minHeight: minH)
		.preferredColorScheme(palette.preferredColorScheme)
		.animation(.spring(response: 0.26, dampingFraction: 0.92), value: state.route)
		.animation(.easeInOut(duration: 0.18), value: state.prefs.isMiniPlayer)
		.background(shortcutButtons)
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
			shortcut("k", modifiers: .command) { state.openPassagePicker() }
			shortcut(",", modifiers: .command) { state.openSettings() }
			shortcut("q", modifiers: .command) { NSApp.terminate(nil) }
			shortcut(.escape) {
				if state.showDisplayPopover {
					state.showDisplayPopover = false
				} else if state.route != .reader {
					state.returnToReader()
				}
			}

			if state.route == .reader && !state.showDisplayPopover {
				shortcut(.space) { state.togglePlayPause() }
				shortcut(.leftArrow) {
					state.audio.isPlaying ? state.audio.skip(by: -10) : state.stepChapter(-1)
				}
				shortcut(.rightArrow) {
					state.audio.isPlaying ? state.audio.skip(by: 10) : state.stepChapter(1)
				}
			}
		}
	}

	private func shortcut(
		_ key: KeyEquivalent,
		modifiers: EventModifiers = [],
		action: @escaping () -> Void
	) -> some View {
		Button("", action: action)
			.keyboardShortcut(key, modifiers: modifiers)
			.opacity(0)
			.frame(width: 0, height: 0)
	}
}

private struct PopoverResizeOverlay: View {
	let state: AppState
	let palette: LogosPalette

	var body: some View {
		VStack {
			Spacer()
			HStack(spacing: 0) {
				ResizeCornerHandle(state: state, palette: palette, horizontalSign: -1)
				ResizeDragStrip(state: state, horizontalSign: 0, cursor: .resizeUpDown)
					.frame(maxWidth: .infinity)
					.frame(height: 6)
				ResizeCornerHandle(state: state, palette: palette, horizontalSign: 1)
			}
		}
		.ignoresSafeArea()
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
				cursor: .crosshair,
				onHoverChanged: { isHovered = $0 }
			)
			.frame(width: 14, height: 14)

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
		.help("Drag to resize")
	}
}

private struct ResizeDragStrip: View {
	let state: AppState
	let horizontalSign: CGFloat
	let cursor: NSCursor
	var onHoverChanged: ((Bool) -> Void)?

	@State private var startMouse: NSPoint?
	@State private var startSize: NSSize?
	@State private var isHovered = false
	@State private var cursorPushed = false

	var body: some View {
		Color.clear
			.contentShape(Rectangle())
			.onHover { hovering in
				isHovered = hovering
				onHoverChanged?(hovering)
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
						if startMouse == nil {
							startMouse = NSEvent.mouseLocation
							startSize = state.expandedSize
						}
						guard let origin = startMouse, let base = startSize else { return }
						state.resizeExpanded(to: resizedSize(from: origin, base: base), persist: false)
					}
					.onEnded { _ in
						if let origin = startMouse, let base = startSize {
							state.resizeExpanded(to: resizedSize(from: origin, base: base), persist: true)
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

	private func resizedSize(from origin: NSPoint, base: NSSize) -> NSSize {
		let current = NSEvent.mouseLocation
		return NSSize(
			width: base.width + horizontalSign * (current.x - origin.x),
			height: base.height + (origin.y - current.y)
		)
	}
}
