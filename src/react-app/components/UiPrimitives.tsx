import { type ReactNode, type Ref, useId } from "react";

import { ChevronDown, ChevronRight, Loader2, Search, X } from "./Icons";

export const IS_APPLE_PLATFORM =
	typeof navigator !== "undefined" &&
	/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

export const HIGHLIGHT_SHORTCUT_LABEL = IS_APPLE_PLATFORM ? "⌘H" : "Ctrl+H";

export interface SegmentedOption<T extends string | number> {
	value: T;
	label: ReactNode;
	id?: string;
	controls?: string;
	title?: string;
}

export function SegmentedControl<T extends string | number>({
	value,
	options,
	onChange,
	className = "",
	buttonClassName = "",
	role = "group",
	ariaLabel,
	ariaOrientation,
}: {
	value: T;
	options: ReadonlyArray<SegmentedOption<T>>;
	onChange: (value: T) => void;
	className?: string;
	buttonClassName?: string;
	role?: "group" | "tablist";
	ariaLabel?: string;
	ariaOrientation?: "horizontal" | "vertical";
}) {
	const isTabs = role === "tablist";
	return (
		<div
			className={`segmented-row ${className}`.trim()}
			role={ariaLabel || isTabs ? role : undefined}
			aria-label={ariaLabel}
			aria-orientation={ariaOrientation}
		>
			{options.map((opt, idx) => {
				const active = value === opt.value;
				return (
					<button
						key={String(opt.value)}
						id={opt.id}
						type="button"
						role={isTabs ? "tab" : undefined}
						tabIndex={isTabs ? (active ? 0 : -1) : undefined}
						aria-selected={isTabs ? active : undefined}
						aria-pressed={!isTabs ? active : undefined}
						aria-controls={opt.controls}
						title={opt.title}
						className={`segmented-btn ${buttonClassName} ${active ? "active" : ""}`.trim()}
						onClick={() => {
							if (!active) onChange(opt.value);
						}}
						onKeyDown={
							isTabs
								? (e) => {
										const len = options.length;
										let nextIdx = -1;
										if (e.key === "ArrowRight" || e.key === "ArrowDown") {
											nextIdx = (idx + 1) % len;
										} else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
											nextIdx = (idx - 1 + len) % len;
										} else if (e.key === "Home") {
											nextIdx = 0;
										} else if (e.key === "End") {
											nextIdx = len - 1;
										}
										if (nextIdx < 0) return;
										e.preventDefault();
										const nextOpt = options[nextIdx];
										if (nextOpt) onChange(nextOpt.value);
										const tabButtons =
											e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
												'[role="tab"]',
											);
										tabButtons?.[nextIdx]?.focus();
									}
								: undefined
						}
					>
						{opt.label}
					</button>
				);
			})}
		</div>
	);
}

export function Disclosure({
	label,
	ariaLabel,
	open,
	onToggle,
	containerClassName = "dict-disclosure",
	buttonClassName = "dict-disclosure-btn",
	panelClassName,
	headingLevel,
	sectionRef,
	iconSize = 14,
	children,
}: {
	label: ReactNode;
	ariaLabel?: string;
	open: boolean;
	onToggle: () => void;
	containerClassName?: string;
	buttonClassName?: string;
	panelClassName?: string;
	headingLevel?: "h2" | "h3";
	sectionRef?: Ref<HTMLElement>;
	iconSize?: number;
	children: ReactNode;
}) {
	const panelId = useId();
	const trigger = (
		<button
			type="button"
			className={buttonClassName}
			aria-expanded={open}
			aria-controls={open ? panelId : undefined}
			onClick={onToggle}
		>
			{label}
			{open ? <ChevronDown size={iconSize} /> : <ChevronRight size={iconSize} />}
		</button>
	);

	return (
		<section
			ref={sectionRef}
			className={`${containerClassName} ${open ? "open" : ""}`.trim()}
			aria-label={ariaLabel}
		>
			{headingLevel === "h2" ? (
				<h2 className="home-section-title">{trigger}</h2>
			) : headingLevel === "h3" ? (
				<h3 className="home-section-title">{trigger}</h3>
			) : (
				trigger
			)}
			{open && (
				<div id={panelId} className={panelClassName}>
					{children}
				</div>
			)}
		</section>
	);
}

export function toggleSetItem(prev: Set<string>, id: string): Set<string> {
	const next = new Set(prev);
	if (next.has(id)) next.delete(id);
	else next.add(id);
	return next;
}

export function PanelStatus({
	loading,
	loadingText,
	error,
	onRetry,
	emptyText,
}: {
	loading?: boolean;
	loadingText?: string;
	error?: string | null;
	onRetry?: () => void;
	emptyText?: string | null;
}) {
	if (loading) {
		return (
			<div className="commentary-status" role="status">
				<Loader2 size={16} className="spin" />
				<span>{loadingText}</span>
			</div>
		);
	}
	if (error) {
		return (
			<div className="commentary-status">
				<p className="commentary-status-text">{error}</p>
				{onRetry && (
					<button type="button" className="quick-inline-chip active" onClick={onRetry}>
						Try again
					</button>
				)}
			</div>
		);
	}
	if (emptyText) {
		return (
			<div className="commentary-status">
				<p className="commentary-status-text">{emptyText}</p>
			</div>
		);
	}
	return null;
}

export function PanelSearchInput({
	value,
	onChange,
	placeholder,
	ariaLabel,
	clearAriaLabel,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder: string;
	ariaLabel: string;
	clearAriaLabel: string;
}) {
	return (
		<div className="dict-search-wrap">
			<Search size={13} className="dict-search-icon" />
			<input
				type="search"
				className={`footnote-search ${value ? "has-value" : ""}`.trim()}
				placeholder={placeholder}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				aria-label={ariaLabel}
			/>
			{value && (
				<button
					type="button"
					className="dict-search-clear"
					onClick={() => onChange("")}
					aria-label={clearAriaLabel}
					title={clearAriaLabel}
				>
					<X size={12} />
				</button>
			)}
		</div>
	);
}
