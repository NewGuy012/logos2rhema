import "./dom";

import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";

import { WordPopoverProvider } from "../src/react-app/components/KoreanToken";
import { PreferencesProvider } from "../src/react-app/context/PreferencesContext";
import { UserLibraryProvider } from "../src/react-app/context/UserLibraryContext";
import type { AudioTimeStore } from "../src/react-app/lib/audio";
import { clearLoaderCaches } from "../src/react-app/lib/bible-loader";
import {
	SUPERTONIC_TRACK_ATTRIBUTION,
	SUPERTONIC_TRACK_ID,
	SUPERTONIC_TRACK_LABEL,
} from "../src/shared/audio-timings";
import { clearPendingAnimationFrames } from "./dom";
import {
	abortAwareFetch,
	installMockClipboard as rawInstallMockClipboard,
	withMockFetch,
} from "./helpers";

// Load react-dom/client after ./dom installs global document/window (CJS static imports link before ESM bodies).
const { createRoot } = await import("react-dom/client");

const activeRoots = new Set<{ root: Root; container: HTMLElement }>();
const cleanupTasks = new Set<() => void>();

function trackRestore(restore: () => void): () => void {
	const wrapped = () => {
		if (!cleanupTasks.delete(wrapped)) return;
		restore();
	};
	cleanupTasks.add(wrapped);
	return wrapped;
}

export function cleanupDom(): void {
	clearPendingAnimationFrames();
	act(() => {
		for (const entry of activeRoots) {
			entry.root.unmount();
			entry.container.remove();
		}
		activeRoots.clear();
	});
	for (const fn of [...cleanupTasks]) {
		cleanupTasks.delete(fn);
		fn();
	}
	window.getSelection()?.removeAllRanges();
	window.location.hash = "";
	document.documentElement.removeAttribute("data-theme");
	document.body.className = "";
	document.body.style.cursor = "";
	localStorage.clear();
	clearLoaderCaches();
}

export function render(ui: ReactNode) {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	const entry = { root, container };
	activeRoots.add(entry);

	act(() => {
		root.render(ui);
	});

	return {
		container,
		rerender: (nextUi: ReactNode) => {
			act(() => {
				root.render(nextUi);
			});
		},
		unmount: () => {
			if (!activeRoots.delete(entry)) return;
			act(() => {
				root.unmount();
			});
			container.remove();
		},
	};
}

export function renderWithProviders(ui: ReactNode) {
	const wrap = (node: ReactNode) =>
		createElement(
			PreferencesProvider,
			null,
			createElement(UserLibraryProvider, null, createElement(WordPopoverProvider, null, node)),
		);
	const rendered = render(wrap(ui));
	return {
		...rendered,
		rerender: (nextUi: ReactNode) => rendered.rerender(wrap(nextUi)),
	};
}

export function makeMockTimeStore(currentTime = 0, duration = 120): AudioTimeStore {
	const snap = { currentTime, duration };
	return {
		subscribe: () => noop,
		getSnapshot: () => snap,
	};
}

export function mockScrollIntoView(capture: (el: HTMLElement) => string | undefined): {
	ids: string[];
	restore: () => void;
} {
	const ids: string[] = [];
	const orig = window.HTMLElement.prototype.scrollIntoView;
	window.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
		const id = capture(this);
		if (id) ids.push(id);
	};
	const restore = trackRestore(() => {
		window.HTMLElement.prototype.scrollIntoView = orig;
	});
	return { ids, restore };
}

export function mockViewportSize(width: number, height: number): () => void {
	const origWidth = window.innerWidth;
	const origHeight = window.innerHeight;
	Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
	Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
	return trackRestore(() => {
		Object.defineProperty(window, "innerWidth", { value: origWidth, configurable: true });
		Object.defineProperty(window, "innerHeight", { value: origHeight, configurable: true });
	});
}

