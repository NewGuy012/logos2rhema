import Foundation

public enum URLSafety {
	public static let defaultServerBaseURL = URL(string: "https://logos2rhema.juyoung-m-yoo.workers.dev")!
	private static let maxURLLength = 2048

	public static func hasControlCharacter(_ value: String) -> Bool {
		value.unicodeScalars.contains { $0.value <= 0x1F || $0.value == 0x7F }
	}

	public static func isIPv4Literal(_ host: String) -> Bool {
		let parts = host.split(separator: ".", omittingEmptySubsequences: false)
		guard parts.count == 4 else { return false }
		return parts.allSatisfy { part in
			!part.isEmpty && part.count <= 3 && part.allSatisfy(\.isASCII) && part.allSatisfy(\.isNumber)
		}
	}

	public static func safeDecodePercent(_ value: String) -> String {
		var current = value
		for _ in 0..<3 {
			guard let next = current.removingPercentEncoding, next != current else { break }
			current = next
		}
		return current
	}

	public static func isSafeHTTPSURL(_ rawURL: String, allowedHostSuffix: String? = nil) -> Bool {
		guard !rawURL.isEmpty, rawURL.count <= maxURLLength, !hasControlCharacter(rawURL),
			let components = URLComponents(string: rawURL),
			components.scheme?.lowercased() == "https",
			components.user == nil,
			components.password == nil,
			components.port == nil,
			let rawHost = components.host
		else {
			return false
		}
		let host = rawHost.lowercased()
		guard isPublicHostname(host) else { return false }

		if let rawSuffix = allowedHostSuffix {
			let suffix = rawSuffix.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
			if rawSuffix.hasPrefix(".") {
				let dotted = ".\(suffix)"
				return host.hasSuffix(dotted) && host.count > dotted.count
			}
			return host == suffix || host.hasSuffix(".\(suffix)")
		}
		return true
	}

	public static func validateServerBaseURL(_ raw: String) -> URL? {
		let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
			.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
		guard !trimmed.isEmpty, trimmed.count <= maxURLLength, !hasControlCharacter(trimmed),
			let components = URLComponents(string: trimmed),
			let scheme = components.scheme?.lowercased(),
			components.user == nil,
			components.password == nil,
			let rawHost = components.host
		else {
			return nil
		}
		let host = rawHost.lowercased()
		if scheme == "https" {
			guard isPublicHostname(host), components.port == nil else { return nil }
		} else if scheme == "http" {
			guard host == "127.0.0.1" || host == "localhost" else { return nil }
		} else {
			return nil
		}
		return components.url
	}

	public static func resolveSafeAudioURL(_ rawURL: String, baseURL: URL) -> URL? {
		guard !rawURL.isEmpty, rawURL.count <= maxURLLength, !hasControlCharacter(rawURL) else {
			return nil
		}
		if rawURL.hasPrefix("/") {
			guard !rawURL.hasPrefix("//"),
				let components = URLComponents(string: rawURL),
				components.scheme == nil,
				components.host == nil
			else {
				return nil
			}
			let path = components.percentEncodedPath
			let lowerPath = path.lowercased()
			if lowerPath.contains("%2e") || lowerPath.contains("%2f") || lowerPath.contains("%5c") {
				return nil
			}
			let decodedPath = safeDecodePercent(path)
			guard !decodedPath.contains(".."),
				!decodedPath.contains("\\"),
				path.hasPrefix("/api/audio/"),
				decodedPath.hasPrefix("/api/audio/")
			else {
				return nil
			}
			return components.url(relativeTo: baseURL)?.absoluteURL
		}

		guard isSafeHTTPSURL(rawURL) else { return nil }
		if isSafeHTTPSURL(rawURL, allowedHostSuffix: ".esv.org") {
			return URL(string: rawURL)
		}
		if let baseHost = baseURL.host?.lowercased(),
			isSafeHTTPSURL(rawURL, allowedHostSuffix: baseHost)
		{
			return URL(string: rawURL)
		}
		return nil
	}

	public static func webDeepLink(baseURL: URL, usfm: String, chapter: Int, verse: Int? = nil) -> URL? {
		let base = baseURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
		let hash = verse.map { "#/\(usfm)/\(chapter)/\($0)" } ?? "#/\(usfm)/\(chapter)"
		return URL(string: "\(base)/\(hash)")
	}

	private static func isPublicHostname(_ host: String) -> Bool {
		!host.isEmpty
			&& host.contains(".")
			&& !host.hasPrefix(".")
			&& !host.hasSuffix(".")
			&& !host.contains("..")
			&& !host.contains(":")
			&& !host.hasPrefix("[")
			&& !isIPv4Literal(host)
			&& host != "localhost"
			&& !host.hasSuffix(".localhost")
			&& !host.hasSuffix(".local")
			&& !host.hasSuffix(".localdomain")
			&& !host.hasSuffix(".internal")
			&& !host.hasSuffix(".arpa")
	}
}
