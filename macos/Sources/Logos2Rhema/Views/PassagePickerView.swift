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
			HStack(spacing: 8) {
				if selectedBook != nil {
					Button {
						selectedBook = nil
					} label: {
						Image(systemName: "chevron.left")
							.font(.system(size: 12, weight: .semibold))
							.foregroundStyle(palette.textSecondary)
							.frame(width: 22, height: 22)
					}
					.buttonStyle(.plain)
				} else {
					Image(systemName: "magnifyingglass")
						.font(.system(size: 12))
						.foregroundStyle(palette.textMuted)
				}

				TextField("Jump (e.g. John 3:16, 요 3:16, 시 23)", text: $query)
					.textFieldStyle(.plain)
					.font(.system(size: 12.5))
					.foregroundStyle(palette.textPrimary)
					.focused($searchFocused)
					.onSubmit(submitQuery)

				Button {
					state.showPassagePicker = false
				} label: {
					Image(systemName: "xmark.circle.fill")
						.font(.system(size: 13))
						.foregroundStyle(palette.textMuted)
				}
				.buttonStyle(.plain)
			}
			.padding(.horizontal, 12)
			.padding(.vertical, 9)

			Rectangle().fill(palette.border).frame(height: 1)

			if let ribbon = state.prefs.readingRibbon, selectedBook == nil, query.isEmpty {
				let ribbonBook = CanonCatalog.bookOrDefault(number: ribbon.bookNumber)
				let label = CanonCatalog.formatBilingualReference(
					book: ribbonBook,
					chapter: ribbon.chapter,
					verse: ribbon.verse
				)
				Button {
					state.jumpToReadingRibbon()
				} label: {
					HStack(spacing: 6) {
						Image(systemName: "bookmark.fill")
							.font(.system(size: 11))
							.foregroundStyle(palette.ribbon)
						Text("Reading Ribbon: \(label.ko) · \(label.en)")
							.font(.system(size: 11.5, weight: .medium))
							.foregroundStyle(palette.textPrimary)
						Spacer()
						Image(systemName: "arrow.right")
							.font(.system(size: 10))
							.foregroundStyle(palette.textMuted)
					}
					.padding(.horizontal, 12)
					.padding(.vertical, 8)
					.background(palette.subtle)
				}
				.buttonStyle(.plain)
				Rectangle().fill(palette.border).frame(height: 1)
			}

			if let book = selectedBook {
				chapterGrid(for: book)
			} else {
				bookBrowser
			}
		}
		.frame(maxWidth: 368, maxHeight: state.prefs.isMiniPlayer ? 220 : 440)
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
			testament = state.book.testament
			searchFocused = true
		}
	}

	private var bookBrowser: some View {
		VStack(spacing: 0) {
			if query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
				Picker("Testament", selection: $testament) {
					Text("구약 · OT").tag(Testament.ot)
					Text("신약 · NT").tag(Testament.nt)
				}
				.pickerStyle(.segmented)
				.padding(.horizontal, 12)
				.padding(.vertical, 8)
			}

			ScrollView {
				LazyVStack(spacing: 1) {
					ForEach(filteredBooks) { book in
						Button {
							if book.chapters == 1 {
								state.jumpTo(bookNumber: book.number, chapter: 1)
							} else {
								selectedBook = book
							}
						} label: {
							HStack {
								Text(book.ko)
									.font(.system(size: 12.5, weight: book.number == state.book.number ? .semibold : .regular))
									.foregroundStyle(palette.textPrimary)
								Text(book.en)
									.font(.system(size: 11.5))
									.foregroundStyle(palette.textSecondary)
								Spacer()
								Text("\(book.chapters)")
									.font(.system(size: 10.5).monospacedDigit())
									.foregroundStyle(palette.textMuted)
							}
							.padding(.horizontal, 12)
							.padding(.vertical, 6)
							.background(
								book.number == state.book.number ? palette.accentSoft : Color.clear,
								in: RoundedRectangle(cornerRadius: 6, style: .continuous)
							)
							.contentShape(Rectangle())
						}
						.buttonStyle(.plain)
					}
				}
				.padding(.horizontal, 6)
				.padding(.vertical, 4)
			}
		}
	}

	private func chapterGrid(for book: BookMeta) -> some View {
		VStack(alignment: .leading, spacing: 8) {
			HStack {
				Text("\(book.ko) · \(book.en)")
					.font(.system(size: 13, weight: .semibold))
					.foregroundStyle(palette.textPrimary)
				Spacer()
				Text("\(book.chapters)장")
					.font(.system(size: 11))
					.foregroundStyle(palette.textMuted)
			}
			.padding(.horizontal, 12)
			.padding(.top, 10)

			ScrollView {
				let columns = Array(repeating: GridItem(.flexible(), spacing: 6), count: 6)
				LazyVGrid(columns: columns, spacing: 6) {
					ForEach(1...book.chapters, id: \.self) { ch in
						let isCurrent = book.number == state.book.number && ch == state.chapter
						Button {
							state.jumpTo(bookNumber: book.number, chapter: ch)
						} label: {
							Text("\(ch)")
								.font(.system(size: 12, weight: isCurrent ? .bold : .medium).monospacedDigit())
								.foregroundStyle(isCurrent ? .white : palette.textPrimary)
								.frame(maxWidth: .infinity)
								.padding(.vertical, 6)
								.background(
									isCurrent ? palette.accent : palette.subtle,
									in: RoundedRectangle(cornerRadius: 6, style: .continuous)
								)
						}
						.buttonStyle(.plain)
					}
				}
				.padding(.horizontal, 12)
				.padding(.bottom, 12)
			}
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
