import AppKit
import Logos2RhemaCore
import SwiftUI

struct ReaderScrollView: View {
	@Bindable var state: AppState
	let palette: LogosPalette
	@State private var scrollMonitor: Any?

	private enum Layout {
		static let rowOuterInset: CGFloat = 8
		static let rowInnerHorizontal: CGFloat = 10
		static let gutterWidth: CGFloat = 22
		static let gutterGap: CGFloat = 10
		static let textColumnLeading: CGFloat = rowOuterInset + rowInnerHorizontal + gutterWidth + gutterGap
	}

	var body: some View {
		ZStack(alignment: .bottom) {
			ScrollViewReader { proxy in
				ScrollView {
					LazyVStack(alignment: .leading, spacing: 2) {
						chapterHeader
							.id("chapter-top")

						if let esvError = state.esvError, state.prefs.readingMode != .koOnly {
							esvNoticeBanner(message: esvError)
						} else if state.isLoadingEsv && state.prefs.readingMode != .koOnly && state.enVerses.isEmpty {
							HStack(spacing: 6) {
								ProgressView()
									.controlSize(.small)
								Text("Loading ESV® text…")
									.font(.system(size: 11.5))
									.foregroundStyle(palette.textMuted)
							}
							.padding(.leading, Layout.textColumnLeading)
							.padding(.vertical, 8)
						}

						ForEach(state.alignedVerses) { verse in
							VerseRowView(
								verse: verse,
								state: state,
								palette: palette,
								isActive: state.highlightedVerse == verse.verse,
								hasRibbon: state.prefs.readingRibbon?.matches(
									bookNumber: state.book.number,
									chapter: state.chapter,
									verse: verse.verse
								) ?? false,
								outerInset: Layout.rowOuterInset,
								innerHorizontal: Layout.rowInnerHorizontal,
								gutterWidth: Layout.gutterWidth,
								gutterGap: Layout.gutterGap
							)
							.id(verse.verse)
						}

						attributionFooter
					}
					.padding(.bottom, 18)
				}
				.onChange(of: state.highlightedVerse) { _, newVerse in
					guard state.isFollowingAudio, let newVerse else { return }
					withAnimation(.easeInOut(duration: 0.28)) {
						proxy.scrollTo(newVerse, anchor: .center)
					}
				}
				.onAppear {
					if let target = state.highlightedVerse ?? state.scrollRequest?.verse ?? (state.prefs.verse > 1 ? state.prefs.verse : nil) {
						proxy.scrollTo(target, anchor: .center)
					}
				}
				.onChange(of: state.scrollRequest) { _, request in
					guard let request else { return }
					if let verse = request.verse {
						proxy.scrollTo(verse, anchor: .center)
					} else {
						proxy.scrollTo("chapter-top", anchor: .top)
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
					state.isFollowingAudio = true
				} label: {
					HStack(spacing: 5) {
						Image(systemName: "waveform")
							.font(.system(size: 10, weight: .semibold))
							.foregroundStyle(palette.accent)
						Text("Follow Audio")
							.font(.system(size: 11.5, weight: .medium))
							.foregroundStyle(palette.textPrimary)
					}
					.padding(.horizontal, 12)
					.padding(.vertical, 6)
					.background(.regularMaterial, in: Capsule())
					.overlay(Capsule().stroke(palette.border, lineWidth: 0.75))
					.shadow(color: .black.opacity(0.16), radius: 10, y: 3)
				}
				.buttonStyle(.plain)
				.padding(.bottom, 12)
				.transition(.opacity.combined(with: .move(edge: .bottom)))
			}
		}
		.animation(.easeOut(duration: 0.18), value: state.isFollowingAudio)
		.onAppear(perform: installScrollMonitor)
		.onDisappear(perform: removeScrollMonitor)
	}

	private var chapterHeader: some View {
		VStack(alignment: .leading, spacing: 2) {
			if state.prefs.readingMode == .enOnly {
				Text("\(state.book.en) \(state.chapter)")
					.font(.chapterTitle(size: 19, style: state.prefs.fontStyle))
					.foregroundStyle(palette.accent)
			} else {
				Text("\(state.book.ko) \(state.chapter)장")
					.font(.chapterTitle(size: 18, style: state.prefs.fontStyle))
					.foregroundStyle(palette.accent)
				if state.prefs.readingMode == .bilingual {
					Text("\(state.book.en) \(state.chapter)")
						.font(.system(size: 12, weight: .medium))
						.foregroundStyle(palette.accent.opacity(0.75))
				}
			}
		}
		.padding(.leading, Layout.textColumnLeading)
		.padding(.trailing, 18)
		.padding(.top, 16)
		.padding(.bottom, 10)
	}

	private func esvNoticeBanner(message: String) -> some View {
		HStack(spacing: 6) {
			Image(systemName: "wifi.exclamationmark")
				.font(.system(size: 11))
				.foregroundStyle(palette.accent)
			Text(message)
				.font(.system(size: 11.5))
				.foregroundStyle(palette.textSecondary)
				.lineLimit(2)
			Spacer()
		}
		.padding(.horizontal, 10)
		.padding(.vertical, 7)
		.background(palette.controlFill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
		.padding(.leading, Layout.textColumnLeading)
		.padding(.trailing, 16)
		.padding(.bottom, 8)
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
		.padding(.leading, Layout.textColumnLeading)
		.padding(.trailing, 18)
		.padding(.top, 16)
	}

	private func installScrollMonitor() {
		guard scrollMonitor == nil else { return }
		scrollMonitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { event in
			if state.audio.isPlaying && state.isFollowingAudio && state.route == .reader && !state.showDisplayPopover {
				if abs(event.scrollingDeltaY) > 1.5 {
					state.isFollowingAudio = false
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

private struct VerseRowView: View {
	let verse: AlignedVerse
	let state: AppState
	let palette: LogosPalette
	let isActive: Bool
	let hasRibbon: Bool
	let outerInset: CGFloat
	let innerHorizontal: CGFloat
	let gutterWidth: CGFloat
	let gutterGap: CGFloat
	@State private var isHovered = false

	private var scale: CGFloat { CGFloat(state.prefs.fontScale.rawValue) }
	private var style: FontStyle { state.prefs.fontStyle }

	var body: some View {
		VStack(alignment: .leading, spacing: 6) {
			if let heading = verse.heading, state.prefs.readingMode != .koOnly {
				Text(heading)
					.font(.system(size: 11.5 * scale, weight: .semibold))
					.foregroundStyle(palette.accent)
					.padding(.leading, gutterWidth + gutterGap)
					.padding(.top, verse.verse == 1 ? 2 : 10)
			}

			HStack(alignment: .top, spacing: gutterGap) {
				VStack(spacing: 4) {
					Text("\(verse.verse)")
						.font(.system(size: 10.5, weight: isActive ? .bold : .medium).monospacedDigit())
						.foregroundStyle(isActive ? palette.accent : palette.textMuted)
						.frame(width: gutterWidth, alignment: .trailing)

					if hasRibbon {
						Image(systemName: "bookmark.fill")
							.font(.system(size: 8.5))
							.foregroundStyle(palette.ribbon)
							.frame(width: gutterWidth, alignment: .trailing)
					}
				}
				.padding(.top, style == .serif ? 3.5 : 3)

				VStack(alignment: .leading, spacing: 5) {
					verseTexts
				}
				.frame(maxWidth: .infinity, alignment: .leading)
			}
		}
		.padding(.horizontal, innerHorizontal)
		.padding(.vertical, 6)
		.background(
			RoundedRectangle(cornerRadius: 8, style: .continuous)
				.fill(isActive ? palette.activeRowFill : (isHovered ? palette.hoverFill.opacity(0.55) : .clear))
		)
		.overlay(alignment: .leading) {
			if isActive {
				RoundedRectangle(cornerRadius: 1.5, style: .continuous)
					.fill(palette.accent)
					.frame(width: 2.5)
					.padding(.vertical, 7)
					.padding(.leading, 3)
			}
		}
		.padding(.horizontal, outerInset)
		.contentShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
		.onHover { isHovered = $0 }
		.animation(.easeOut(duration: 0.12), value: isHovered)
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
	private var verseTexts: some View {
		let enPrimary = state.prefs.stackOrder == .enFirst || state.prefs.readingMode == .enOnly
		let koPrimary = state.prefs.stackOrder == .koFirst || state.prefs.readingMode == .koOnly

		let enView = verse.enText.map { text in
			Text(text)
				.font(.englishVerse(size: (enPrimary ? 14.0 : 13.0) * scale, style: style))
				.foregroundStyle(enPrimary ? palette.textPrimary : palette.textSecondary)
				.lineSpacing(enPrimary ? 4.0 : 3.5)
				.fixedSize(horizontal: false, vertical: true)
		}
		let koView = verse.koText.map { text in
			Text(text)
				.font(.koreanVerse(size: (koPrimary ? 14.0 : 13.0) * scale, style: style))
				.foregroundStyle(koPrimary ? palette.textPrimary : palette.textSecondary)
				.lineSpacing(koPrimary ? 4.5 : 4.0)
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
}
