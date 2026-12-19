import { afterEach, beforeEach } from "bun:test";

export function requestUrl(input: RequestInfo | URL): string {
	return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function toError(reason: unknown): Error {
	return reason instanceof Error ? reason : new Error(String(reason));
}

export async function withMockFetch(
	handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
	fn: () => Promise<void> | void,
): Promise<void> {
	const original = globalThis.fetch;
	globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
		Promise.resolve(handler(requestUrl(input), init))) as unknown as typeof fetch;
	try {
		await fn();
	} finally {
		globalThis.fetch = original;
	}
}

function createMemoryStorage(): Storage {
	const store = new Map<string, string>();
	return {
		get length() {
			return store.size;
		},
		clear: () => store.clear(),
		getItem: (k: string) => store.get(k) ?? null,
		key: (i: number) => Array.from(store.keys())[i] ?? null,
		removeItem: (k: string) => {
			store.delete(k);
		},
		setItem: (k: string, v: string) => {
			store.set(k, v);
		},
	};
}

export function abortAwareFetch(
	init: RequestInit | undefined,
	schedule: (finish: () => void) => void,
	makeRes: () => Response | Promise<Response>,
): Promise<Response> {
	const signal = init?.signal ?? undefined;
	return new Promise<Response>((resolve, reject) => {
		if (signal?.aborted) {
			reject(toError(signal.reason ?? new DOMException("Aborted", "AbortError")));
			return;
		}
		const onAbort = () =>
			reject(toError(signal?.reason ?? new DOMException("Aborted", "AbortError")));
		signal?.addEventListener("abort", onAbort, { once: true });
		schedule(() => {
			Promise.resolve(makeRes()).then(
				(res) => {
					signal?.removeEventListener("abort", onAbort);
					if (signal?.aborted) onAbort();
					else resolve(res);
				},
				(err) => {
					signal?.removeEventListener("abort", onAbort);
					reject(toError(err));
				},
			);
		});
	});
}

export function installMockClipboard(): {
	copied: string[];
	restore: () => void;
} {
	const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
	const copied: string[] = [];
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: {
			writeText: (text: string) => {
				copied.push(text);
				return Promise.resolve();
			},
		},
	});
	return {
		copied,
		restore: () => {
			if (original) Object.defineProperty(navigator, "clipboard", original);
			else delete (navigator as { clipboard?: unknown }).clipboard;
		},
	};
}

export function installMemoryStorage(onReset?: () => void): void {
	const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

	beforeEach(() => {
		onReset?.();
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: createMemoryStorage(),
		});
	});

	afterEach(() => {
		onReset?.();
		if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
		else delete (globalThis as { localStorage?: unknown }).localStorage;
	});
}
