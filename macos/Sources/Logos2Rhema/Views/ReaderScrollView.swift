import AppKit
import Logos2RhemaCore
import SwiftUI

struct ReaderScrollView: View {
	@Bindable var state: AppState
	let palette: LogosPalette
	@State private var scrollMonitor: Any?

	private var scale: Double { state.prefs.fontScale.rawValue }

	var body: some View {
		ZStack(alignment: .bottomTrailing) {
			ScrollViewReader { proxy in
				ScrollView {
					LazyVStack(alignment: .leading, spacing: 2) {
						chapterTitleBar

						if let esvError = state.esvError, state.prefs.readingMode != .koOnly {
							esvNoticeBanner(message: esvError)
						} else if state.isLoadingEsv && state.prefs.readingMode != .koOnly && state.enVerses.isEmpty {
							HStack(spacing: 6) {
								ProgressView()
									.controlSize(.small)
								Text("Loading ESV® text…")
									.font(.system(size: 11))
									.foregroundStyle(palette.textMuted)
							}
							.padding(.horizontal, 14)
							.padding(.vertical, 6)
						}

						ForEach(state.alignedVerses) { verse in
							verseRow(verse)
								.id(verse.verse)
						}

						attributionFooter
					}
					.padding(.bottom, 14)
				}
				.onChange(of: state.highlightedVerse) { _, newVerse in
					guard state.isFollowingAudio, let newVerse else { return }
					withAnimation(.easeInOut(duration: 0.28)) {
						proxy.scrollTo(newVerse, anchor: .center)
					}
				}
				.onAppear {
					if let target = state.highlightedVerse ?? (state.prefs.verse > 1 ? state.prefs.verse : nil) {
						proxy.scrollTo(target, anchor: .center)
					}
				}
				.onChange(of: state.isFollowingAudio) { _, following in
					if following, let active = state.highlightedVerse {
						withAnimation(.easeInOut(duration: 0.25)) {
							proxy.scrollTo(active, anchor: .center)
						}
					}
				}
			}

			if !state.isFollowingAudio && state.highlightedVerse != nil {
				Button {
					state.setFollowingAudio(true)
				} label: {
					HStack(spacing: 4) {
						Image(systemName: "scope")
							.font(.system(size: 10.5, weight: .semibold))
						Text("Follow Audio")
							.font(.system(size: 11, weight: .semibold))
					}
					.foregroundStyle(.white)
					.padding(.horizontal, 10)
					.padding(.vertical, 5)
					.background(palette.accent, in: Capsule())
					.shadow(color: .black.opacity(0.18), radius: 6, y: 2)
				}
				.buttonStyle(.plain)
				.padding(12)
				.transition(.opacity.combined(with: .move(edge: .bottom)))
			}
		}
		.onAppear(perform: installScrollMonitor)
		.onDisappear(perform: removeScrollMonitor)
	}

	private var chapterTitleBar: some View {
		HStack(alignment: .firstTextBaseline) {
			VStack(alignment: .leading, spacing: 1) {
				Text("\(state.book.ko) \(state.chapter)장")
					.font(.system(size: 15, weight: .semibold, design: .serif))
					.foregroundStyle(palette.textPrimary)
				Text("\(state.book.en) \(state.chapter)")
					.font(.system(size: 11.5, weight: .medium))
					.foregroundStyle(palette.textMuted)
			}
			Spacer()
			if state.prefs.readingMode == .bilingual {
				Button {
					state.toggleStackOrder()
				} label: {
					HStack(spacing: 3) {
						Image(systemName: "arrow.up.arrow.down")
							.font(.system(size: 9.5, weight: .semibold))
						Text(state.prefs.stackOrder.label)
							.font(.system(size: 10.5, weight: .medium))
					}
					.foregroundStyle(palette.textSecondary)
					.padding(.horizontal, 7)
					.padding(.vertical, 3)
					.background(palette.subtle, in: Capsule())
				}
				.buttonStyle(.plain)
				.help("Flip language order")
			}
		}
		.padding(.horizontal, 14)
		.padding(.top, 12)
		.padding(.bottom, 6)
	}

	private func esvNoticeBanner(message: String) -> some View {
		HStack(spacing: 6) {
			Image(systemName: "wifi.exclamationmark")
				.font(.system(size: 11))
				.foregroundStyle(palette.accent)
			Text(message)
				.font(.system(size: 11))
				.foregroundStyle(palette.textSecondary)
				.lineLimit(2)
			Spacer()
		}
		.padding(.horizontal, 12)
		.padding(.vertical, 7)
		.background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
		.padding(.horizontal, 14)
		.padding(.bottom, 6)
	}

