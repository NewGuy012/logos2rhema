import Foundation

public enum URLSafety {
	public static let defaultServerBaseURL = URL(string: "https://logos2rhema.juyoung-m-yoo.workers.dev")!
	private static let maxURLLength = 2048

	public static func validateServerBaseURL(_ raw: String) -> URL? {
		let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
			.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
		guard !trimmed.isEmpty, trimmed.count <= maxURLLength, !hasControlCharacter(trimmed),
			let components = URLComponents(string: trimmed),
			let scheme = components.scheme?.lowercased(),
			components.user == nil,
			components.password == nil,
			components.query == nil,
			components.fragment == nil,
			!hasPathTraversal(components.percentEncodedPath),
			let rawHost = components.host
		else {
			return nil
		}
		let host = rawHost.lowercased()
		if scheme == "https" {
			guard isPublicHostname(host), components.port == nil else { return nil }
		} else if scheme == "http" {
			guard isLocalDevHost(host), isValidOptionalPort(components.port) else { return nil }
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
				components.host == nil,
				components.user == nil,
				components.password == nil
			else {
				return nil
			}
			let path = components.percentEncodedPath
			guard !hasPathTraversal(path),
				path.hasPrefix("/api/audio/"),
				safeDecodePercent(path).hasPrefix("/api/audio/")
			else {
				return nil
			}
			return components.url(relativeTo: baseURL)?.absoluteURL
		}

		guard let host = safeHTTPSHost(rawURL) else { return nil }
		if hostMatches(host, allowedSuffix: ".esv.org") {
			return URL(string: rawURL)
		}
		if let baseHost = baseURL.host?.lowercased(),
			isPublicHostname(baseHost),
			hostMatches(host, allowedSuffix: baseHost)
		{
			return URL(string: rawURL)
		}
		return nil
	}

	public static func isSafeAudioPlaybackURL(_ url: URL) -> Bool {
		let raw = url.absoluteString
		guard !raw.isEmpty, raw.count <= maxURLLength, !hasControlCharacter(raw),
			let components = URLComponents(string: raw),
			let scheme = components.scheme?.lowercased(),
			components.user == nil,
			components.password == nil,
			let rawHost = components.host
		else {
			return false
		}
		let host = rawHost.lowercased()
		if scheme == "https" {
			return isPublicHostname(host) && components.port == nil
		}
		if scheme == "http" {
			return isLocalDevHost(host) && isValidOptionalPort(components.port)
		}
		return false
	}

	public static func webDeepLink(baseURL: URL, usfm: String, chapter: Int, verse: Int? = nil) -> URL? {
		guard let book = CanonCatalog.book(usfm: usfm),
			chapter >= 1,
			verse.map({ $0 >= 1 }) ?? true
		else {
			return nil
		}
		let base = baseURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
		let hash = verse.map { "#/\(book.usfm)/\(chapter)/\($0)" } ?? "#/\(book.usfm)/\(chapter)"
		return URL(string: "\(base)/\(hash)")
	}

	private static func hasControlCharacter(_ value: String) -> Bool {
		value.unicodeScalars.contains { $0.value <= 0x1F || (0x7F...0x9F).contains($0.value) }
	}

	private static func safeDecodePercent(_ value: String) -> String {
		var current = value
		for _ in 0..<3 {
			guard let next = current.removingPercentEncoding, next != current else { break }
			current = next
		}
		return current
	}

	private static func hasPathTraversal(_ encodedPath: String) -> Bool {
		let lower = encodedPath.lowercased()
		if lower.contains("%2e") || lower.contains("%2f") || lower.contains("%5c") {
			return true
		}
		let decoded = safeDecodePercent(encodedPath)
		return decoded.contains("..") || decoded.contains("\\")
	}

	private static func safeHTTPSHost(_ rawURL: String) -> String? {
		guard let components = URLComponents(string: rawURL),
			components.scheme?.lowercased() == "https",
			components.user == nil,
			components.password == nil,
			components.port == nil,
			let rawHost = components.host
		else {
			return nil
		}
		let host = rawHost.lowercased()
		return isPublicHostname(host) ? host : nil
	}

	private static func hostMatches(_ host: String, allowedSuffix rawSuffix: String) -> Bool {
		let suffix = rawSuffix.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
		guard !suffix.isEmpty else { return false }
		if rawSuffix.hasPrefix(".") {
			let dotted = ".\(suffix)"
			return host.hasSuffix(dotted) && host.count > dotted.count
		}
		return host == suffix || host.hasSuffix(".\(suffix)")
	}

	private static func isLocalDevHost(_ host: String) -> Bool {
		host == "127.0.0.1" || host == "localhost"
	}

	private static func isValidOptionalPort(_ port: Int?) -> Bool {
		guard let port else { return true }
		return (1...65535).contains(port)
	}

	private static func isPublicHostname(_ host: String) -> Bool {
		guard !host.isEmpty,
			host.count <= 253,
			!host.hasPrefix("."),
			!host.hasSuffix("."),
			host != "localhost",
			!host.hasSuffix(".localhost"),
			!host.hasSuffix(".local"),
			!host.hasSuffix(".localdomain"),
			!host.hasSuffix(".internal"),
			!host.hasSuffix(".arpa")
		else {
			return false
		}
		let labels = host.split(separator: ".", omittingEmptySubsequences: false)
		guard labels.count >= 2, let tld = labels.last else { return false }

		// Every label must be valid DNS LDH; alphabetic/punycode TLD also blocks all IPv4 notations
		// including shorthand (`127.1`), octal (`0177.0.0.1`), and hex (`0x7f.0.0.1`).
		let allLabelsValid = labels.allSatisfy { label in
			guard !label.isEmpty, label.count <= 63, !label.hasPrefix("-"), !label.hasSuffix("-") else {
				return false
			}
			return label.allSatisfy { ch in
				ch.isASCII && (ch.isLetter || ch.isNumber || ch == "-")
			}
		}
		guard allLabelsValid else { return false }

		let isAlphabeticTLD = tld.count >= 2 && tld.allSatisfy { $0.isASCII && $0.isLetter }
		let isPunycodeTLD = tld.hasPrefix("xn--") && tld.count >= 6
		return isAlphabeticTLD || isPunycodeTLD
	}
}
