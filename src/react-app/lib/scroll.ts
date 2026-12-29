export function preferredScrollBehavior(): ScrollBehavior {
	if (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return "auto";
	}
	return "smooth";
}

/** Scrolls the matching `[attr="value"]` element inside `container` without scrolling the document. */
export function scrollChildIntoContainer(
	container: HTMLElement | null,
	attr: string,
	value: string,
): void {
	if (!container) return;
	const targetEl = Array.from(container.querySelectorAll<HTMLElement>(`[${attr}]`)).find(
		(el) => el.getAttribute(attr) === value,
	);
	if (!targetEl) return;

	const behavior = preferredScrollBehavior();
	const containerRect = container.getBoundingClientRect();
	const targetRect = targetEl.getBoundingClientRect();
	if (containerRect.height > 0) {
		const topOffset = Math.max(12, Math.round(containerRect.height * 0.2));
		const nextTop = container.scrollTop + (targetRect.top - containerRect.top) - topOffset;
		if (typeof container.scrollTo === "function") {
			container.scrollTo({ top: Math.max(0, nextTop), behavior });
		} else {
			container.scrollTop = Math.max(0, nextTop);
		}
	} else if (typeof targetEl.scrollIntoView === "function") {
		targetEl.scrollIntoView({ behavior, block: "nearest" });
	}
}

function getReaderVerticalBounds(): { topInset: number; bottomLimit: number } {
	const viewportHeight = window.innerHeight || 0;
	const topBarBottom = document.querySelector(".top-bar")?.getBoundingClientRect().bottom ?? 56;
	const topInset = Math.max(56, topBarBottom) + 14;
	const dockTop = document.querySelector(".floating-dock")?.getBoundingClientRect().top;
	const bottomLimit =
		dockTop && dockTop > topInset + 80
			? Math.min(viewportHeight - 20, dockTop - 14)
			: viewportHeight - 28;
	return { topInset, bottomLimit };
}

export function scrollToVerse(verseNum: number, mode: "jump" | "follow" = "jump"): void {
	const el = document.getElementById(`verse-${verseNum}`);
	if (!el) return;
	const behavior = preferredScrollBehavior();

	if (
		mode === "follow" &&
		typeof window !== "undefined" &&
		typeof window.scrollTo === "function" &&
		typeof el.getBoundingClientRect === "function"
	) {
		const rect = el.getBoundingClientRect();
		const viewportHeight = window.innerHeight || 0;
		if (rect.height > 0 && viewportHeight > 0) {
			const { topInset, bottomLimit } = getReaderVerticalBounds();
			const usableHeight = Math.max(120, bottomLimit - topInset);
			const bandBottom = topInset + usableHeight * 0.72;
			const fitsComfortably =
				rect.top >= topInset &&
				rect.top <= bandBottom &&
				(rect.bottom <= bottomLimit || rect.top <= topInset + 72);
			if (fitsComfortably) return;

			const desiredTop = topInset + Math.min(44, usableHeight * 0.14);
			const targetScrollY = Math.max(0, window.scrollY + rect.top - desiredTop);
			window.scrollTo({ top: targetScrollY, behavior });
			return;
		}
	}

	if (typeof el.scrollIntoView === "function") {
		el.scrollIntoView({ behavior, block: mode === "follow" ? "nearest" : "start" });
	}
}
