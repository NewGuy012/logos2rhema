import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
	clampChapter,
	formatPassageHash,
	getBookByUsfm,
	resolveBookChapter,
} from "../../shared/books";
import { preferredScrollBehavior } from "../lib/scroll";
import { parseStoredVerse } from "../lib/storage";

export type AppRoute =
	| { view: "home" }
	| { view: "memorize" }
	| { view: "reader"; bookNumber: number; chapter: number; verse?: number };

export function getNormalizedHash(): string {
	if (typeof window === "undefined") return "";
	return window.location.hash.replace(/^#\/?/, "").trim();
}

export function parseLocationHash(): AppRoute {
	const hash = getNormalizedHash();
	if (!hash) return { view: "home" };
	if (hash.toLowerCase() === "memorize") return { view: "memorize" };
	const match = hash.match(/^([A-Za-z0-9]+)\/(\d+)(?:\/(\d+))?$/);
	if (!match) return { view: "home" };
	const book = getBookByUsfm(match[1]);
	const chapter = Number.parseInt(match[2], 10);
	const verse = match[3] ? Number.parseInt(match[3], 10) : undefined;
	if (!book || !Number.isSafeInteger(chapter)) return { view: "home" };
	return {
		view: "reader",
		bookNumber: book.number,
		chapter: clampChapter(book, chapter),
		verse: verse !== undefined ? parseStoredVerse(verse) : undefined,
	};
}

export function useAppRouter(initialBookNumber: number, initialChapter: number) {
	const initialRoute = useMemo(() => parseLocationHash(), []);
	const [route, setRoute] = useState<AppRoute>(initialRoute);
	const lastRouteHashRef = useRef(getNormalizedHash());

	const activeBookNumber = route.view === "reader" ? route.bookNumber : initialBookNumber;
	const activeChapter = route.view === "reader" ? route.chapter : initialChapter;

	const pushRouteHash = useCallback((targetHash: string) => {
		lastRouteHashRef.current = targetHash.replace(/^#\/?/, "");
		if (
			window.location.hash !== targetHash &&
			(targetHash !== "#/" || window.location.hash !== "")
		) {
			window.history.pushState(null, "", targetHash);
		}
	}, []);

	const applyReaderRoute = useCallback((bookNumber: number, chapter: number, verse?: number) => {
		setRoute({ view: "reader", bookNumber, chapter, verse });
		if (!verse) {
			window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
		}
	}, []);

	useEffect(() => {
		const syncFromLocation = () => {
			const nextHash = getNormalizedHash();
			if (nextHash === lastRouteHashRef.current) return;
			lastRouteHashRef.current = nextHash;
			const next = parseLocationHash();
			if (next.view === "home") {
				setRoute({ view: "home" });
				return;
			}
			if (next.view === "memorize") {
				setRoute({ view: "memorize" });
				window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
				return;
			}
			applyReaderRoute(next.bookNumber, next.chapter, next.verse);
		};
		window.addEventListener("hashchange", syncFromLocation);
		window.addEventListener("popstate", syncFromLocation);
		return () => {
			window.removeEventListener("hashchange", syncFromLocation);
			window.removeEventListener("popstate", syncFromLocation);
		};
	}, [applyReaderRoute]);

	const navigateTo = useCallback(
		(targetBook: number, targetChapter: number, verse?: number) => {
			const validVerse = parseStoredVerse(verse);
			const { book, chapter: clampedChapter } = resolveBookChapter(targetBook, targetChapter);
			pushRouteHash(formatPassageHash(book.number, clampedChapter, validVerse));
			applyReaderRoute(book.number, clampedChapter, validVerse);
		},
		[pushRouteHash, applyReaderRoute],
	);

	const goHome = useCallback(() => {
		pushRouteHash("#/");
		setRoute({ view: "home" });
		window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
	}, [pushRouteHash]);

	const openMemorize = useCallback(() => {
		pushRouteHash("#/memorize");
		setRoute({ view: "memorize" });
		window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
	}, [pushRouteHash]);

	return {
		route,
		view: route.view,
		bookNumber: activeBookNumber,
		chapter: activeChapter,
		navigateTo,
		goHome,
		openMemorize,
	};
}
