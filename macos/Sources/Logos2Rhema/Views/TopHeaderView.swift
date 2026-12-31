import AppKit
import Logos2RhemaCore
import SwiftUI

struct TopHeaderView: View {
	@Bindable var state: AppState
	let palette: LogosPalette

	var body: some View {
		HStack(spacing: 2) {
			passageNavigator
			Spacer(minLength: 4)
			trailingControls
		}
		.padding(.horizontal, 8)
		.padding(.leading, state.isDetached ? WindowMetrics.detachedToolbarLeading : 0)
		.frame(height: 42)
	}

	private var passageNavigator: some View {
		HStack(spacing: 1) {
			Button {
				state.stepChapter(-1)
			} label: {
				Image(systemName: "chevron.left")
					.font(.system(size: 11, weight: .semibold))
					.foregroundStyle(state.canGoPreviousChapter ? palette.textSecondary : palette.textMuted.opacity(0.4))
			}
			.buttonStyle(HoverButtonStyle.icon(hoverFill: palette.hoverFill, size: 22))
			.disabled(!state.canGoPreviousChapter)
			.help("Previous chapter")

			Button {
				state.openPassagePicker()
			} label: {
				HStack(spacing: 4) {
					Text(state.compactRefLabel)
						.font(.system(size: 13, weight: .semibold))
						.foregroundStyle(palette.accent)
						.lineLimit(1)
					Image(systemName: "chevron.down")
						.font(.system(size: 8.5, weight: .bold))
						.foregroundStyle(palette.accent.opacity(0.8))
				}
			}
			.buttonStyle(HoverButtonStyle.pill(hoverFill: palette.hoverFill, horizontal: 6, vertical: 4))
			.help("Jump to passage (⌘K)")

			Button {
				state.stepChapter(1)
			} label: {
				Image(systemName: "chevron.right")
					.font(.system(size: 11, weight: .semibold))
					.foregroundStyle(state.canGoNextChapter ? palette.textSecondary : palette.textMuted.opacity(0.4))
			}
			.buttonStyle(HoverButtonStyle.icon(hoverFill: palette.hoverFill, size: 22))
			.disabled(!state.canGoNextChapter)
			.help("Next chapter")
		}
	}

	private var trailingControls: some View {
		HStack(spacing: 1) {
			if !state.prefs.isMiniPlayer {
				Button {
					state.showDisplayPopover.toggle()
				} label: {
					Text("Aa")
						.font(.system(size: 12.5, weight: .medium, design: .serif))
						.foregroundStyle(state.showDisplayPopover ? palette.accent : palette.textSecondary)
				}
				.buttonStyle(HoverButtonStyle.icon(hoverFill: palette.hoverFill, size: 24))
				.help("Display options")
				.popover(isPresented: $state.showDisplayPopover, arrowEdge: .bottom) {
					DisplayPopoverView(state: state, palette: palette)
				}
			}

			iconButton(
				systemName: state.prefs.isMiniPlayer ? "rectangle.expand.vertical" : "rectangle.compress.vertical",
				help: state.prefs.isMiniPlayer ? "Expand verse reader" : "Mini-player mode"
			) {
				state.toggleMiniPlayer()
			}

			iconButton(systemName: "safari", help: "Open in browser") {
				state.openInWeb()
			}

			if state.isDetached {
				iconButton(
					systemName: state.prefs.isPinnedOnTop ? "pin.fill" : "pin",
					help: state.prefs.isPinnedOnTop ? "Unpin window" : "Pin window on top",
					tint: state.prefs.isPinnedOnTop ? palette.accent : palette.textSecondary
				) {
					state.togglePinnedOnTop()
				}
			}

			iconButton(
				systemName: state.isDetached ? "menubar.dock.rectangle" : "macwindow.on.rectangle",
				help: state.isDetached ? "Dock to menu bar" : "Pop out floating window"
			) {
				state.toggleDetached()
			}

			iconButton(
				systemName: "gearshape",
				help: "Settings (⌘,)"
			) {
				state.openSettings()
			}

			Rectangle()
				.fill(palette.border)
				.frame(width: 0.5, height: 14)
				.padding(.horizontal, 2)

			QuitToolbarButton(palette: palette)
		}
	}

	private func iconButton(
		systemName: String,
		help: String,
		tint: Color? = nil,
		action: @escaping () -> Void
	) -> some View {
		Button(action: action) {
			Image(systemName: systemName)
				.font(.system(size: 12, weight: .medium))
				.foregroundStyle(tint ?? palette.textSecondary)
		}
		.buttonStyle(HoverButtonStyle.icon(hoverFill: palette.hoverFill, size: 24))
		.help(help)
	}
}

private struct QuitToolbarButton: View {
	let palette: LogosPalette
	@State private var isHovered = false

	var body: some View {
		Button {
			NSApp.terminate(nil)
		} label: {
			HStack(spacing: 3.5) {
				Image(systemName: "power")
					.font(.system(size: 10.5, weight: .semibold))
				Text("Quit")
					.font(.system(size: 11, weight: .medium))
					.lineLimit(1)
			}
			.foregroundStyle(isHovered ? palette.danger : palette.danger.opacity(0.9))
			.padding(.horizontal, 6)
			.padding(.vertical, 4)
			.fixedSize(horizontal: true, vertical: true)
			.background(
				RoundedRectangle(cornerRadius: 6, style: .continuous)
					.fill(palette.danger.opacity(isHovered ? 0.22 : 0.12))
			)
			.contentShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
		}
		.buttonStyle(.plain)
		.fixedSize()
		.layoutPriority(2)
		.onHover { isHovered = $0 }
		.animation(.easeOut(duration: 0.12), value: isHovered)
		.help("Quit Logos2Rhema (⌘Q)")
	}
}