export function renderHook<T, P = void>(
	useHook: (props: P) => T,
	initialProps?: P,
): { result: { current: T }; rerender: (nextProps: P) => void } {
	const result = { current: undefined as T };
	function Harness({ hookProps }: { hookProps: P }) {
		result.current = useHook(hookProps);
		return null;
	}
	const rendered = render(createElement(Harness, { hookProps: initialProps as P }));
	return {
		result,
		rerender: (nextProps: P) => rendered.rerender(createElement(Harness, { hookProps: nextProps })),
	};
}

export const noop = () => {};

export function makeBookResponse(
	translationId: string,
	bookNumber: number,
	usfm: string,
	chapters: Record<string, Array<{ verse: number; text: string }>>,
) {
	return Response.json({ translationId, bookNumber, usfm, chapters });
}

export function makeChapterResponse(
	translationId: string,
	bookNumber: number,
	usfm: string,
	chapter: number,
	verses: Array<{ verse: number; text: string; heading?: string }>,
) {
	return Response.json({ translationId, bookNumber, usfm, chapter, verses });
}

export function makeFallbackKrvBook(
	usfm: string,
	bookNumber = 1,
	overrides?: Record<string, Array<{ verse: number; text: string }>>,
) {
	const fallbackVerses = Array.from({ length: 176 }, (_, idx) => ({
		verse: idx + 1,
		text: `한국어 말씀 ${usfm} ${idx + 1}`,
	}));
	const chapters = Object.fromEntries(
		Array.from({ length: 150 }, (_, ch) => [String(ch + 1), fallbackVerses]),
	);
	return makeBookResponse("krv", bookNumber, usfm, { ...chapters, ...overrides });
}

export function makeSyntheticEsvResponse(
	url: string,
	textForVerse: (usfm: string, ch: number, verse: number) => string,
) {
	const match = url.match(/\/api\/esv\/([A-Z0-9]+)\/(\d+)\/(\d+)(?:-(\d+))?/);
	const usfm = match?.[1] ?? "GEN";
	const ch = Number.parseInt(match?.[2] ?? "1", 10);
	const start = Number.parseInt(match?.[3] ?? "1", 10);
	const end = Number.parseInt(match?.[4] ?? String(start), 10);
	return makeChapterResponse(
		"esv",
		1,
		usfm,
		ch,
		Array.from({ length: end - start + 1 }, (_, i) => ({
			verse: start + i,
			text: textForVerse(usfm, ch, start + i),
		})),
	);
}

export function createReaderFetchHandler(
	options: {
		lexicon?: Record<string, unknown>;
		esv?: (url: string) => Response | Promise<Response>;
		krv?: (url: string) => Response | Promise<Response>;
		audio?: (url: string) => Response | Promise<Response>;
		timings?: (url: string) => Response | Promise<Response>;
		commentary?: (url: string) => Response | Promise<Response>;
	} = {},
) {
	return (url: string) => {
		if (url.includes("/data/lexicon.json")) return Response.json(options.lexicon ?? {});
		if (url.includes("/data/bibles/krv/") && options.krv) return options.krv(url);
		if (url.startsWith("/api/esv/") && options.esv) return options.esv(url);
		if (url.startsWith("/api/audio/")) {
			return options.audio ? options.audio(url) : Response.json({ tracks: [] });
		}
		if (url.includes("/data/timings/krv-supertonic/") && options.timings) {
			return options.timings(url);
		}
		if (url.startsWith("/api/commentary/")) {
			return options.commentary ? options.commentary(url) : Response.json({ entries: [] });
		}
		return new Response("Not Found", { status: 404 });
	};
}

export async function waitUntil(assertion: () => void, timeoutMs = 1500): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let lastError: unknown;
	while (Date.now() < deadline) {
		try {
			assertion();
			return;
		} catch (err) {
			lastError = err;
			await act(async () => {
				await new Promise((r) => setTimeout(r, 8));
			});
		}
	}
	throw lastError;
}

