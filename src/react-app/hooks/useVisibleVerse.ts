import { useEffect, useRef, useState } from "react";

interface UseVisibleVerseOptions {
	enabled: boolean;
	verseNumbers: readonly number[];
	resetKey: string;
}

/** Tracks the Bible verse resting in the upper-middle viewport band. */
export function useVisibleVerse({ enabled, verseNumbers, resetKey }: UseVisibleVerseOptions) {
	const [visibleVerse, setVisibleVerse] = useState<number>(1);
	const intersectingRef = useRef<Set<number>>(new Set());
	const verseNumbersRef = useRef(verseNumbers);
	verseNumbersRef.current = verseNumbers;
	const verseKey = verseNumbers.join(",");
	const firstVerseRef = useRef(verseNumbers[0] ?? 1);
	firstVerseRef.current = verseNumbers[0] ?? 1;

	useEffect(() => {
		setVisibleVerse(firstVerseRef.current);
		intersectingRef.current.clear();
	}, [resetKey]);

	useEffect(() => {
		const nums = verseNumbersRef.current;
		if (!enabled || !verseKey || nums.length === 0) return;
		if (typeof document === "undefined" || typeof window === "undefined") return;
		const intersecting = intersectingRef.current;

		const pickClosestVerse = () => {
			if (window.scrollY <= 36) {
				setVisibleVerse(verseNumbersRef.current[0] ?? 1);
				return;
			}

			const focalY = window.innerHeight * 0.28;
			const candidates =
				intersectingRef.current.size > 0 ? [...intersectingRef.current] : verseNumbersRef.current;

			let bestVerse = candidates[0] ?? 1;
			let bestDistance = Number.POSITIVE_INFINITY;

			for (const verseNum of candidates) {
				const el = document.getElementById(`verse-${verseNum}`);
				if (!el) continue;
				const rect = el.getBoundingClientRect();
				const center = rect.top + Math.min(rect.height, 140) * 0.35;
				const distance = Math.abs(center - focalY);
				if (distance < bestDistance) {
					bestDistance = distance;
					bestVerse = verseNum;
				}
			}

			setVisibleVerse(bestVerse);
		};

		let observer: IntersectionObserver | null = null;
		if (typeof IntersectionObserver !== "undefined") {
			observer = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						const rawId = entry.target.id;
						const verseNum = Number.parseInt(rawId.replace("verse-", ""), 10);
						if (Number.isNaN(verseNum)) continue;
						if (entry.isIntersecting) {
							intersectingRef.current.add(verseNum);
						} else {
							intersectingRef.current.delete(verseNum);
						}
					}
					pickClosestVerse();
				},
				{
					rootMargin: "-14% 0px -62% 0px",
					threshold: [0, 0.25, 0.6],
				},
			);

			for (const verseNum of nums) {
				const el = document.getElementById(`verse-${verseNum}`);
				if (el) observer.observe(el);
			}
		}

		const handleScroll = () => {
			if (window.scrollY <= 36) {
				setVisibleVerse(verseNumbersRef.current[0] ?? 1);
			}
		};
		window.addEventListener("scroll", handleScroll, { passive: true });

		return () => {
			observer?.disconnect();
			intersecting.clear();
			window.removeEventListener("scroll", handleScroll);
		};
	}, [enabled, verseKey]);

	return { visibleVerse };
}
