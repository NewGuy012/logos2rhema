import Logos2RhemaCore
import SwiftUI

struct TopHeaderView: View {
	@Bindable var state: AppState
	let palette: LogosPalette

	var body: some View {
		HStack(spacing: 6) {
			Button {
				state.showSettings = false
				state.showPassagePicker.toggle()
			} label: {
				HStack(spacing: 4) {
					Text(state.currentRefLabel)
						.font(.system(size: 12.5, weight: .semibold))
						.foregroundStyle(palette.textPrimary)
						.lineLimit(1)
					Image(systemName: "chevron.down")
						.font(.system(size: 9, weight: .semibold))
						.foregroundStyle(palette.textMuted)
				}
				.padding(.horizontal, 8)
				.padding(.vertical, 5)
				.background(palette.subtle, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
				.overlay(
					RoundedRectangle(cornerRadius: 7, style: .continuous)
						.stroke(palette.border, lineWidth: 1)
				)
			}
			.buttonStyle(.plain)
			.help("Jump to passage (⌘K)")

			Spacer(minLength: 4)

			if !state.prefs.isMiniPlayer {
				readingModeToggle
			}

			headerIconButton(
				systemName: state.prefs.isMiniPlayer ? "chevron.down.square" : "rectangle.bottomhalf.inset.filled",
				help: state.prefs.isMiniPlayer ? "Expand verse reader" : "Mini-player mode"
			) {
				state.toggleMiniPlayer()
			}

			if state.isDetached {
				headerIconButton(
					systemName: state.prefs.isPinnedOnTop ? "pin.fill" : "pin",
					help: state.prefs.isPinnedOnTop ? "Unpin window" : "Pin window on top",
					tint: state.prefs.isPinnedOnTop ? palette.accent : palette.textSecondary
				) {
					state.togglePinnedOnTop()
				}
			}

			headerIconButton(
				systemName: state.isDetached ? "menubar.dock.rectangle" : "macwindow.on.rectangle",
				help: state.isDetached ? "Dock to menu bar" : "Pop out floating window"
			) {
				state.toggleDetached()
			}

			headerIconButton(systemName: "arrow.up.right.square", help: "Open in Logos2Rhema Web") {
				state.openInWeb()
			}

			headerIconButton(
				systemName: "gearshape",
				help: "Settings",
				tint: state.showSettings ? palette.accent : palette.textSecondary
			) {
				state.showPassagePicker = false
				state.showSettings.toggle()
			}
		}
		.padding(.horizontal, 10)
		.padding(.vertical, 8)
		.padding(.leading, state.isDetached ? 58 : 0)
	}

	private var readingModeToggle: some View {
		HStack(spacing: 1) {
			ForEach(ReadingMode.allCases) { mode in
				let isSelected = state.prefs.readingMode == mode
				Button {
					state.setReadingMode(mode)
				} label: {
					Text(mode.label)
						.font(.system(size: 10.5, weight: isSelected ? .semibold : .medium))
						.foregroundStyle(isSelected ? palette.textPrimary : palette.textMuted)
						.padding(.horizontal, 6)
						.padding(.vertical, 3.5)
						.background(
							isSelected ? palette.surface : Color.clear,
							in: RoundedRectangle(cornerRadius: 5, style: .continuous)
						)
				}
				.buttonStyle(.plain)
			}
		}
		.padding(2)
		.background(palette.subtle, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
		.overlay(
			RoundedRectangle(cornerRadius: 7, style: .continuous)
				.stroke(palette.border, lineWidth: 1)
		)
	}

	private func headerIconButton(
		systemName: String,
		help: String,
		tint: Color? = nil,
		action: @escaping () -> Void
	) -> some View {
		Button(action: action) {
			Image(systemName: systemName)
				.font(.system(size: 12, weight: .medium))
				.foregroundStyle(tint ?? palette.textSecondary)
				.frame(width: 24, height: 24)
				.contentShape(Rectangle())
		}
		.buttonStyle(.plain)
		.help(help)
	}
}
