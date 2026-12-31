import Foundation

public enum LogosAPIError: Error, Sendable, Equatable {
	case invalidURL
	case offline
	case rateLimited
	case unconfigured
	case notFound
	case httpError(Int)
	case decodingFailed

	public var userMessage: String {
		switch self {
		case .invalidURL: "Invalid server URL."
		case .offline: "Offline — showing bundled Korean text."
		case .rateLimited: "ESV rate limit reached. Try again shortly."
		case .unconfigured: "ESV is not configured on the server."
		case .notFound: "Passage not found."
		case .httpError(let code): "Server returned HTTP \(code)."
		case .decodingFailed: "Unexpected response from server."
		}
	}
}

public actor LogosAPIClient {
	public typealias DataLoader = @Sendable (URL) async throws -> (Data, URLResponse)
	public static let maxResponseBytes = 1_048_576

	private var baseURL: URL
	private let dataLoader: DataLoader
	private let esvCache: EsvComplianceCache
	private var audioMetaCache: [String: [AudioTrackOption]] = [:]
	private var audioMetaOrder: [String] = []
	private let maxAudioMetaEntries = 64

	public init(
		baseURL: URL = URLSafety.defaultServerBaseURL,
		esvCache: EsvComplianceCache = EsvComplianceCache(),
		dataLoader: DataLoader? = nil
	) {
		self.baseURL = baseURL
		self.esvCache = esvCache
		if let dataLoader {
			self.dataLoader = dataLoader
		} else {
			let config = URLSessionConfiguration.ephemeral
			config.urlCache = nil
			config.httpCookieStorage = nil
			config.requestCachePolicy = .reloadIgnoringLocalCacheData
			config.timeoutIntervalForRequest = 12
			config.timeoutIntervalForResource = 20
			let session = URLSession(configuration: config)
			let redirectDelegate = SameOriginRedirectDelegate()
			let maxBytes = Self.maxResponseBytes
			self.dataLoader = { url in
				let (bytes, response) = try await session.bytes(from: url, delegate: redirectDelegate)
				if let http = response as? HTTPURLResponse, http.expectedContentLength > Int64(maxBytes) {
					throw LogosAPIError.decodingFailed
				}
				var data = Data()
				if response.expectedContentLength > 0 {
					data.reserveCapacity(min(Int(response.expectedContentLength), maxBytes))
				}
				for try await byte in bytes {
					if data.count >= maxBytes {
						throw LogosAPIError.decodingFailed
					}
					data.append(byte)
				}
				return (data, response)
			}
		}
	}

	public func setBaseURL(_ newBaseURL: URL) {
		guard newBaseURL != baseURL else { return }
		baseURL = newBaseURL
		audioMetaCache.removeAll()
		audioMetaOrder.removeAll()
	}

	public func currentBaseURL() -> URL {
		baseURL
	}

	public func fetchEsvChapter(book: BookMeta, chapter: Int) async throws -> [VerseEntry] {
		guard let canonical = CanonCatalog.book(usfm: book.usfm), chapter >= 1 else {
			throw LogosAPIError.invalidURL
		}
		if let cached = await esvCache.get(usfm: canonical.usfm, chapter: chapter) {
			return cached
		}
		let url = try endpointURL(path: "/api/esv/\(canonical.usfm)/\(chapter)")
		let data = try await getData(from: url)
		guard let decoded = try? JSONDecoder().decode(ChapterTextResponse.self, from: data) else {
			throw LogosAPIError.decodingFailed
		}
		await esvCache.set(book: canonical, chapter: chapter, verses: decoded.verses)
		return decoded.verses
	}

	public func fetchAudioTracks(
		usfm rawUsfm: String,
		chapter: Int,
		language: TranslationLanguage
	) async throws -> [AudioTrackOption] {
		guard let canonical = CanonCatalog.book(usfm: rawUsfm), chapter >= 1 else {
			throw LogosAPIError.invalidURL
		}
		let usfm = canonical.usfm
		let cacheKey = "\(usfm):\(chapter):\(language.rawValue)"
		if let cached = audioMetaCache[cacheKey] {
			audioMetaOrder.removeAll { $0 == cacheKey }
			audioMetaOrder.append(cacheKey)
			return cached
		}

		let url = try endpointURL(
			path: "/api/audio/\(usfm)/\(chapter)",
			queryItems: [URLQueryItem(name: "lang", value: language.rawValue)]
		)
		let data = try await getData(from: url)
		guard let decoded = try? JSONDecoder().decode(ChapterAudioResponse.self, from: data) else {
			throw LogosAPIError.decodingFailed
		}

		let safeTracks = decoded.tracks.compactMap { track -> AudioTrackOption? in
			guard let resolved = URLSafety.resolveSafeAudioURL(track.url, baseURL: baseURL) else {
				return nil
			}
			return AudioTrackOption(
				id: track.id,
				label: track.label,
				language: track.language,
				url: resolved.absoluteString,
				isAiGenerated: track.isAiGenerated,
				attribution: track.attribution
			)
		}

		audioMetaCache[cacheKey] = safeTracks
		audioMetaOrder.removeAll { $0 == cacheKey }
		audioMetaOrder.append(cacheKey)
		while audioMetaOrder.count > maxAudioMetaEntries {
			let oldest = audioMetaOrder.removeFirst()
			audioMetaCache.removeValue(forKey: oldest)
		}
		return safeTracks
	}

	public func clearCaches() async {
		audioMetaCache.removeAll()
		audioMetaOrder.removeAll()
		await esvCache.clear()
	}

	private func endpointURL(path: String, queryItems: [URLQueryItem] = []) throws -> URL {
		guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
			throw LogosAPIError.invalidURL
		}
		let basePath = components.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
		components.path = basePath.isEmpty ? path : "/\(basePath)\(path)"
		if !queryItems.isEmpty {
			components.queryItems = queryItems
		}
		guard let url = components.url else { throw LogosAPIError.invalidURL }
		return url
	}

	private func getData(from url: URL) async throws -> Data {
		let data: Data
		let response: URLResponse
		do {
			(data, response) = try await dataLoader(url)
		} catch is CancellationError {
			throw CancellationError()
		} catch let apiError as LogosAPIError {
			throw apiError
		} catch {
			throw LogosAPIError.offline
		}
		guard let http = response as? HTTPURLResponse else {
			throw LogosAPIError.decodingFailed
		}
		switch http.statusCode {
		case 200...299:
			guard data.count <= Self.maxResponseBytes else {
				throw LogosAPIError.decodingFailed
			}
			return data
		case 404:
			throw LogosAPIError.notFound
		case 429:
			throw LogosAPIError.rateLimited
		case 503:
			throw LogosAPIError.unconfigured
		default:
			throw LogosAPIError.httpError(http.statusCode)
		}
	}
}

private final class SameOriginRedirectDelegate: NSObject, URLSessionTaskDelegate, Sendable {
	func urlSession(
		_ session: URLSession,
		task: URLSessionTask,
		willPerformHTTPRedirection response: HTTPURLResponse,
		newRequest request: URLRequest,
		completionHandler: @escaping @Sendable (URLRequest?) -> Void
	) {
		guard let original = task.originalRequest?.url,
			let target = request.url,
			original.scheme?.lowercased() == target.scheme?.lowercased(),
			original.host?.lowercased() == target.host?.lowercased(),
			original.port == target.port
		else {
			completionHandler(nil)
			return
		}
		completionHandler(request)
	}
}
