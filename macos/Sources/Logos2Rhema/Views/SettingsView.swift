import Logos2RhemaCore
import SwiftUI

struct SettingsView: View {
	@Bindable var state: AppState
	let palette: LogosPalette

	@State private var serverInput = ""
	@State private var serverFeedback: String?

	var body: some View {
		@Bindable var prefs = state.prefs
		VStack(spacing: 0) {
			HStack {
				Text("Settings")
					.font(.system(size: 13, weight: .semibold))
					.foregroundStyle(palette.textPrimary)
				Spacer()
				Button {
					state.showSettings = false
				} label: {
					Image(systemName: "xmark.circle.fill")
						.font(.system(size: 13))
						.foregroundStyle(palette.textMuted)
				}
				.buttonStyle(.plain)
			}
			.padding(.horizontal, 14)
			.padding(.vertical, 10)

			Rectangle().fill(palette.border).frame(height: 1)

			ScrollView {
				VStack(alignment: .leading, spacing: 14) {
					section("Appearance") {
						labeledRow("Theme") {
							Picker("Theme", selection: $prefs.theme) {
								ForEach(ReaderTheme.allCases) { theme in
									Text(theme.label).tag(theme)
								}
							}
							.pickerStyle(.segmented)
							.labelsHidden()
						}

						labeledRow("Font Size") {
							Picker("Font Size", selection: $prefs.fontScale) {
								ForEach(FontScale.allCases) { size in
									Text(size.label).tag(size)
								}
							}
							.pickerStyle(.segmented)
							.labelsHidden()
						}

						labeledRow("Bilingual Order") {
							Picker("Order", selection: $prefs.stackOrder) {
								ForEach(StackOrder.allCases) { order in
									Text(order.label).tag(order)
								}
							}
							.pickerStyle(.segmented)
							.labelsHidden()
						}
					}

					section("Playback & System") {
						Toggle("Auto-advance to next chapter", isOn: $prefs.autoAdvance)
							.font(.system(size: 12))
							.tint(palette.accent)

						Toggle(
							"Global shortcut (⌥⌘B)",
							isOn: Binding(
								get: { state.prefs.globalHotKeyEnabled },
								set: { state.setGlobalHotKeyEnabled($0) }
							)
						)
						.font(.system(size: 12))
						.tint(palette.accent)

						Toggle(
							"Launch at Login",
							isOn: Binding(
								get: { state.launchAtLogin.isEnabled },
								set: { state.launchAtLogin.setEnabled($0) }
							)
						)
						.font(.system(size: 12))
						.tint(palette.accent)

						if let msg = state.launchAtLogin.statusMessage {
							Text(msg)
								.font(.system(size: 10.5))
								.foregroundStyle(palette.textMuted)
						}
					}

					section("Server URL (Advanced)") {
						TextField("https://logos2rhema.juyoung-m-yoo.workers.dev", text: $serverInput)
							.textFieldStyle(.roundedBorder)
							.font(.system(size: 11))

						HStack(spacing: 8) {
							Button("Apply") {
								if state.updateServerBaseURL(serverInput) {
									serverFeedback = "Server updated."
								} else {
									serverFeedback = "Enter a valid HTTPS URL (or http://127.0.0.1[:port])."
								}
							}
							.controlSize(.small)

							Button("Reset Default") {
								state.resetServerBaseURL()
								serverInput = state.prefs.serverBaseURLString
								serverFeedback = "Reset to production Worker."
							}
							.controlSize(.small)

							if let serverFeedback {
								Text(serverFeedback)
									.font(.system(size: 10))
									.foregroundStyle(palette.textMuted)
									.lineLimit(1)
							}
						}
					}

					section("Attribution & Licensing") {
						VStack(alignment: .leading, spacing: 5) {
							Text(AudioTimings.krvAttribution)
							HStack(spacing: 4) {
								Text("\(AudioTimings.supertonicTrackLabel) ·")
								Link(AudioTimings.supertonicLicenseName, destination: AudioTimings.supertonicLicenseURL)
									.foregroundStyle(palette.accent)
							}
							Text(AudioTimings.esvAttribution)
						}
						.font(.system(size: 10))
						.foregroundStyle(palette.textMuted)
						.fixedSize(horizontal: false, vertical: true)
					}
				}
				.padding(14)
			}
		}
		.frame(maxWidth: 372, maxHeight: state.prefs.isMiniPlayer ? 220 : 470)
		.background(
			RoundedRectangle(cornerRadius: 12, style: .continuous)
				.fill(palette.usesSystemMaterial ? AnyShapeStyle(.regularMaterial) : AnyShapeStyle(palette.surface))
		)
		.overlay(
			RoundedRectangle(cornerRadius: 12, style: .continuous)
				.stroke(palette.border, lineWidth: 1)
		)
		.shadow(color: .black.opacity(0.22), radius: 18, y: 8)
		.padding(14)
		.onAppear {
			serverInput = state.prefs.serverBaseURLString
			state.launchAtLogin.refresh()
		}
	}

	private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
		VStack(alignment: .leading, spacing: 7) {
			Text(title.uppercased())
				.font(.system(size: 10, weight: .semibold))
				.foregroundStyle(palette.textMuted)
			content()
		}
	}

	private func labeledRow<Control: View>(_ label: String, @ViewBuilder control: () -> Control) -> some View {
		VStack(alignment: .leading, spacing: 4) {
			Text(label)
				.font(.system(size: 11.5))
				.foregroundStyle(palette.textSecondary)
			control()
		}
	}
}
