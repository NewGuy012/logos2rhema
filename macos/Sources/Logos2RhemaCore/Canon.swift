import Foundation

public enum Testament: String, Codable, Sendable, CaseIterable {
	case ot = "OT"
	case nt = "NT"
}

public struct BookMeta: Codable, Sendable, Identifiable, Hashable {
	public let number: Int
	public let usfm: String
	public let en: String
	public let ko: String
	public let enShort: String
	public let koShort: String
	public let chapters: Int
	public let verseCounts: [Int]
	public let testament: Testament

	public var id: Int { number }

	public init(
		number: Int,
		usfm: String,
		en: String,
		ko: String,
		enShort: String,
		koShort: String,
		chapters: Int,
		verseCounts: [Int],
		testament: Testament
	) {
		self.number = number
		self.usfm = usfm
		self.en = en
		self.ko = ko
		self.enShort = enShort
		self.koShort = koShort
		self.chapters = chapters
		self.verseCounts = verseCounts
		self.testament = testament
	}
}

public struct ChapterRef: Sendable, Hashable {
	public let bookNumber: Int
	public let chapter: Int

	public init(bookNumber: Int, chapter: Int) {
		self.bookNumber = bookNumber
		self.chapter = chapter
	}
}

public struct ParsedReference: Sendable, Hashable {
	public let bookNumber: Int
	public let chapter: Int
	public let verse: Int?

	public init(bookNumber: Int, chapter: Int, verse: Int? = nil) {
		self.bookNumber = bookNumber
		self.chapter = chapter
		self.verse = verse
	}
}

public enum CanonCatalog {
	public static let maxVerseNumber = 200
	// Covers minor ESV vs KRV 1961 versification deltas (max observed: +1 verse).
	private static let versificationTolerance = 2

	private static let bookAliases: [String: Int] = [
		"psalm": 19,
		"sos": 22,
		"song of songs": 22,
		"jn": 43,
		"mt": 40,
		"mk": 41,
		"lk": 42,
		"rm": 45,
		"요한1서": 62,
		"요한2서": 63,
		"요한3서": 64,
		"애가": 25,
		"계시록": 66,
	]

	public static let books: [BookMeta] = {
		let url = Bundle.main.url(forResource: "canon", withExtension: "json")
			?? Bundle.module.url(forResource: "canon", withExtension: "json")
		guard let url, let data = try? Data(contentsOf: url),
			let decoded = try? JSONDecoder().decode([BookMeta].self, from: data),
			!decoded.isEmpty
		else {
			preconditionFailure("Failed to load bundled canon.json")
		}
		return decoded
	}()

	private static let booksByNumber: [Int: BookMeta] = Dictionary(
		uniqueKeysWithValues: books.map { ($0.number, $0) }
	)
	private static let booksByUsfm: [String: BookMeta] = Dictionary(
		uniqueKeysWithValues: books.map { ($0.usfm, $0) }
	)

	private static let passageRegex: NSRegularExpression = {
		try! NSRegularExpression(
			pattern: #"^(.+?)\s?(\d+)(?:\s?([:장편절.])\s?(\d+))?\s?([장편절])?$"#
		)
	}()

	public static func book(number: Int) -> BookMeta? {
		booksByNumber[number]
	}

	public static func bookOrDefault(number: Int) -> BookMeta {
		booksByNumber[number] ?? books[0]
	}

	public static func book(usfm: String) -> BookMeta? {
		booksByUsfm[usfm.uppercased()]
	}

	public static func clampChapter(_ book: BookMeta, chapter: Int) -> Int {
		max(1, min(book.chapters, chapter))
	}

	public static func maxVerse(book: BookMeta, chapter: Int) -> Int {
		let idx = clampChapter(book, chapter: chapter) - 1
		let count = (0..<book.verseCounts.count).contains(idx) ? book.verseCounts[idx] : 0
		return count > 0 ? min(maxVerseNumber, count + versificationTolerance) : maxVerseNumber
	}

	public static func adjacentChapter(bookNumber: Int, chapter: Int, delta: Int) -> ChapterRef? {
		guard delta == -1 || delta == 1, let current = book(number: bookNumber) else { return nil }
		let target = chapter + delta
		if target >= 1 && target <= current.chapters {
			return ChapterRef(bookNumber: bookNumber, chapter: target)
		}
		guard let neighbor = book(number: bookNumber + delta) else { return nil }
		return ChapterRef(
			bookNumber: neighbor.number,
			chapter: delta > 0 ? 1 : neighbor.chapters
		)
	}

