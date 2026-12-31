import AppKit
import Logos2RhemaCore
import SwiftUI

struct TopHeaderView: View {
	@Bindable var state: AppState
	let palette: LogosPalette
	@State private var moreHovered = false

	var body: some View {
		HStack(spacing: 2) {
			passageNavigator
			Spacer(minLength: 4)
			trailingControls
		}
		.padding(.horizontal, 10)
		.padding(.leading, state.isDetached ? 64 : 0)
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
			.buttonStyle(HoverIconButtonStyle(hoverFill: palette.hoverFill, size: 24))
			.disabled(!state.canGoPreviousChapter)
			.help("Previous chapter")

			Button {
				state.openPassagePicker()
			} label: {
				HStack(spacing: 4) {
					Text(state.compactRefLabel)
						.font(.system(size: 13, weight: .semibold))
						.foregroundStyle(palette.textPrimary)
						.lineLimit(1)
					Image(systemName: "chevron.down")
						.font(.system(size: 8.5, weight: .bold))
						.foregroundStyle(palette.textMuted)
				}
			}
			.buttonStyle(HoverPillButtonStyle(hoverFill: palette.hoverFill, horizontalPadding: 7, verticalPadding: 4.5))
			.help("Jump to passage (⌘K)")

			Button {
				state.stepChapter(1)
			} label: {
				Image(systemName: "chevron.right")
					.font(.system(size: 11, weight: .semibold))
					.foregroundStyle(state.canGoNextChapter ? palette.textSecondary : palette.textMuted.opacity(0.4))
			}
			.buttonStyle(HoverIconButtonStyle(hoverFill: palette.hoverFill, size: 24))
			.disabled(!state.canGoNextChapter)
			.help("Next chapter")
		}
	}

	private var trailingControls: some View {
		HStack(spacing: 2) {
			if state.prefs.isMiniPlayer {
				iconButton(systemName: "arrow.up.left.and.arrow.down.right", help: "Expand verse reader") {
					state.toggleMiniPlayer()
				}
			} else {
				Button {
					state.showDisplayPopover.toggle()
				} label: {
					Text("Aa")
						.font(.system(size: 12.5, weight: .medium, design: .serif))
						.foregroundStyle(state.showDisplayPopover ? palette.accent : palette.textSecondary)
				}
				.buttonStyle(HoverIconButtonStyle(hoverFill: palette.hoverFill, size: 26))
				.help("Display options")
				.popover(isPresented: $state.showDisplayPopover, arrowEdge: .bottom) {
					DisplayPopoverView(state: state, palette: palette)
				}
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

			Menu {
				Button {
					state.toggleMiniPlayer()
				} label: {
					Label(
						state.prefs.isMiniPlayer ? "Expand Verse Reader" : "Mini-Player Mode",
						systemImage: state.prefs.isMiniPlayer ? "rectangle.expand.vertical" : "rectangle.compress.vertical"
					)
				}

				Button {
					state.openInWeb()
				} label: {
					Label("Open in Web", systemImage: "safari")
				}

				Divider()

				Button {
					state.openSettings()
				} label: {
					Label("Settings…", systemImage: "gearshape")
				}
				.keyboardShortcut(",", modifiers: .command)

				Divider()

				Button {
					NSApp.terminate(nil)
				} label: {
					Label("Quit Logos2Rhema", systemImage: "power")
				}
				.keyboardShortcut("q", modifiers: .command)
			} label: {
				Image(systemName: "ellipsis")
					.font(.system(size: 13, weight: .semibold))
					.foregroundStyle(palette.textSecondary)
					.frame(width: 26, height: 26)
					.background(
						RoundedRectangle(cornerRadius: 6, style: .continuous)
							.fill(moreHovered ? palette.hoverFill : .clear)
					)
					.contentShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
					.onHover { moreHovered = $0 }
			}
			.menuStyle(.borderlessButton)
			.menuIndicator(.hidden)
			.fixedSize()
			.help("More actions")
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
		.buttonStyle(HoverIconButtonStyle(hoverFill: palette.hoverFill, size: 26))
		.help(help)
	}
}
