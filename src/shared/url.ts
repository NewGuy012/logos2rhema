const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function hasControlChar(value: string): boolean {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) return true;
	}
	return false;
}

function safeDecodePercent(value: string): string {
	let cur = value;
	for (let pass = 0; pass < 3; pass++) {
		let next: string;
		try {
			next = decodeURIComponent(cur);
		} catch {
			next = cur.replace(/%[0-9a-fA-F]{2}/g, (seq) => {
				try {
					return decodeURIComponent(seq);
				} catch {
					return seq;
				}
			});
		}
		if (next === cur) break;
		cur = next;
	}
	return cur;
}

const MAX_SAFE_URL_LENGTH = 2048;

export function isSafeHttpsUrl(
	rawUrl: string,
	options?: { allowedHostSuffix?: string; forbiddenSubstring?: string },
): boolean {
	if (!rawUrl || rawUrl.length > MAX_SAFE_URL_LENGTH || hasControlChar(rawUrl)) return false;
	try {
		const parsed = new URL(rawUrl);
		const host = parsed.hostname.toLowerCase();
		if (
			parsed.protocol !== "https:" ||
			parsed.username ||
			parsed.password ||
			parsed.port !== "" ||
			!host ||
			!host.includes(".") ||
			host.startsWith(".") ||
			host.endsWith(".") ||
			host.includes("..") ||
			host.includes(":") ||
			host.startsWith("[") ||
			IPV4_RE.test(host) ||
			host === "localhost" ||
			host.endsWith(".localhost") ||
			host.endsWith(".local") ||
			host.endsWith(".localdomain") ||
			host.endsWith(".internal") ||
			host.endsWith(".arpa")
		) {
			return false;
		}
		if (options?.allowedHostSuffix) {
			const suffix = options.allowedHostSuffix.toLowerCase().replace(/\.+$/, "");
			if (suffix.startsWith(".")) {
				if (!host.endsWith(suffix) || host.length <= suffix.length) return false;
			} else if (host !== suffix && !host.endsWith(`.${suffix}`)) {
				return false;
			}
		}
		if (options?.forbiddenSubstring) {
			const needle = options.forbiddenSubstring.toLowerCase();
			const encodedNeedle = encodeURIComponent(options.forbiddenSubstring).toLowerCase();
			const baseUrls = [rawUrl, parsed.href];
			const candidates = [...baseUrls, ...baseUrls.map(safeDecodePercent)];
			if (
				candidates.some((value) => {
					const lower = value.toLowerCase();
					return lower.includes(needle) || lower.includes(encodedNeedle);
				})
			) {
				return false;
			}
		}
		return true;
	} catch {
		return false;
	}
}

export function isSafeAudioSrc(url: string): boolean {
	if (!url || url.length > MAX_SAFE_URL_LENGTH || hasControlChar(url)) return false;
	if (url.startsWith("/")) {
		try {
			const parsed = new URL(url, "https://app.local");
			if (parsed.origin !== "https://app.local") return false;
			if (/%(?:2e|2f|5c)/i.test(parsed.pathname)) return false;
			const decodedPath = safeDecodePercent(parsed.pathname);
			if (decodedPath.includes("..") || decodedPath.includes("\\")) return false;
			return parsed.pathname.startsWith("/api/audio/") && decodedPath.startsWith("/api/audio/");
		} catch {
			return false;
		}
	}
	return isSafeHttpsUrl(url);
}
