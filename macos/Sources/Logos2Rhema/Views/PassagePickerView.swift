import Logos2RhemaCore
import SwiftUI

struct PassagePickerView: View {
	@Bindable var state: AppState
	let palette: LogosPalette

	@State private var query = ""
	@State private var testament: Testament = .ot
	@State private var selectedBook: BookMeta?
	@FocusState private var searchFocused: Bool

	private var filteredBooks: [BookMeta] {
		let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
		if !trimmed.isEmpty {
			return CanonCatalog.filterBooks(query: trimmed)
		}
		return CanonCatalog.filterBooks(query: "", testament: testament)
	}

	var body: some View {
		VStack(spacing: 0) {
			navigationHeader
			HairlineDivider(color: palette.border)

			if let book = selectedBook {
				chapterGrid(for: book)
			} else {
				searchBar
				if let ribbon = state.prefs.readingRibbon, query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
					readingRibbonRow(ribbon)
				}
				bookBrowser
			}
		}
		.onAppear {
			testament = state.book.testament
			searchFocused = true
		}
	}

	private var navigationHeader: some View {
		ZStack {
			Text(selectedBook.map { "\($0.ko) · \($0.en)" } ?? "Passages")
				.font(.system(size: 13, weight: .semibold))
				.foregroundStyle(palette.textPrimary)
				.lineLimit(1)

			HStack {
				Button {
					if selectedBook != nil {
						withAnimation(.spring(response: 0.24, dampingFraction: 0.9)) {
							selectedBook = nil
						}
					} else {
						state.returnToReader()
					}
				} label: {
					HStack(spacing: 3) {
						Image(systemName: "chevron.left")
							.font(.system(size: 11, weight: .semibold))
						Text(selectedBook != nil ? "Books" : "Back")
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

	private var searchBar: some View {
		HStack(spacing: 7) {
			Image(systemName: "magnifyingglass")
				.font(.system(size: 12, weight: .medium))
				.foregroundStyle(palette.textMuted)

			TextField("Jump to passage (e.g. John 3:16, 요 3:16)", text: $query)
				.textFieldStyle(.plain)
				.font(.system(size: 12.5))
				.foregroundStyle(palette.textPrimary)
				.focused($searchFocused)
				.onSubmit(submitQuery)

			if !query.isEmpty {
				Button {
					query = ""
				} label: {
					Image(systemName: "xmark.circle.fill")
						.font(.system(size: 12))
						.foregroundStyle(palette.textMuted)
				}
				.buttonStyle(.plain)
			}
		}
		.padding(.horizontal, 10)
		.padding(.vertical, 7)
		.background(palette.controlFill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
		.padding(.horizontal, 12)
		.padding(.top, 10)
		.padding(.bottom, 8)
	}

	private func readingRibbonRow(_ ribbon: ReadingRibbon) -> some View {
		let ribbonBook = CanonCatalog.bookOrDefault(number: ribbon.bookNumber)
		let label = CanonCatalog.formatBilingualReference(
			book: ribbonBook,
			chapter: ribbon.chapter,
			verse: ribbon.verse
		)

		return Button {
			state.jumpToReadingRibbon()
		} label: {
			HStack(spacing: 7) {
				Image(systemName: "bookmark.fill")
					.font(.system(size: 10.5))
					.foregroundStyle(palette.ribbon)
				Text("\(label.ko) · \(label.en)")
					.font(.system(size: 12, weight: .medium))
					.foregroundStyle(palette.textPrimary)
				Spacer()
				Text("Ribbon")
					.font(.system(size: 10.5))
					.foregroundStyle(palette.textMuted)
				Image(systemName: "chevron.right")
					.font(.system(size: 9.5, weight: .semibold))
					.foregroundStyle(palette.textMuted)
			}
			.padding(.horizontal, 11)
			.padding(.vertical, 8)
			.background(palette.surface, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
			.overlay(
				RoundedRectangle(cornerRadius: 9, style: .continuous)
					.stroke(palette.border, lineWidth: 0.75)
			)
		}
		.buttonStyle(.plain)
		.padding(.horizontal, 12)
		.padding(.bottom, 8)
	}

	private var bookBrowser: some View {
		VStack(spacing: 0) {
			if query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
				Picker("Testament", selection: $testament) {
					Text("구약 · OT").tag(Testament.ot)
					Text("신약 · NT").tag(Testament.nt)
				}
				.pickerStyle(.segmented)
				.labelsHidden()
				.padding(.horizontal, 12)
				.padding(.bottom, 8)
			}

			HairlineDivider(color: palette.border)

			ScrollView {
				LazyVStack(spacing: 1) {
					ForEach(filteredBooks) { book in
						BookRowView(
							book: book,
							isCurrent: book.number == state.book.number,
							palette: palette
						) {
							if book.chapters == 1 {
								state.jumpTo(bookNumber: book.number, chapter: 1)
							} else {
								withAnimation(.spring(response: 0.24, dampingFraction: 0.9)) {
									selectedBook = book
								}
							}
						}
					}
				}
				.padding(.horizontal, 8)
				.padding(.vertical, 6)
			}
		}
	}

	private func chapterGrid(for book: BookMeta) -> some View {
		ScrollView {
			let columns = Array(repeating: GridItem(.flexible(), spacing: 7), count: 6)
			LazyVGrid(columns: columns, spacing: 7) {
				ForEach(1...book.chapters, id: \.self) { ch in
					ChapterCellView(
						chapter: ch,
						isCurrent: book.number == state.book.number && ch == state.chapter,
						palette: palette
					) {
						state.jumpTo(bookNumber: book.number, chapter: ch)
					}
				}
			}
			.padding(14)
		}
	}

	private func submitQuery() {
		if let parsed = CanonCatalog.parsePassageReference(query) {
			state.jumpTo(bookNumber: parsed.bookNumber, chapter: parsed.chapter, verse: parsed.verse)
		} else if let first = filteredBooks.first {
			state.jumpTo(bookNumber: first.number, chapter: 1)
		}
	}
}

private struct BookRowView: View {
	let book: BookMeta
	let isCurrent: Bool
	let palette: LogosPalette
	let action: () -> Void
	@State private var isHovered = false

	var body: some View {
		Button(action: action) {
			HStack(spacing: 8) {
				Text(book.ko)
					.font(.system(size: 13, weight: isCurrent ? .semibold : .regular))
					.foregroundStyle(isCurrent ? palette.accent : palette.textPrimary)
				Text(book.en)
					.font(.system(size: 12))
					.foregroundStyle(palette.textSecondary)
				Spacer()
				Text("\(book.chapters)")
					.font(.system(size: 11).monospacedDigit())
					.foregroundStyle(palette.textMuted)
				Image(systemName: "chevron.right")
					.font(.system(size: 9.5, weight: .semibold))
					.foregroundStyle(palette.textMuted.opacity(0.6))
			}
			.padding(.horizontal, 10)
			.padding(.vertical, 7)
			.background(
				isCurrent ? palette.accentSoft : (isHovered ? palette.hoverFill : .clear),
				in: RoundedRectangle(cornerRadius: 7, style: .continuous)
			)
			.contentShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
		}
		.buttonStyle(.plain)
		.onHover { isHovered = $0 }
	}
}

private struct ChapterCellView: View {
	let chapter: Int
	let isCurrent: Bool
	let palette: LogosPalette
	let action: () -> Void
	@State private var isHovered = false

	var body: some View {
		Button(action: action) {
			Text("\(chapter)")
				.font(.system(size: 12.5, weight: isCurrent ? .semibold : .medium).monospacedDigit())
				.foregroundStyle(isCurrent ? palette.playButtonForeground : palette.textPrimary)
				.frame(maxWidth: .infinity)
				.padding(.vertical, 8)
				.background(
					isCurrent ? palette.playButtonFill : (isHovered ? palette.hoverFill : palette.controlFill),
					in: RoundedRectangle(cornerRadius: 7, style: .continuous)
				)
		}
		.buttonStyle(.plain)
		.onHover { isHovered = $0 }
	}
}