export function mockMatchMedia(matches = true): () => void {
	const original = window.matchMedia;
	window.matchMedia = (query: string) => ({
		matches: matches && query.includes("min-width: 1024px"),
		media: query,
		onchange: null,
		addListener: noop,
		removeListener: noop,
		addEventListener: noop,
		removeEventListener: noop,
		dispatchEvent: () => false,
	});
	return trackRestore(() => {
		window.matchMedia = original;
	});
}

interface MockAudioInstance {
	preload: string;
	src: string;
	duration: number;
	readyState: number;
	paused: boolean;
	playbackRate: number;
	defaultPlaybackRate: number;
	preservesPitch: boolean;
	error: { code: number; message?: string } | null;
	currentTime: number;
	playCalls: number;
	loadCalls: number;
	emit(type: string): void;
}

export function installMockAudio(options?: {
	readyState?: number;
	initialTime?: number;
	emitTimeUpdateOnPlay?: boolean;
}) {
	const original = globalThis.Audio;
	const instances: MockAudioInstance[] = [];

	class MockAudio implements MockAudioInstance {
		preload = "metadata";
		src = "";
		duration = 120;
		readyState = options?.readyState ?? 4;
		paused = true;
		playbackRate = 1;
		defaultPlaybackRate = 1;
		preservesPitch = true;
		error: { code: number; message?: string } | null = null;
		currentTime = options?.initialTime ?? 0;
		playCalls = 0;
		loadCalls = 0;
		private listeners = new Map<string, Set<() => void>>();

		constructor() {
			instances.push(this);
		}
		emit(type: string) {
			for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
		}
		load() {
			this.loadCalls++;
			this.error = null;
		}
		getAttribute(name: string) {
			return name === "src" ? this.src || null : null;
		}
		removeAttribute(name: string) {
			if (name === "src") this.src = "";
		}
		addEventListener(type: string, fn: () => void) {
			let set = this.listeners.get(type);
			if (!set) {
				set = new Set();
				this.listeners.set(type, set);
			}
			set.add(fn);
		}
		removeEventListener(type: string, fn: () => void) {
			this.listeners.get(type)?.delete(fn);
		}
		pause() {
			this.paused = true;
			this.emit("pause");
		}
		play() {
			this.playCalls++;
			this.paused = false;
			this.emit("play");
			if (options?.emitTimeUpdateOnPlay) this.emit("timeupdate");
			return Promise.resolve();
		}
	}

	globalThis.Audio = MockAudio as unknown as typeof Audio;
	const latest = () => instances[instances.length - 1];
	return {
		instances,
		latest,
		getCurrentTime: () => latest()?.currentTime ?? 0,
		emit: (type: string) => latest()?.emit(type),
		restore: trackRestore(() => {
			globalThis.Audio = original;
		}),
	};
}

