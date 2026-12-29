import {
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";

import { DEFAULT_MAX_RAIL_HEIGHT, DEFAULT_MIN_RAIL_WIDTH } from "../lib/preferences";

export interface PanelPosition {
	x: number;
	y: number;
}

export interface PanelSize {
	width: number | null;
	height: number | null;
}

export type ResizeEdge = "left" | "right";

export const VIEWPORT_MARGIN_PX = 8;
const DRAG_THRESHOLD_PX = 4;
const DESKTOP_MAIN_MIN_WIDTH = 430;
const DOCKED_RAIL_VERTICAL_CHROME_PX = 136;
const FALLBACK_PANEL_HEIGHT = 320;
const KEYBOARD_STEP_PX = 16;
const KEYBOARD_STEP_LARGE_PX = 32;
const INTERACTIVE_SELECTOR =
	"button, a, input, select, textarea, label, [role='button'], [role='tab'], [role='switch'], [role='menuitemradio'], [role='separator'], [data-resize-handle]";
const EMPTY_PANEL_SIZE: PanelSize = { width: null, height: null };

function clampDimension(value: number, min: number, max: number): number {
	return Math.round(Math.min(Math.max(min, max), Math.max(min, value)));
}

function getDefaultRailWidth(): number {
	const vpW = typeof window !== "undefined" ? window.innerWidth : 0;
	return vpW > 0 ? clampDimension(vpW * 0.16, 216, 250) : 230;
}

function measurePanelOrigin(
	el: HTMLElement | null,
	existingPos: PanelPosition | null,
): { rect: DOMRect | undefined; left: number; top: number } {
	const rect = el?.getBoundingClientRect();
	const hasMeasuredPos = Boolean(rect && (rect.left !== 0 || rect.top !== 0 || !existingPos));
	return {
		rect,
		left: hasMeasuredPos && rect ? rect.left : (existingPos?.x ?? 0),
		top: hasMeasuredPos && rect ? rect.top : (existingPos?.y ?? 0),
	};
}

function clampPosition(
	x: number,
	y: number,
	panelWidth: number,
	panelHeight: number,
): PanelPosition {
	const vw = typeof window !== "undefined" ? window.innerWidth || 0 : 0;
	const vh = typeof window !== "undefined" ? window.innerHeight || 0 : 0;
	if (vw <= 0 || vh <= 0) {
		return {
			x: Math.round(Math.max(VIEWPORT_MARGIN_PX, x)),
			y: Math.round(Math.max(VIEWPORT_MARGIN_PX, y)),
		};
	}
	const maxX = Math.max(VIEWPORT_MARGIN_PX, vw - panelWidth - VIEWPORT_MARGIN_PX);
	const clampedHeight = Math.min(panelHeight, Math.max(0, vh - VIEWPORT_MARGIN_PX * 2));
	const maxY = Math.max(VIEWPORT_MARGIN_PX, vh - clampedHeight - VIEWPORT_MARGIN_PX);
	return {
		x: Math.round(Math.min(maxX, Math.max(VIEWPORT_MARGIN_PX, x))),
		y: Math.round(Math.min(maxY, Math.max(VIEWPORT_MARGIN_PX, y))),
	};
}

function setBodyResizeState(edge: ResizeEdge | null): void {
	if (typeof document === "undefined") return;
	if (edge) {
		document.body.classList.add("is-panel-resizing");
		document.body.style.cursor = edge === "right" ? "nwse-resize" : "nesw-resize";
	} else {
		document.body.classList.remove("is-panel-resizing");
		document.body.style.cursor = "";
	}
}

function attachWindowPointerDrag(
	cleanupRef: { current: (() => void) | null },
	onMove: (e: PointerEvent) => void,
	onEnd: () => void,
): void {
	cleanupRef.current?.();
	const cleanup = () => {
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", cleanup);
		window.removeEventListener("pointercancel", cleanup);
		window.removeEventListener("blur", cleanup);
		if (cleanupRef.current === cleanup) cleanupRef.current = null;
		onEnd();
	};
	cleanupRef.current = cleanup;
	window.addEventListener("pointermove", onMove);
	window.addEventListener("pointerup", cleanup);
	window.addEventListener("pointercancel", cleanup);
	window.addEventListener("blur", cleanup);
}

interface UseFloatingResizablePanelOptions {
	enabled: boolean;
	edge: ResizeEdge;
	workspaceRef?: RefObject<HTMLElement | null>;
	position: PanelPosition | null;
	onPositionChange?: (pos: PanelPosition | null) => void;
	size: PanelSize;
	onSizeChange?: (size: PanelSize) => void;
	isActive?: boolean;
	onActivate?: () => void;
	ignoreSelector?: string;
	minWidth?: number;
	maxWidth: number;
	minHeight: number;
}

/** Unified controlled hook for floating drag and corner resize via Pointer Events + rAF DOM updates. */
export function useFloatingResizablePanel<T extends HTMLElement>({
	enabled,
	edge,
	workspaceRef,
	position,
	onPositionChange,
	size,
	onSizeChange,
	isActive = false,
	onActivate,
	ignoreSelector,
	minWidth = DEFAULT_MIN_RAIL_WIDTH,
	maxWidth,
	minHeight,
}: UseFloatingResizablePanelOptions) {
	const panelRef = useRef<T | null>(null);
	const cleanupDragRef = useRef<(() => void) | null>(null);
	const rafRef = useRef<number | null>(null);
	const [isDragging, setIsDragging] = useState(false);
	const [isResizing, setIsResizing] = useState(false);

	const latestRef = useRef({
		enabled,
		edge,
		workspaceRef,
		position,
		onPositionChange,
		size,
		onSizeChange,
		onActivate,
		ignoreSelector,
		minWidth,
		maxWidth,
		minHeight,
	});
	latestRef.current = {
		enabled,
		edge,
		workspaceRef,
		position,
		onPositionChange,
		size,
		onSizeChange,
		onActivate,
		ignoreSelector,
		minWidth,
		maxWidth,
		minHeight,
	};

	const cancelRaf = useCallback(() => {
		if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
			cancelAnimationFrame(rafRef.current);
			rafRef.current = null;
		}
	}, []);

	const scheduleDomUpdate = useCallback(
		(fn: () => void) => {
			cancelRaf();
			if (typeof requestAnimationFrame === "function") {
				rafRef.current = requestAnimationFrame(() => {
					rafRef.current = null;
					fn();
				});
			} else {
				fn();
			}
		},
		[cancelRaf],
	);

	const clearLiveWorkspaceWidth = useCallback(() => {
		const workspace = latestRef.current.workspaceRef?.current;
		if (!workspace) return;
		const cssVar = latestRef.current.edge === "right" ? "--audio-rail-width" : "--dict-rail-width";
		workspace.style.removeProperty(cssVar);
	}, []);

	const applyDockedCssVar = useCallback((width: number | null) => {
		const cur = latestRef.current;
		const workspace = cur.workspaceRef?.current;
		if (!workspace || cur.position !== null) return;
		const cssVar = cur.edge === "right" ? "--audio-rail-width" : "--dict-rail-width";
		if (width === null) workspace.style.removeProperty(cssVar);
		else workspace.style.setProperty(cssVar, `${width}px`);
	}, []);

	const stopActiveDrag = useCallback(() => {
		cleanupDragRef.current?.();
	}, []);

	useEffect(() => {
		if (!enabled) {
			stopActiveDrag();
			cancelRaf();
		}
		return () => {
			stopActiveDrag();
			cancelRaf();
		};
	}, [enabled, stopActiveDrag, cancelRaf]);

	const measure = useCallback((panel: T) => {
		const cur = latestRef.current;
		const { rect, left, top } = measurePanelOrigin(panel, cur.position);
		const width =
			rect && rect.width > 0
				? rect.width
				: (cur.size.width ?? panel.offsetWidth) || getDefaultRailWidth();
		const height =
			rect && rect.height > 0
				? rect.height
				: (cur.size.height ?? panel.offsetHeight) || FALLBACK_PANEL_HEIGHT;
		return { width, height, right: left + width, left, top };
	}, []);

	const resolveBounds = useCallback((currentWidth: number) => {
		const cur = latestRef.current;
		const vpW = typeof window !== "undefined" ? window.innerWidth : 0;
		const vpH = typeof window !== "undefined" ? window.innerHeight : 0;
		const vpWidthLimit =
			vpW > 0 ? Math.max(cur.minWidth, vpW - VIEWPORT_MARGIN_PX * 2) : cur.maxWidth;
		let upperWidth = Math.min(cur.maxWidth, vpWidthLimit);

		if (cur.position !== null && vpW > 0 && cur.edge === "right") {
			upperWidth = Math.min(
				upperWidth,
				Math.max(cur.minWidth, vpW - cur.position.x - VIEWPORT_MARGIN_PX),
			);
		}
		if (cur.position === null) {
			const workspace = cur.workspaceRef?.current;
			if (workspace && typeof getComputedStyle === "function") {
				const cols = getComputedStyle(workspace).gridTemplateColumns.trim().split(/\s+/);
				const centerColToken = cols[1] ?? "";
				const centerWidth = Number.parseFloat(centerColToken);
				if (centerColToken.endsWith("px") && Number.isFinite(centerWidth)) {
					upperWidth = Math.min(
						upperWidth,
						currentWidth + Math.max(0, centerWidth - DESKTOP_MAIN_MIN_WIDTH),
					);
				}
			}
		}

		const vpHeightLimit =
			vpH > 0
				? cur.position !== null
					? Math.max(cur.minHeight, vpH - VIEWPORT_MARGIN_PX * 2)
					: Math.max(cur.minHeight, vpH - DOCKED_RAIL_VERTICAL_CHROME_PX)
				: DEFAULT_MAX_RAIL_HEIGHT;

		return {
			minW: cur.minWidth,
			minH: cur.minHeight,
			upperWidth: Math.max(cur.minWidth, upperWidth),
			upperHeight: Math.max(cur.minHeight, Math.min(DEFAULT_MAX_RAIL_HEIGHT, vpHeightLimit)),
		};
	}, []);

	const computeNextGeometry = useCallback(
		(nextSize: PanelSize, startRight: number, startTop: number) => {
			const cur = latestRef.current;
			if (cur.position && cur.edge === "left" && nextSize.width !== null) {
				const rawX = Math.round(startRight - nextSize.width);
				const nextX = Math.max(VIEWPORT_MARGIN_PX, rawX);
				const clampedSize =
					rawX < VIEWPORT_MARGIN_PX
						? {
								...nextSize,
								width: Math.max(cur.minWidth, Math.round(startRight - nextX)),
							}
						: nextSize;
				return { size: clampedSize, pos: { x: nextX, y: startTop } };
			}
			return { size: nextSize, pos: cur.position };
		},
		[],
	);

	// Re-clamp floating position and docked width when the viewport shrinks.
	useEffect(() => {
		if (!enabled || typeof window === "undefined") return;
		const handleViewportResize = () => {
			const cur = latestRef.current;
			const panel = panelRef.current;
			if (!panel) return;
			if (cur.position) {
				const rect = panel.getBoundingClientRect();
				const nextPos = clampPosition(
					cur.position.x,
					cur.position.y,
					rect.width || 0,
					rect.height || 0,
				);
				if (nextPos.x !== cur.position.x || nextPos.y !== cur.position.y) {
					cur.onPositionChange?.(nextPos);
				}
			}
			if (cur.size.width !== null) {
				const bounds = resolveBounds(cur.size.width);
				const clampedW = clampDimension(cur.size.width, bounds.minW, bounds.upperWidth);
				if (clampedW !== cur.size.width) {
					cur.onSizeChange?.({ ...cur.size, width: clampedW });
				}
			}
		};
		handleViewportResize();
		window.addEventListener("resize", handleViewportResize);
		return () => window.removeEventListener("resize", handleViewportResize);
	}, [enabled, position !== null, resolveBounds]); // eslint-disable-line react-hooks/exhaustive-deps

	const resetPanel = useCallback(() => {
		cleanupDragRef.current?.();
		cancelRaf();
		clearLiveWorkspaceWidth();
		latestRef.current.onPositionChange?.(null);
		if (latestRef.current.size.width !== null || latestRef.current.size.height !== null) {
			latestRef.current.onSizeChange?.(EMPTY_PANEL_SIZE);
		}
	}, [cancelRaf, clearLiveWorkspaceWidth]);

	const resetSize = useCallback(() => {
		const cur = latestRef.current;
		if (cur.size.width === null && cur.size.height === null) return;
		clearLiveWorkspaceWidth();
		cur.onSizeChange?.(EMPTY_PANEL_SIZE);
	}, [clearLiveWorkspaceWidth]);

	const onPointerDownCapture = useCallback(() => {
		if (!latestRef.current.enabled) return;
		if (latestRef.current.position) latestRef.current.onActivate?.();
	}, []);

	const onPointerDown = useCallback(
		(e: ReactPointerEvent<T>) => {
			const cur = latestRef.current;
			if (!cur.enabled || e.button !== 0 || typeof window === "undefined") return;
			const targetEl = e.target instanceof Element ? e.target : null;
			if (!targetEl || targetEl.closest(INTERACTIVE_SELECTOR)) return;
			if (cur.ignoreSelector && targetEl.closest(cur.ignoreSelector)) return;
			const panel = panelRef.current;
			if (!panel) return;

			e.preventDefault();
			cleanupDragRef.current?.();
			const start = measure(panel);
			const startClientX = e.clientX;
			const startClientY = e.clientY;
			let started = false;
			let lastPos: PanelPosition | null = null;

			const onMove = (moveEvent: PointerEvent) => {
				const dx = moveEvent.clientX - startClientX;
				const dy = moveEvent.clientY - startClientY;
				if (!started) {
					if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
					started = true;
					setIsDragging(true);
					latestRef.current.onActivate?.();
					window.getSelection?.()?.removeAllRanges?.();
					panel.classList.add("floating");
				}
				const next = clampPosition(start.left + dx, start.top + dy, start.width, start.height);
				lastPos = next;
				scheduleDomUpdate(() => {
					panel.style.left = `${next.x}px`;
					panel.style.top = `${next.y}px`;
					panel.style.setProperty(
						"--floating-max-height",
						`calc(100vh - ${Math.max(VIEWPORT_MARGIN_PX, next.y)}px - ${VIEWPORT_MARGIN_PX}px)`,
					);
				});
			};

			attachWindowPointerDrag(cleanupDragRef, onMove, () => {
				cancelRaf();
				setIsDragging(false);
				if (started && lastPos) {
					panel.style.left = `${lastPos.x}px`;
					panel.style.top = `${lastPos.y}px`;
					latestRef.current.onPositionChange?.(lastPos);
				} else if (!latestRef.current.position) {
					panel.classList.remove("floating");
				}
			});
		},
		[measure, scheduleDomUpdate, cancelRaf],
	);

	const startPointerResize = useCallback(
		(e: ReactPointerEvent<HTMLElement>) => {
			const cur = latestRef.current;
			if (!cur.enabled || e.button !== 0 || typeof window === "undefined") return;
			const panel = panelRef.current;
			if (!panel) return;
			e.preventDefault();
			e.stopPropagation();

			const activeEdge = cur.edge;
			const start = measure(panel);
			const bounds = resolveBounds(start.width);
			const startX = e.clientX;
			const startY = e.clientY;
			let started = false;
			let activeW = false;
			let activeH = false;
			let lastGeom: { size: PanelSize; pos: PanelPosition | null } | null = null;

			const onMove = (moveEvent: PointerEvent) => {
				const rawDx =
					activeEdge === "right" ? moveEvent.clientX - startX : startX - moveEvent.clientX;
				const rawDy = moveEvent.clientY - startY;
				if (!started) {
					if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
					started = true;
					setIsResizing(true);
					setBodyResizeState(activeEdge);
					latestRef.current.onActivate?.();
				}
				if (Math.abs(rawDx) >= 1) activeW = true;
				if (Math.abs(rawDy) >= 1) activeH = true;
				const existing = latestRef.current.size;
				const geom = computeNextGeometry(
					{
						width: activeW
							? clampDimension(start.width + rawDx, bounds.minW, bounds.upperWidth)
							: existing.width,
						height: activeH
							? clampDimension(start.height + rawDy, bounds.minH, bounds.upperHeight)
							: existing.height,
					},
					start.right,
					start.top,
				);
				lastGeom = geom;
				scheduleDomUpdate(() => {
					if (geom.size.width !== null) {
						panel.style.width = `${geom.size.width}px`;
						applyDockedCssVar(geom.size.width);
					}
					if (geom.size.height !== null) panel.style.height = `${geom.size.height}px`;
					if (geom.pos && latestRef.current.position) {
						panel.style.left = `${geom.pos.x}px`;
						panel.style.top = `${geom.pos.y}px`;
					}
				});
			};

			attachWindowPointerDrag(cleanupDragRef, onMove, () => {
				cancelRaf();
				setIsResizing(false);
				setBodyResizeState(null);
				if (started && lastGeom) {
					if (lastGeom.size.width !== null) {
						panel.style.width = `${lastGeom.size.width}px`;
						applyDockedCssVar(lastGeom.size.width);
					}
					if (lastGeom.size.height !== null) panel.style.height = `${lastGeom.size.height}px`;
					latestRef.current.onSizeChange?.(lastGeom.size);
					if (
						lastGeom.pos &&
						latestRef.current.position &&
						(lastGeom.pos.x !== latestRef.current.position.x ||
							lastGeom.pos.y !== latestRef.current.position.y)
					) {
						latestRef.current.onPositionChange?.(lastGeom.pos);
					}
				}
			});
		},
		[measure, resolveBounds, computeNextGeometry, scheduleDomUpdate, applyDockedCssVar, cancelRaf],
	);

	const handleResizeKeyDown = useCallback(
		(e: ReactKeyboardEvent<HTMLElement>) => {
			const cur = latestRef.current;
			if (!cur.enabled) return;
			if (e.key === "Enter") {
				e.preventDefault();
				e.stopPropagation();
				resetSize();
				return;
			}
			const step = e.shiftKey ? KEYBOARD_STEP_LARGE_PX : KEYBOARD_STEP_PX;
			const sign = cur.edge === "right" ? 1 : -1;
			let dw = 0;
			let dh = 0;
			if (e.key === "ArrowLeft") dw = -step * sign;
			else if (e.key === "ArrowRight") dw = step * sign;
			else if (e.key === "ArrowUp") dh = -step;
			else if (e.key === "ArrowDown") dh = step;
			else return;

			const panel = panelRef.current;
			if (!panel) return;
			e.preventDefault();
			e.stopPropagation();
			cur.onActivate?.();

			const start = measure(panel);
			const bounds = resolveBounds(start.width);
			const geom = computeNextGeometry(
				{
					width:
						dw !== 0
							? clampDimension(start.width + dw, bounds.minW, bounds.upperWidth)
							: cur.size.width,
					height:
						dh !== 0
							? clampDimension(start.height + dh, bounds.minH, bounds.upperHeight)
							: cur.size.height,
				},
				start.right,
				start.top,
			);
			const posChanged =
				geom.pos &&
				cur.position &&
				(geom.pos.x !== cur.position.x || geom.pos.y !== cur.position.y);
			latestRef.current.size = geom.size;
			if (posChanged && geom.pos) latestRef.current.position = geom.pos;
			cur.onSizeChange?.(geom.size);
			if (posChanged && geom.pos) {
				cur.onPositionChange?.(geom.pos);
			}
		},
		[measure, resolveBounds, computeNextGeometry, resetSize],
	);

	const isFloating = enabled && position !== null;
	const isResized = enabled && (size.width !== null || size.height !== null);
	const mergedStyle: CSSProperties | undefined =
		isFloating || isResized
			? {
					...(isFloating && position
						? {
								left: `${position.x}px`,
								top: `${position.y}px`,
								zIndex: isActive ? 46 : 45,
								"--floating-max-height": `calc(100vh - ${Math.max(VIEWPORT_MARGIN_PX, position.y)}px - ${VIEWPORT_MARGIN_PX}px)`,
							}
						: {}),
					...(isResized && size.width !== null ? { width: `${size.width}px` } : {}),
					...(isResized && size.height !== null ? { height: `${size.height}px` } : {}),
				}
			: undefined;

	const getHandleProps = useCallback(
		(ariaLabel: string, handleId: string) => ({
			role: "separator" as const,
			tabIndex: enabled ? 0 : -1,
			"aria-label": ariaLabel,
			"aria-valuemin": minWidth,
			"aria-valuemax": Math.max(minWidth, maxWidth),
			"aria-valuenow": Math.round(size.width ?? getDefaultRailWidth()),
			"data-resize-handle": handleId,
			onPointerDown: startPointerResize,
			onKeyDown: handleResizeKeyDown,
			onDoubleClick: (e: ReactMouseEvent<HTMLElement>) => {
				if (!enabled) return;
				e.stopPropagation();
				resetSize();
			},
		}),
		[enabled, minWidth, maxWidth, size.width, startPointerResize, handleResizeKeyDown, resetSize],
	);

	return {
		panelProps: {
			ref: panelRef,
			style: mergedStyle,
			...(enabled ? { onPointerDown, onPointerDownCapture } : {}),
		},
		isFloating,
		isDragging,
		isResizing,
		isModified: isFloating || isResized,
		hasCustomHeight: size.height !== null,
		resetPanel,
		getHandleProps,
	};
}
