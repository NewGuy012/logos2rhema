import Foundation

/// In-memory-only LRU cache enforcing Crossway ESV compliance caps:
/// ≤ 400 verses total and ≤ floor(chapters / 2) chapters per multi-chapter book.
public actor EsvComplianceCache {
	public static let maxTotalVerses = 400

	private struct Entry {
		let bookNumber: Int
		let chapter: Int
		let verses: [VerseEntry]
	}

	private var entries: [String: Entry] = [:]
	private var order: [String] = []

	public init() {}

	public var cachedChapterCount: Int { entries.count }

	public var cachedVerseCount: Int {
		entries.values.reduce(0) { $0 + $1.verses.count }
	}

	public func get(usfm: String, chapter: Int) -> [VerseEntry]? {
		let key = "\(usfm.uppercased()):\(chapter)"
		guard let entry = entries[key] else { return nil }
		order.removeAll { $0 == key }
		order.append(key)
		return entry.verses
	}

	public func set(book: BookMeta, chapter: Int, verses: [VerseEntry]) {
		guard verses.count <= Self.maxTotalVerses else { return }
		let key = "\(book.usfm):\(chapter)"

		if entries.removeValue(forKey: key) != nil {
			order.removeAll { $0 == key }
		}

		// Never hold more than half of any multi-chapter book simultaneously.
		if book.chapters > 1 {
			let maxBookChapters = book.chapters / 2
			var bookKeys = order.filter { entries[$0]?.bookNumber == book.number }
			while bookKeys.count >= maxBookChapters {
				let oldestKey = bookKeys.removeFirst()
				entries.removeValue(forKey: oldestKey)
				order.removeAll { $0 == oldestKey }
			}
		}

		while cachedVerseCount + verses.count > Self.maxTotalVerses, !order.isEmpty {
			let oldestKey = order.removeFirst()
			entries.removeValue(forKey: oldestKey)
		}

		entries[key] = Entry(bookNumber: book.number, chapter: chapter, verses: verses)
		order.append(key)
	}

	public func clear() {
		entries.removeAll()
		order.removeAll()
	}
}