	private func verseRow(_ verse: AlignedVerse) -> some View {
		let isActive = state.highlightedVerse == verse.verse
		let hasRibbon = state.prefs.readingRibbon?.matches(
			bookNumber: state.book.number,
			chapter: state.chapter,
			verse: verse.verse
		) ?? false

		return VStack(alignment: .leading, spacing: 4) {
			if let heading = verse.heading, state.prefs.readingMode != .koOnly {
				Text(heading)
					.font(.system(size: 11.5 * scale, weight: .semibold))
					.foregroundStyle(palette.accent)
					.padding(.top, 6)
					.padding(.bottom, 1)
			}

			HStack(alignment: .top, spacing: 8) {
				VStack(spacing: 3) {
					Text("\(verse.verse)")
						.font(.system(size: 10.5, weight: isActive ? .bold : .semibold).monospacedDigit())
						.foregroundStyle(isActive ? palette.accent : palette.textMuted)
						.frame(minWidth: 18, alignment: .trailing)

					if hasRibbon {
						Image(systemName: "bookmark.fill")
							.font(.system(size: 9))
							.foregroundStyle(palette.ribbon)
					}
				}
				.padding(.top, 2)

				VStack(alignment: .leading, spacing: 4) {
					verseTexts(verse)
				}
				.frame(maxWidth: .infinity, alignment: .leading)
			}
		}
		.padding(.horizontal, 12)
		.padding(.vertical, 6)
		.background(
			RoundedRectangle(cornerRadius: 8, style: .continuous)
				.fill(isActive ? palette.accentSoft : Color.clear)
		)
		.overlay(alignment: .leading) {
			if isActive {
				RoundedRectangle(cornerRadius: 2)
					.fill(palette.accent)
					.frame(width: 2.5)
					.padding(.vertical, 5)
					.padding(.leading, 4)
			}
		}
		.padding(.horizontal, 4)
		.contentShape(Rectangle())
		.onTapGesture {
			state.selectVerse(verse.verse, autoPlay: true)
		}
		.contextMenu {
			Button("Jump Audio Here") {
				state.selectVerse(verse.verse, autoPlay: true)
			}
			Button(hasRibbon ? "Remove Reading Ribbon" : "Mark Reading Ribbon") {
				state.toggleReadingRibbon(verse: verse.verse)
			}
			Divider()
			if verse.koText != nil {
				Button("Copy Korean (개역한글)") {
					state.copyVerse(verse, mode: .koOnly)
				}
			}
			if verse.enText != nil {
				Button("Copy English (ESV)") {
					state.copyVerse(verse, mode: .enOnly)
				}
			}
			if verse.koText != nil && verse.enText != nil {
				Button("Copy Bilingual") {
					state.copyVerse(verse, mode: .bilingual)
				}
			}
			Divider()
			Button("Open Verse in Web") {
				state.openInWeb(verse: verse.verse)
			}
		}
	}

	@ViewBuilder
	private func verseTexts(_ verse: AlignedVerse) -> some View {
		let enView = verse.enText.map { text in
			Text(text)
				.font(.system(size: 13 * scale, weight: .regular, design: .serif))
				.foregroundStyle(state.prefs.stackOrder == .enFirst || state.prefs.readingMode == .enOnly ? palette.textPrimary : palette.textSecondary)
				.lineSpacing(3)
				.fixedSize(horizontal: false, vertical: true)
		}
		let koView = verse.koText.map { text in
			Text(text)
				.font(.system(size: 13.5 * scale, weight: .regular, design: .serif))
				.foregroundStyle(state.prefs.stackOrder == .koFirst || state.prefs.readingMode == .koOnly ? palette.textPrimary : palette.textSecondary)
				.lineSpacing(4)
				.fixedSize(horizontal: false, vertical: true)
		}

		switch state.prefs.readingMode {
		case .koOnly:
			koView
		case .enOnly:
			if let enView {
				enView
			} else {
				Text("ESV® verse unavailable.")
					.font(.system(size: 12))
					.foregroundStyle(palette.textMuted)
			}
		case .bilingual:
			if state.prefs.stackOrder == .enFirst {
				enView
				koView
			} else {
				koView
				enView
			}
		}
	}

	private var attributionFooter: some View {
		VStack(alignment: .leading, spacing: 3) {
			Text(AudioTimings.krvAttribution)
			Text("\(AudioTimings.supertonicTrackLabel) · \(AudioTimings.supertonicLicenseName)")
			if state.prefs.readingMode != .koOnly {
				Text("ESV® Bible © 2001 by Crossway. Used by permission.")
			}
		}
		.font(.system(size: 9.5))
		.foregroundStyle(palette.textMuted)
		.padding(.horizontal, 14)
		.padding(.top, 12)
	}

	private func installScrollMonitor() {
		guard scrollMonitor == nil else { return }
		scrollMonitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { event in
			if state.audio.isPlaying && state.isFollowingAudio && !state.showPassagePicker && !state.showSettings {
				if abs(event.scrollingDeltaY) > 1.5 {
					state.setFollowingAudio(false)
				}
			}
			return event
		}
	}

	private func removeScrollMonitor() {
		if let monitor = scrollMonitor {
			NSEvent.removeMonitor(monitor)
			scrollMonitor = nil
		}
	}
}