	public static func filterBooks(query: String, testament: Testament? = nil) -> [BookMeta] {
		let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
		if trimmed.isEmpty {
			guard let testament else { return books }
			return books.filter { $0.testament == testament }
		}
		let lower = trimmed.lowercased()
		return books.filter { book in
			book.en.lowercased().contains(lower)
				|| book.enShort.lowercased().contains(lower)
				|| book.usfm.lowercased().contains(lower)
				|| book.ko.contains(trimmed)
				|| book.koShort.contains(trimmed)
		}
	}

	public static func matchBooks(query rawQuery: String) -> [BookMeta] {
		let trimmed = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines)
		let normalized = collapseWhitespace(trimmed.lowercased())
		if normalized.isEmpty { return [] }

		let compact = normalized.replacingOccurrences(of: " ", with: "")
		if let aliasNum = bookAliases[normalized] ?? bookAliases[compact],
			let aliased = book(number: aliasNum)
		{
			return [aliased]
		}

		if let exact = books.first(where: {
			$0.en.lowercased() == normalized
				|| $0.enShort.lowercased() == normalized
				|| $0.usfm.lowercased() == normalized
				|| $0.ko == trimmed
				|| $0.koShort == trimmed
		}) {
			return [exact]
		}

		return books.filter {
			$0.en.lowercased().replacingOccurrences(of: " ", with: "").hasPrefix(compact)
				|| $0.ko.hasPrefix(trimmed)
		}
	}

	public static func parsePassageReference(_ input: String) -> ParsedReference? {
		let trimmed = collapseWhitespace(input.trimmingCharacters(in: .whitespacesAndNewlines))
		if trimmed.isEmpty || trimmed.count > 100 { return nil }

		let nsRange = NSRange(trimmed.startIndex..<trimmed.endIndex, in: trimmed)
		guard let match = passageRegex.firstMatch(in: trimmed, range: nsRange),
			let bookText = substring(trimmed, match.range(at: 1)),
			let firstText = substring(trimmed, match.range(at: 2)),
			let firstNum = Int(firstText)
		else {
			if let bookOnly = matchBooks(query: trimmed).first {
				return ParsedReference(bookNumber: bookOnly.number, chapter: 1)
			}
			return nil
		}

		guard let book = matchBooks(query: bookText).first else { return nil }
		let sep = substring(trimmed, match.range(at: 3))
		let secondNum = substring(trimmed, match.range(at: 4)).flatMap(Int.init)
		let trailingUnit = substring(trimmed, match.range(at: 5))

		// Single-chapter shorthand ("Jude 24", "유24") maps directly to verse unless marked with 장/편.
		if book.chapters == 1 && secondNum == nil && trailingUnit != "장" && trailingUnit != "편" {
			let limit = maxVerse(book: book, chapter: 1)
			let verse = (1...limit).contains(firstNum) ? firstNum : nil
			return ParsedReference(bookNumber: book.number, chapter: 1, verse: verse)
		}

		let chapter = clampChapter(book, chapter: firstNum)
		let limit = maxVerse(book: book, chapter: chapter)
		let verse: Int? =
			if sep != nil, let secondNum, (1...limit).contains(secondNum) {
				secondNum
			} else {
				nil
			}
		return ParsedReference(bookNumber: book.number, chapter: chapter, verse: verse)
	}

	public static func formatBilingualReference(
		book: BookMeta,
		chapter: Int,
		verse: Int? = nil
	) -> (en: String, ko: String) {
		if let verse {
			return ("\(book.en) \(chapter):\(verse)", "\(book.ko) \(chapter)장 \(verse)절")
		}
		return ("\(book.en) \(chapter)", "\(book.ko) \(chapter)장")
	}

	private static func collapseWhitespace(_ value: String) -> String {
		value.components(separatedBy: .whitespacesAndNewlines)
			.filter { !$0.isEmpty }
			.joined(separator: " ")
	}

	private static func substring(_ source: String, _ nsRange: NSRange) -> String? {
		guard nsRange.location != NSNotFound, let range = Range(nsRange, in: source) else {
			return nil
		}
		return String(source[range])
	}
}
