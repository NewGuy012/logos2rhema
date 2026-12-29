import type { CSSProperties, ReactNode } from "react";

import { type PanelPosition, useDraggablePanel } from "../hooks/useDraggablePanel";
import {
	DEFAULT_MAX_DICT_RAIL_WIDTH,
	DEFAULT_MIN_DICT_HEIGHT,
	type PanelSize,
	type ResizeEdge,
	useResizablePanel,
} from "../hooks/useResizablePanel";
import { RotateCcw } from "./Icons";

export interface DraggableRailProps {
	floatingPosition?: PanelPosition | null;
	onFloatingPositionChange?: (pos: PanelPosition | null) => void;
	isActiveFloating?: boolean;
	onActivateFloating?: () => void;
	railSize?: PanelSize;
	onRailSizeChange?: (size: PanelSize) => void;
}

export function DraggableRailShell({
	id,
	className,
	ariaLabel,
	draggable = true,
	dockSide = "left",
	resizeLabel = "Resize panel",
	ignoreSelector,
	floatingPosition,
	onFloatingPositionChange,
	isActiveFloating = false,
	onActivateFloating,
	railSize,
	onRailSizeChange,
	maxRailWidth = DEFAULT_MAX_DICT_RAIL_WIDTH,
	minRailHeight = DEFAULT_MIN_DICT_HEIGHT,
	children,
}: DraggableRailProps & {
	id?: string;
	className: string;
	ariaLabel: string;
	draggable?: boolean;
	dockSide?: "left" | "right";
	resizeLabel?: string;
	ignoreSelector?: string;
	maxRailWidth?: number;
	minRailHeight?: number;
	children: (state: { isModified: boolean; resetPanel: () => void }) => ReactNode;
}) {
	const { panelProps, position, setPosition, isFloating, isDragging, resetPosition } =
		useDraggablePanel<HTMLElement>({
			enabled: draggable,
			position: draggable ? floatingPosition : undefined,
			onPositionChange: draggable ? onFloatingPositionChange : undefined,
			onActivate: draggable ? onActivateFloating : undefined,
			isActive: draggable && isActiveFloating,
			ignoreSelector,
		});

	const {
		size: currentSize,
		isResized: rawIsResized,
		isResizing,
		resizingEdge,
		getHandleProps,
		resetSize,
	} = useResizablePanel<HTMLElement>({
		disabled: !draggable,
		panelRef: panelProps.ref,
		size: draggable ? railSize : undefined,
		onSizeChange: draggable ? onRailSizeChange : undefined,
		maxWidth: maxRailWidth,
		minHeight: minRailHeight,
		floatingPosition: position,
		onFloatingPositionChange: setPosition,
		onActivate: draggable ? onActivateFloating : undefined,
	});

	const isResized = draggable && rawIsResized;
	const isModified = isFloating || isResized;
	const resetPanel = () => {
		resetPosition();
		resetSize();
	};
	const mergedStyle: CSSProperties | undefined =
		panelProps.style || isResized
			? {
					...panelProps.style,
					...(currentSize.width !== null ? { width: `${currentSize.width}px` } : {}),
					...(currentSize.height !== null ? { height: `${currentSize.height}px` } : {}),
				}
			: undefined;

	const resizeEdge: ResizeEdge = dockSide === "left" ? "right" : "left";
	const resizeCorner = dockSide === "left" ? "bottom-right" : "bottom-left";

	return (
		<aside
			{...panelProps}
			style={mergedStyle}
			id={id}
			className={`${className} ${isFloating ? "floating" : ""} ${isDragging ? "is-dragging" : ""} ${isResizing ? "is-resizing" : ""} ${currentSize.height !== null ? "has-custom-height" : ""}`.trim()}
			aria-label={ariaLabel}
		>
			{children({ isModified, resetPanel })}
			{draggable && (
				<div
					{...getHandleProps(resizeEdge, resizeLabel, resizeCorner)}
					className={`panel-resize-handle panel-resize-handle-${resizeCorner} ${resizingEdge === resizeEdge ? "active" : ""}`.trim()}
				>
					<svg
						className="panel-resize-grip"
						width="18"
						height="18"
						viewBox="0 0 20 20"
						aria-hidden="true"
					>
						<path d="M13.9 5.6A15 15 0 0 1 5.6 13.9" />
						<path d="M9.9 4.8A11 11 0 0 1 4.8 9.9" />
					</svg>
				</div>
			)}
		</aside>
	);
}

export function PanelHeaderText({
	title,
	bookEn,
	bookKo,
	chapter,
}: {
	title: string;
	bookEn: string;
	bookKo: string;
	chapter: number;
}) {
	return (
		<div className="panel-header-text">
			<h2 className="panel-title">{title}</h2>
			<p className="panel-subtitle">
				<span className="panel-subtitle-line">
					{bookEn} {chapter}
				</span>
				<span className="panel-subtitle-line" lang="ko">
					{bookKo} {chapter}장
				</span>
			</p>
		</div>
	);
}

export function PanelResetButton({
	onClick,
	ariaLabel,
}: {
	onClick: () => void;
	ariaLabel: string;
}) {
	return (
		<button
			type="button"
			className="pill-nav-btn panel-reset-btn"
			onClick={onClick}
			aria-label={ariaLabel}
			title="Reset to original position and size"
		>
			<RotateCcw size={14} />
		</button>
	);
}
