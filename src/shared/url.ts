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

export function isSafeHttpsUrl(
	rawUrl: string,
	options?: { allowedHostSuffix?: string; forbiddenSubstring?: string },
): boolean {
	if (!rawUrl || hasControlChar(rawUrl)) return false;
	try {
		const parsed = new URL(rawUrl);
		const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
		if (
			parsed.protocol !== "https:" ||
			parsed.username ||
			parsed.password ||
			parsed.port !== "" ||
			!host ||
			!host.includes(".") ||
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
			const rootDomain = options.allowedHostSuffix.toLowerCase().replace(/^\.+|\.+$/g, "");
			if (host !== rootDomain && !host.endsWith(`.${rootDomain}`)) {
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
	if (!url || hasControlChar(url)) return false;
	if (url.startsWith("/")) {
		try {
			const parsed = new URL(url, "https://app.local");
			return parsed.origin === "https://app.local" && parsed.pathname.startsWith("/api/audio/");
		} catch {
			return false;
		}
	}
	return isSafeHttpsUrl(url);
}
