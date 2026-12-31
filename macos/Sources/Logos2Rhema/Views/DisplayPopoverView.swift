import Logos2RhemaCore
import SwiftUI

struct DisplayPopoverView: View {
	@Bindable var state: AppState
	let palette: LogosPalette

	var body: some View {
		@Bindable var prefs = state.prefs

		VStack(alignment: .leading, spacing: 12) {
			labeledControl("Text") {
				segmentedPicker(
					options: ReadingMode.allCases,
					selection: Binding(
						get: { state.prefs.readingMode },
						set: { state.setReadingMode($0) }
					),
					label: \.label
				)
			}

			if state.prefs.readingMode == .bilingual {
				labeledControl("Order") {
					segmentedPicker(
						options: StackOrder.allCases,
						selection: $prefs.stackOrder,
						label: \.label
					)
				}
			}

			HairlineDivider(color: palette.border)

			labeledControl("Typeface") {
				segmentedPicker(
					options: FontStyle.allCases,
					selection: $prefs.fontStyle,
					label: \.label
				)
			}

			labeledControl("Size") {
				segmentedPicker(
					options: FontScale.allCases,
					selection: $prefs.fontScale,
					label: \.label
				)
			}

			HairlineDivider(color: palette.border)

			VStack(alignment: .leading, spacing: 7) {
				Text("Theme")
					.font(.system(size: 11, weight: .medium))
					.foregroundStyle(palette.textSecondary)

				HStack(spacing: 8) {
					ForEach(ReaderTheme.allCases) { theme in
						themeSwatch(theme, selected: state.prefs.theme == theme)
					}
				}
			}
		}
		.padding(14)
		.frame(width: 256)
		.preferredColorScheme(palette.preferredColorScheme)
	}

	private func labeledControl<Control: View>(_ title: String, @ViewBuilder control: () -> Control) -> some View {
		VStack(alignment: .leading, spacing: 5) {
			Text(title)
				.font(.system(size: 11, weight: .medium))
				.foregroundStyle(palette.textSecondary)
			control()
		}
	}

	private func segmentedPicker<Option: Identifiable & Hashable>(
		options: [Option],
		selection: Binding<Option>,
		label: KeyPath<Option, String>
	) -> some View {
		Picker("", selection: selection) {
			ForEach(options) { option in
				Text(option[keyPath: label]).tag(option)
			}
		}
		.pickerStyle(.segmented)
		.labelsHidden()
	}

	private func themeSwatch(_ theme: ReaderTheme, selected: Bool) -> some View {
		Button {
			state.prefs.theme = theme
		} label: {
			VStack(spacing: 4) {
				swatchSample(theme)
					.frame(maxWidth: .infinity)
					.frame(height: 36)
					.clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
					.overlay(
						RoundedRectangle(cornerRadius: 7, style: .continuous)
							.stroke(selected ? palette.accent : palette.border, lineWidth: selected ? 2 : 0.75)
					)
				Text(theme.label)
					.font(.system(size: 10, weight: selected ? .semibold : .regular))
					.foregroundStyle(selected ? palette.textPrimary : palette.textMuted)
			}
		}
		.buttonStyle(.plain)
	}

	@ViewBuilder
	private func swatchSample(_ theme: ReaderTheme) -> some View {
		if theme == .system {
			let lightBg = LogosPalette.resolve(theme: .paper, systemScheme: .light).background
			let darkBg = LogosPalette.resolve(theme: .dark, systemScheme: .dark).background
			ZStack {
				LinearGradient(
					colors: [lightBg, darkBg],
					startPoint: .topLeading,
					endPoint: .bottomTrailing
				)
				Text("Aa")
					.font(.system(size: 12.5, weight: .semibold))
					.foregroundStyle(.white)
					.shadow(color: .black.opacity(0.35), radius: 2, y: 1)
			}
		} else {
			let sample = LogosPalette.resolve(theme: theme, systemScheme: .light)
			ZStack {
				sample.background
				Text("Aa")
					.font(.system(size: 12.5, weight: .semibold))
					.foregroundStyle(sample.textPrimary)
			}
		}
	}
}
