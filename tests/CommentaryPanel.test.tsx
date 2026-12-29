import "./dom";

import { afterEach, describe, expect, it, mock } from "bun:test";

import { act, type ComponentProps, useState } from "react";

import { CommentaryPanel } from "../src/react-app/components/CommentaryPanel";
import { StudyRightRail } from "../src/react-app/components/StudyRightRail";
import type { PanelPosition, PanelSize } from "../src/react-app/hooks/useFloatingResizablePanel";
import { analyzeKoreanChapter } from "../src/shared/korean-morphology";
import type { ChapterCommentaryResponse } from "../src/shared/types";
import {
	cleanupDom,
	fireClick,
	fireDrag,
	getButton,
	getByText,
	mockViewportSize,
	noop,
	render,
	setInputValue,
} from "./setup";

describe("CommentaryPanel & StudyRightRail", () => {
	afterEach(cleanupDom);
	const sampleMhData: ChapterCommentaryResponse = {
		bookIntroduction: ["An Exposition of the Gospel of John."],
		introduction: ["Christ's discourse with Nicodemus (v. 1-21)."],
		entries: [
			{
				id: "matthew-henry:JHN:3:1",
				verseStart: 1,
				verseEnd: 21,
				heading: "The New Birth",
				paragraphs: [
					"Paragraph one introducing Nicodemus.",
					"Paragraph two discussing spiritual regeneration.",
					"Paragraph three summarizing verse 16.",
					"Paragraph four hidden until expanded unless matched by keyword salvation.",
				],
			},
			{
				id: "matthew-henry:JHN:3:22",
				verseStart: 22,
				paragraphs: ["John Baptist bears final witness to Christ."],
			},
		],
	};

	const analysis = analyzeKoreanChapter([{ verse: 1, text: "태초에 하나님이" }]);

	function makeRailProps(
		overrides: Partial<ComponentProps<typeof StudyRightRail>> = {},
	): ComponentProps<typeof StudyRightRail> {
		return {
			activeTab: "dictionary",
			onChangeTab: noop,
			onMinimize: noop,
			bookEn: "John",
			bookKo: "요한복음",
			chapter: 3,
			footnotes: analysis.footnotes,
			grammarNotes: analysis.grammarNotes,
			highlightedFootnoteId: null,
			commentarySource: "matthew-henry",
			commentaryData: sampleMhData,
			commentaryLoading: false,
			commentaryError: null,
			maxVerseInChapter: 36,
			selectedVerse: 16,
			onChangeCommentarySource: noop,
			onRetryCommentary: noop,
			onJumpToVerse: noop,
			...overrides,
		};
	}

	function makePanelProps(
		overrides: Partial<ComponentProps<typeof CommentaryPanel>> = {},
	): ComponentProps<typeof CommentaryPanel> {
		return {
			bookEn: "Judges",
			chapter: 1,
			source: "tyndale",
			data: null,
			loading: false,
			error: null,
			selectedVerse: null,
			onChangeSource: noop,
			onRetry: noop,
			onJumpToVerse: noop,
			...overrides,
		};
	}

	function ControlledRail(props: ComponentProps<typeof StudyRightRail>) {
		const [floatingPosition, setFloatingPosition] = useState<PanelPosition | null>(null);
		const [railSize, setRailSize] = useState<PanelSize>({ width: null, height: null });
		return (
			<StudyRightRail
				{...props}
				floatingPosition={floatingPosition}
				onFloatingPositionChange={setFloatingPosition}
				railSize={railSize}
				onRailSizeChange={setRailSize}
			/>
		);
	}

	it("switches StudyRightRail tabs, filters/expands commentary, syncs verses, and drags/snaps cleanly", () => {
		const onChangeTab = mock(() => {});
		const onChangeSource = mock(() => {});
		const onJumpToVerse = mock(() => {});
		const onMinimize = mock(() => {});

		const { container, rerender } = render(
			<ControlledRail {...makeRailProps({ onChangeTab, onMinimize })} />,
		);

		expect(container.querySelector(".panel-title")?.textContent).toBe("Dictionary");
		expect(
			container
				.querySelector('[role="tablist"][aria-label="Study panel"]')
				?.getAttribute("aria-orientation"),
		).toBe("vertical");
		fireClick(getButton(container, "Commentary"));
		expect(onChangeTab).toHaveBeenCalledWith("commentary");

		rerender(
			<ControlledRail
				{...makeRailProps({
					activeTab: "commentary",
					onChangeTab,
					onChangeCommentarySource: onChangeSource,
					onJumpToVerse,
					onMinimize,
				})}
			/>,
		);

		expect(container.querySelector(".panel-title")?.textContent).toBe("Commentary");
		expect(getByText(container, "Public Domain")).toBeDefined();
		expect(
			container.querySelector('[data-commentary-id="matthew-henry:JHN:3:1"]')?.className,
		).toContain("highlighted");
		expect(getButton(container, "v.1–21")).toBeDefined();
		expect(getButton(container, "v.22–36")).toBeDefined();

		// Expand / collapse long note & overview disclosures
		expect(container.textContent).not.toContain("keyword salvation");
		fireClick(getButton(container, "Read full note"));
		expect(container.textContent).toContain("keyword salvation");
		fireClick(getButton(container, "Show less"));
		expect(container.textContent).not.toContain("keyword salvation");
		fireClick(getButton(container, "Chapter Overview"));
		expect(getByText(container, "Christ's discourse with Nicodemus (v. 1-21).")).toBeDefined();
		fireClick(getButton(container, "Book Introduction"));
		expect(getByText(container, "An Exposition of the Gospel of John.")).toBeDefined();

		// Text and verse-number search
		const searchInput = container.querySelector("input[type='search']") as HTMLInputElement;
		setInputValue(searchInput, "salvation");
		expect(container.textContent).toContain("keyword salvation");
		expect(container.querySelector('[data-commentary-id="matthew-henry:JHN:3:22"]')).toBeNull();
		setInputValue(searchInput, "16");
		expect(container.querySelector('[data-commentary-id="matthew-henry:JHN:3:1"]')).not.toBeNull();
		fireClick(getButton(container, "Clear commentary search"));

		fireClick(getButton(container, "v.22–36"));
		expect(onJumpToVerse).toHaveBeenCalledWith(22);
		fireClick(getButton(container, "Tyndale"));
		expect(onChangeSource).toHaveBeenCalledWith("tyndale");
		fireClick(getButton(container, "Minimize commentary"));
		expect(onMinimize).toHaveBeenCalledTimes(1);

		// Drag only via header (not body), snap back, and disabled in sheet variant
		const panel = container.querySelector("#footnotes") as HTMLElement;
		fireDrag(container.querySelector(".right-rail-tabpanel") as Element, [50, 50], [180, 160]);
		expect(panel.className).not.toContain("floating");

		fireDrag(container.querySelector(".dict-panel-header") as Element, [50, 50], [250, 190]);
		expect(panel.className).toContain("floating");
		expect(panel.style.left).toBe("200px");
		expect(panel.style.top).toBe("140px");

		fireClick(getButton(container, "Reset commentary to original position and size"));
		expect(panel.className).not.toContain("floating");

		rerender(<ControlledRail {...makeRailProps({ variant: "sheet", onMinimize })} />);
		fireDrag(container.querySelector(".dict-panel-header") as Element, [50, 50], [220, 170]);
		expect(container.querySelector("#footnotes")?.className).not.toContain("floating");
	});

	it("handles loading, error retry, empty book, and Tyndale CC BY-SA attribution", () => {
		const onRetry = mock(() => {});
		const { container, rerender } = render(
			<CommentaryPanel {...makePanelProps({ loading: true, onRetry })} />,
		);

		expect(getByText(container, "Loading Tyndale notes...")).toBeDefined();
		const licenseLink = container.querySelector(".commentary-attribution a") as HTMLAnchorElement;
		expect(licenseLink.textContent).toBe("CC BY-SA 4.0");
		expect(licenseLink.getAttribute("href")).toBe(
			"https://creativecommons.org/licenses/by-sa/4.0/",
		);

		rerender(
			<CommentaryPanel {...makePanelProps({ error: "Commentary lookup failed", onRetry })} />,
		);
		expect(getByText(container, "Commentary lookup failed")).toBeDefined();
		fireClick(getButton(container, "Try again"));
		expect(onRetry).toHaveBeenCalledTimes(1);

		rerender(<CommentaryPanel {...makePanelProps({ data: { entries: [] }, onRetry })} />);
		expect(
			getByText(container, "No notes available in Tyndale Open Study Notes for Judges 1."),
		).toBeDefined();
	});

	it("resizes StudyRightRail width and height via bottom-left corner mouse drag, keyboard, reset button, and double-click", () => {
		const restoreViewport = mockViewportSize(1440, 900);
		try {
			const { container, rerender } = render(<ControlledRail {...makeRailProps()} />);
			const panel = container.querySelector("#footnotes") as HTMLElement;

			// Dictionary exposes only bottom-left corner resize handle and no reset button initially
			expect(panel.querySelector('[data-resize-handle="bottom-right"]')).toBeNull();
			expect(panel.querySelector(".panel-reset-btn")).toBeNull();
			const cornerHandle = panel.querySelector('[data-resize-handle="bottom-left"]') as HTMLElement;
			expect(cornerHandle.getAttribute("role")).toBe("separator");
			expect(cornerHandle.getAttribute("aria-label")).toBe("Resize dictionary panel");

			// Dragging bottom-left corner down-left widens (230 -> 350) and increases height (320 -> 440)
			fireDrag(cornerHandle, [300, 320], [180, 440]);
			expect(panel.className).not.toContain("floating");
			expect(panel.style.width).toBe("350px");
			expect(panel.style.height).toBe("440px");
			expect(document.body.classList.contains("is-panel-resizing")).toBe(false);
			expect(document.body.style.cursor).toBe("");

			// Single header reset button appears when resized and resets width and height
			fireClick(getButton(panel, "Reset dictionary to original position and size"));
			expect(panel.style.width).toBe("");
			expect(panel.style.height).toBe("");
			expect(panel.querySelector(".panel-reset-btn")).toBeNull();

			// Dragging bottom-left corner up-right clamps to minWidth (200px) and minHeight (280px)
			fireDrag(cornerHandle, [180, 320], [500, 100]);
			expect(panel.style.width).toBe("200px");
			expect(panel.style.height).toBe("280px");
			expect(panel.className).toContain("has-custom-height");

			// Keyboard ArrowLeft widens, ArrowDown heightens, Enter resets both
			act(() => {
				cornerHandle.dispatchEvent(
					new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
				);
				cornerHandle.dispatchEvent(
					new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
				);
			});
			expect(panel.style.width).toBe("216px");
			expect(panel.style.height).toBe("296px");
			act(() => {
				cornerHandle.dispatchEvent(
					new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
				);
			});
			expect(panel.style.width).toBe("");
			expect(panel.style.height).toBe("");

			// Switching to Commentary updates labels while preserving resized dimensions
			fireDrag(cornerHandle, [300, 320], [210, 410]);
			expect(panel.style.width).toBe("320px");
			expect(panel.style.height).toBe("410px");
			rerender(<ControlledRail {...makeRailProps({ activeTab: "commentary" })} />);
			expect(cornerHandle.getAttribute("aria-label")).toBe("Resize commentary panel");
			expect(getButton(panel, "Reset commentary to original position and size")).toBeDefined();
			expect(panel.style.width).toBe("320px");
			expect(panel.style.height).toBe("410px");

			// Floating panel keeps single reset button, keeps bottom-left corner handle, and anchors right boundary
			fireDrag(panel.querySelector(".dict-panel-header") as Element, [50, 50], [450, 170]);
			expect(panel.className).toContain("floating");
			expect(panel.style.left).toBe("400px");
			expect(panel.style.width).toBe("320px");
			expect(panel.style.height).toBe("410px");
			expect(panel.querySelectorAll(".panel-reset-btn")).toHaveLength(1);
			expect(getButton(panel, "Reset commentary to original position and size")).toBeDefined();

			const floatingCorner = panel.querySelector(
				'[data-resize-handle="bottom-left"]',
			) as HTMLElement;
			expect(floatingCorner).not.toBeNull();
			expect(panel.querySelector('[data-resize-handle="bottom-right"]')).toBeNull();

			// Drag bottom-left corner down-left by (-80, +60) -> width 320 -> 400, height 410 -> 470, left 400 -> 320
			fireDrag(floatingCorner, [400, 580], [320, 640]);
			expect(panel.style.width).toBe("400px");
			expect(panel.style.height).toBe("470px");
			expect(panel.style.left).toBe("320px");

			// Double-click resets width and height while keeping floating position
			act(() => {
				floatingCorner.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
			});
			expect(panel.style.width).toBe("");
			expect(panel.style.height).toBe("");
			expect(panel.className).toContain("floating");

			// Single reset button resets both position and size at once
			fireDrag(floatingCorner, [400, 320], [340, 380]);
			expect(panel.style.width).toBe("290px");
			expect(panel.style.height).toBe("380px");
			fireClick(getButton(panel, "Reset commentary to original position and size"));
			expect(panel.className).not.toContain("floating");
			expect(panel.style.width).toBe("");
			expect(panel.style.height).toBe("");

			// Becoming disabled mid-drag (switching to sheet variant) cleans up body cursor/class
			const midDragHandle = panel.querySelector(
				'[data-resize-handle="bottom-left"]',
			) as HTMLElement;
			const Ev =
				typeof window.PointerEvent === "function" ? window.PointerEvent : window.MouseEvent;
			act(() => {
				midDragHandle.dispatchEvent(
					new Ev("pointerdown", {
						bubbles: true,
						button: 0,
						clientX: 400,
						clientY: 320,
					}),
				);
				window.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 350, clientY: 360 }));
			});
			expect(document.body.classList.contains("is-panel-resizing")).toBe(true);
			expect(document.body.style.cursor).toBe("nesw-resize");

			// Sheet variant disables resizing completely
			rerender(<ControlledRail {...makeRailProps({ variant: "sheet" })} />);
			expect(document.body.classList.contains("is-panel-resizing")).toBe(false);
			expect(document.body.style.cursor).toBe("");
			expect(container.querySelector("[data-resize-handle]")).toBeNull();
		} finally {
			restoreViewport();
		}
	});
});