export function setupMockKoreanSpeech(options?: { autoComplete?: boolean }) {
	const autoComplete = options?.autoComplete ?? true;
	const spoken: Array<{ text: string; lang: string; rate: number }> = [];
	const origSynth = Object.getOwnPropertyDescriptor(window, "speechSynthesis");
	const origUtterance = Object.getOwnPropertyDescriptor(window, "SpeechSynthesisUtterance");
	let lastUtterance: MockUtterance | null = null;

	class MockUtterance {
		text: string;
		lang = "";
		rate = 1;
		voice: unknown = null;
		onstart: (() => void) | null = null;
		onend: (() => void) | null = null;
		onerror: ((e: { error: string }) => void) | null = null;
		constructor(text: string) {
			this.text = text;
		}
	}

	Object.defineProperty(window, "SpeechSynthesisUtterance", {
		configurable: true,
		value: MockUtterance,
	});
	Object.defineProperty(window, "speechSynthesis", {
		configurable: true,
		value: {
			cancel: noop,
			getVoices: () => (autoComplete ? [{ lang: "ko-KR", localService: true, name: "Yuna" }] : []),
			speak: (u: MockUtterance) => {
				lastUtterance = u;
				spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
				if (autoComplete) {
					u.onstart?.();
					u.onend?.();
				}
			},
		},
	});

	return {
		spoken,
		getLastUtterance: () => lastUtterance,
		restore: trackRestore(() => {
			if (origSynth) Object.defineProperty(window, "speechSynthesis", origSynth);
			else delete (window as { speechSynthesis?: unknown }).speechSynthesis;
			if (origUtterance) Object.defineProperty(window, "SpeechSynthesisUtterance", origUtterance);
			else delete (window as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
		}),
	};
}

export function selectTextRange(node: Node, start: number, end: number) {
	const range = document.createRange();
	range.setStart(node, start);
	range.setEnd(node, end);
	const sel = window.getSelection();
	sel?.removeAllRanges();
	sel?.addRange(range);
	return sel;
}

export function getByText(root: ParentNode, pattern: string | RegExp): HTMLElement {
	const matches = Array.from(root.querySelectorAll<HTMLElement>("*")).filter((el) => {
		const text = el.textContent ?? "";
		return typeof pattern === "string" ? text.includes(pattern) : pattern.test(text);
	});
	const leaf = matches.findLast((el) => el.children.length === 0) ?? matches[matches.length - 1];
	if (!leaf) throw new Error(`Unable to find text: ${pattern}`);
	return leaf;
}

export function getButton(root: ParentNode, labelOrText: string | RegExp): HTMLButtonElement {
	const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
	const match = buttons.find((btn) => {
		const target = `${btn.getAttribute("aria-label") ?? ""} ${btn.textContent ?? ""}`;
		return typeof labelOrText === "string"
			? target.includes(labelOrText)
			: labelOrText.test(target);
	});
	if (!match) throw new Error(`Unable to find button: ${labelOrText}`);
	return match;
}

export function fireClick(el: Element): void {
	act(() => {
		el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
	});
}

export function fireHover(el: Element, enter: boolean): void {
	act(() => {
		el.dispatchEvent(
			new window.MouseEvent(enter ? "mouseover" : "mouseout", { bubbles: true, cancelable: true }),
		);
	});
}

export function setInputValue(input: HTMLInputElement, value: string): void {
	act(() => {
		const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
		setter?.call(input, value);
		input.dispatchEvent(new window.Event("input", { bubbles: true }));
	});
}

export function submitForm(form: HTMLFormElement): void {
	act(() => {
		form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
	});
}

export function fireDrag(el: Element, from: [number, number], to: [number, number]): void {
	const EventCtor =
		typeof window.PointerEvent === "function" ? window.PointerEvent : window.MouseEvent;
	act(() => {
		el.dispatchEvent(
			new EventCtor("pointerdown", {
				bubbles: true,
				button: 0,
				clientX: from[0],
				clientY: from[1],
			}),
		);
		window.dispatchEvent(
			new EventCtor("pointermove", { bubbles: true, clientX: to[0], clientY: to[1] }),
		);
		window.dispatchEvent(new EventCtor("pointerup", { bubbles: true }));
	});
}

export function installMockClipboard(): { copied: string[]; restore: () => void } {
	const handle = rawInstallMockClipboard();
	return { copied: handle.copied, restore: trackRestore(handle.restore) };
}

export { abortAwareFetch, withMockFetch };

export function makeSupertonicTrack(url: string, verseTimings?: Record<number, number>) {
	return {
		id: SUPERTONIC_TRACK_ID,
		label: SUPERTONIC_TRACK_LABEL,
		language: "ko" as const,
		url,
		isAiGenerated: true as const,
		attribution: SUPERTONIC_TRACK_ATTRIBUTION,
		...(verseTimings ? { verseTimings } : {}),
	};
}
