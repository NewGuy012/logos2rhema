import type { ReactNode, RefObject } from "react";

import {
	type PanelPosition,
	type PanelSize,
	type ResizeEdge,
	useFloatingResizablePanel,
} from "../hooks/useFloatingResizablePanel";
import { DEFAULT_MAX_DICT_RAIL_WIDTH, DEFAULT_MIN_DICT_HEIGHT } from "../lib/preferences";
import { RotateCcw } from "./Icons";

export interface DraggableRailProps {
	workspaceRef?: RefObject<HTMLElement | null>;
	floatingPosition?: PanelPosition | null;
	onFloatingPositionChange?: (pos: PanelPosition | null) => void;
	isActiveFloating?: boolean;
	onActivateFloating?: () => void;
	railSize?: PanelSize;
	onRailSizeChange?: (size: PanelSize) => void;
}

const EMPTY_SIZE: PanelSize = { width: null, height: null };

export function DraggableRailShell({
	id,
	className,
	ariaLabel,
	draggable = true,
	dockSide = "left",
	workspaceRef,
	resizeLabel = "Resize panel",
	ignoreSelector,
	floatingPosition = null,
	onFloatingPositionChange,
	isActiveFloating = false,
	onActivateFloating,
	railSize = EMPTY_SIZE,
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
	const resizeEdge: ResizeEdge = dockSide === "left" ? "right" : "left";
	const resizeCorner = dockSide === "left" ? "bottom-right" : "bottom-left";

	const {
		panelProps,
		isFloating,
		isDragging,
		isResizing,
		isModified,
		hasCustomHeight,
		resetPanel,
		getHandleProps,
	} = useFloatingResizablePanel<HTMLElement>({
		enabled: draggable,
		edge: resizeEdge,
		workspaceRef,
		position: draggable ? floatingPosition : null,
		onPositionChange: draggable ? onFloatingPositionChange : undefined,
		size: draggable ? railSize : EMPTY_SIZE,
		onSizeChange: draggable ? onRailSizeChange : undefined,
		isActive: draggable && isActiveFloating,
		onActivate: draggable ? onActivateFloating : undefined,
		ignoreSelector,
		maxWidth: maxRailWidth,
		minHeight: minRailHeight,
	});

	return (
		<aside
			{...panelProps}
			id={id}
			className={`${className} ${isFloating ? "floating" : ""} ${isDragging ? "is-dragging" : ""} ${isResizing ? "is-resizing" : ""} ${hasCustomHeight ? "has-custom-height" : ""}`.trim()}
			aria-label={ariaLabel}
		>
			{children({ isModified, resetPanel })}
			{draggable && (
				<div
					{...getHandleProps(resizeLabel, resizeCorner)}
					className={`panel-resize-handle panel-resize-handle-${resizeCorner} ${isResizing ? "active" : ""}`.trim()}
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
