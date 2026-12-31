import Foundation

public actor BundledDataStore {
	private let maxCachedBooks: Int
	private let bundledDataURL: URL?
	private let repoPublicDataURL: URL?

	private var bookCache: [String: BookBibleData] = [:]
	private var bookOrder: [String] = []
	private var timingsCache: [String: [Int: [Int: Double]]] = [:]
	private var timingsOrder: [String] = []

	public init(
		bundledDataURL: URL? = Bundle.main.resourceURL?.appendingPathComponent("data"),
		repoPublicDataURL: URL? = BundledDataStore.discoverRepoPublicDataURL(),
		maxCachedBooks: Int = 8
	) {
		self.bundledDataURL = bundledDataURL
		self.repoPublicDataURL = repoPublicDataURL
		self.maxCachedBooks = max(1, maxCachedBooks)
	}

	public static func discoverRepoPublicDataURL() -> URL? {
		let fm = FileManager.default
		var candidate = URL(fileURLWithPath: fm.currentDirectoryPath)
		for _ in 0..<5 {
			let dataDir = candidate.appendingPathComponent("public/data")
			if fm.fileExists(atPath: dataDir.appendingPathComponent("bibles/krv/GEN.json").path) {
				return dataDir
			}
			let parent = candidate.deletingLastPathComponent()
			if parent.path == candidate.path { break }
			candidate = parent
		}
		return nil
	}

	public static func decompressZlib(_ compressed: Data) throws -> Data {
		try (compressed as NSData).decompressed(using: .zlib) as Data
	}

	public func krvChapter(usfm rawUsfm: String, chapter: Int) -> [VerseEntry] {
		guard let canonical = CanonCatalog.book(usfm: rawUsfm),
			let book = loadBook(usfm: canonical.usfm)
		else {
			return []
		}
		return book.chapters[String(chapter)] ?? []
	}

	public func krvTimings(usfm rawUsfm: String, chapter: Int) -> [Int: Double]? {
		guard let canonical = CanonCatalog.book(usfm: rawUsfm),
			let bookTimings = loadTimings(usfm: canonical.usfm)
		else {
			return nil
		}
		return bookTimings[chapter]
	}

	private func loadBook(usfm: String) -> BookBibleData? {
		if let cached = bookCache[usfm] {
			touch(usfm, in: &bookOrder)
			return cached
		}
		guard let data = readJSONData(
			compressedRelativePath: "krv/\(usfm).json.zlib",
			uncompressedRelativePath: "bibles/krv/\(usfm).json"
		),
			let decoded = try? JSONDecoder().decode(BookBibleData.self, from: data)
		else {
			return nil
		}
		store(usfm, value: decoded, cache: &bookCache, order: &bookOrder)
		return decoded
	}

	private func loadTimings(usfm: String) -> [Int: [Int: Double]]? {
		if let cached = timingsCache[usfm] {
			touch(usfm, in: &timingsOrder)
			return cached
		}
		guard let data = readJSONData(
			compressedRelativePath: "timings/\(usfm).json.zlib",
			uncompressedRelativePath: "timings/krv-supertonic/\(usfm).json"
		),
			let decoded = try? JSONDecoder().decode(BookAudioTimingsData.self, from: data)
		else {
			return nil
		}
		var normalized: [Int: [Int: Double]] = [:]
		for (chKey, map) in decoded.chapters {
			guard let ch = Int(chKey), ch >= 1 else { continue }
			let clean = AudioTimings.normalize(map)
			if !clean.isEmpty { normalized[ch] = clean }
		}
		store(usfm, value: normalized, cache: &timingsCache, order: &timingsOrder)
		return normalized
	}

	private func readJSONData(compressedRelativePath: String, uncompressedRelativePath: String) -> Data? {
		if let bundledDataURL {
			let compressedURL = bundledDataURL.appendingPathComponent(compressedRelativePath)
			if let compressed = try? Data(contentsOf: compressedURL),
				let raw = try? Self.decompressZlib(compressed)
			{
				return raw
			}
		}
		if let repoPublicDataURL {
			let plainURL = repoPublicDataURL.appendingPathComponent(uncompressedRelativePath)
			if let raw = try? Data(contentsOf: plainURL) {
				return raw
			}
		}
		return nil
	}

	private func touch(_ key: String, in order: inout [String]) {
		order.removeAll { $0 == key }
		order.append(key)
	}

	private func store<T>(_ key: String, value: T, cache: inout [String: T], order: inout [String]) {
		cache[key] = value
		touch(key, in: &order)
		while order.count > maxCachedBooks {
			let oldest = order.removeFirst()
			cache.removeValue(forKey: oldest)
		}
	}
}
