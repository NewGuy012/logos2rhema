import Logos2RhemaCore
import SwiftUI

struct SettingsView: View {
	@Bindable var state: AppState
	let palette: LogosPalette

	@State private var serverInput = ""
	@State private var serverFeedback: String?
	@State private var serverIsError = false

	private var appVersion: String {
		Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
	}

	var body: some View {
		@Bindable var prefs = state.prefs

		VStack(spacing: 0) {
			navigationHeader
			HairlineDivider(color: palette.border)

			ScrollView {
				VStack(alignment: .leading, spacing: 16) {
					settingsGroup("Playback") {
						toggleRow("Auto-advance to next chapter", isOn: $prefs.autoAdvance)
					}

					settingsGroup("System") {
						toggleRow(
							"Global shortcut (⌥⌘B)",
							isOn: Binding(
								get: { state.prefs.globalHotKeyEnabled },
								set: { state.setGlobalHotKeyEnabled($0) }
							)
						)
						HairlineDivider(color: palette.border)
						VStack(alignment: .leading, spacing: 4) {
							toggleRow(
								"Launch at Login",
								isOn: Binding(
									get: { state.launchAtLogin.isEnabled },
									set: { state.launchAtLogin.setEnabled($0) }
								)
							)
							if let msg = state.launchAtLogin.statusMessage {
								Text(msg)
									.font(.system(size: 10.5))
									.foregroundStyle(palette.textMuted)
							}
						}
					}

					settingsGroup("Server (Advanced)") {
						VStack(alignment: .leading, spacing: 8) {
							TextField("https://logos2rhema.juyoung-m-yoo.workers.dev", text: $serverInput)
								.textFieldStyle(.plain)
								.font(.system(size: 11.5))
								.foregroundStyle(palette.textPrimary)
								.padding(.horizontal, 9)
								.padding(.vertical, 6)
								.background(palette.controlFill, in: RoundedRectangle(cornerRadius: 6, style: .continuous))

							HStack(spacing: 8) {
								Button("Apply") {
									if state.updateServerBaseURL(serverInput) {
										serverIsError = false
										serverFeedback = "Updated."
									} else {
										serverIsError = true
										serverFeedback = "Use HTTPS or http://127.0.0.1[:port]."
									}
								}
								.controlSize(.small)

								Button("Reset Default") {
									state.resetServerBaseURL()
									serverInput = state.prefs.serverBaseURLString
									serverIsError = false
									serverFeedback = "Reset."
								}
								.controlSize(.small)

								if let serverFeedback {
									Text(serverFeedback)
										.font(.system(size: 10.5))
										.foregroundStyle(serverIsError ? palette.danger : palette.textMuted)
										.lineLimit(1)
								}
							}
						}
					}

					settingsGroup("About & Licensing") {
						VStack(alignment: .leading, spacing: 6) {
							HStack {
								Text("Logos2Rhema")
									.font(.system(size: 12, weight: .semibold))
									.foregroundStyle(palette.textPrimary)
								Spacer()
								Text("v\(appVersion)")
									.font(.system(size: 11).monospacedDigit())
									.foregroundStyle(palette.textMuted)
							}

							HairlineDivider(color: palette.border)

							VStack(alignment: .leading, spacing: 4) {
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
				}
				.padding(14)
			}
		}
		.onAppear {
			serverInput = state.prefs.serverBaseURLString
			state.launchAtLogin.refresh()
		}
	}

	private var navigationHeader: some View {
		ZStack {
			Text("Settings")
				.font(.system(size: 13, weight: .semibold))
				.foregroundStyle(palette.textPrimary)

			HStack {
				Button {
					state.returnToReader()
				} label: {
					HStack(spacing: 3) {
						Image(systemName: "chevron.left")
							.font(.system(size: 11, weight: .semibold))
						Text("Back")
							.font(.system(size: 12, weight: .medium))
					}
					.foregroundStyle(palette.textSecondary)
				}
				.buttonStyle(HoverPillButtonStyle(hoverFill: palette.hoverFill, horizontalPadding: 6, verticalPadding: 4))

				Spacer()
			}
		}
		.padding(.horizontal, 10)
		.padding(.leading, state.isDetached ? 64 : 0)
		.frame(height: 42)
	}

	private func settingsGroup<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
		VStack(alignment: .leading, spacing: 6) {
			Text(title)
				.font(.system(size: 11, weight: .medium))
				.foregroundStyle(palette.textMuted)
				.padding(.leading, 4)

			VStack(alignment: .leading, spacing: 10) {
				content()
			}
			.padding(12)
			.frame(maxWidth: .infinity, alignment: .leading)
			.background(palette.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
			.overlay(
				RoundedRectangle(cornerRadius: 10, style: .continuous)
					.stroke(palette.border, lineWidth: 0.75)
			)
		}
	}

	private func toggleRow(_ title: String, isOn: Binding<Bool>) -> some View {
		Toggle(isOn: isOn) {
			Text(title)
				.font(.system(size: 12.5))
				.foregroundStyle(palette.textPrimary)
		}
		.toggleStyle(.switch)
		.controlSize(.small)
		.tint(palette.accent)
	}
}
