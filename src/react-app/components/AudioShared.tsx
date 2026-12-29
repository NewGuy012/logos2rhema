import { type CSSProperties, type FormEvent, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
	hasVerseTimings,
	SUPERTONIC_COMPACT_BADGE,
	SUPERTONIC_TRACK_LABEL,
} from "../../shared/audio-timings";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type { AudioTrackOption, TranslationLanguage } from "../../shared/types";
import { useAudioTime } from "../hooks/useHumanAudio";
import { anchorPosStyle, useAnchoredPopover } from "../hooks/usePopover";
import {
	type AudioTimeStore,
	MAX_PLAYBACK_SPEED,
	MIN_PLAYBACK_SPEED,
	parseCustomPlaybackRate,
	PLAYBACK_SPEEDS,
} from "../lib/audio";
import { ChevronDown, Loader2, Pause, Play, RotateCcw, RotateCw, Volume2 } from "./Icons";

export interface SharedAudioControlProps {
	bookEn: string;
	bookKo: string;
	chapter: number;
	tracks: AudioTrackOption[];
	preferredLang: TranslationLanguage;
	activeTrack: AudioTrackOption | null;
	isPlaying: boolean;
	isLoading: boolean;
	isLoadingTracks?: boolean;
	trackError?: string | null;
	onRetryTracks?: () => void;
	timeStore: AudioTimeStore;
	playbackRate: number;
	errorMessage: string | null;
	onTogglePlay: () => void;
	onSeek: (sec: number) => void;
	onSkipBy: (delta: number) => void;
	onSelectLanguage: (lang: TranslationLanguage) => void;
	onChangeSpeed: (rate: number) => void;
}

export function deriveAudioSyncState({
	activeTrack,
	autoSync,
	isPlaying,
	isFollowingAudio,
	activeVerse,
}: {
	activeTrack: AudioTrackOption | null;
	autoSync: boolean;
	isPlaying: boolean;
	isFollowingAudio: boolean;
	activeVerse: number | null;
}) {
	const hasTimestamps = hasVerseTimings(activeTrack?.verseTimings);
	const syncActive = hasTimestamps && autoSync;
	const syncStatusText = !hasTimestamps
		? "No verse sync"
		: syncActive
			? "Verse sync on"
			: "Verse sync off";
	const showFollowButton = Boolean(syncActive && isPlaying && !isFollowingAudio && activeVerse);
	return { hasTimestamps, syncActive, syncStatusText, showFollowButton };
}

export function AudioStatusNotice({
	trackError,
	onRetryTracks,
	errorMessage,
	isLoadingTracks,
	activeTrack,
	activeLangCode,
	preferredLang,
	tracks,
	onSelectLanguage,
	className = "rail-note",
	wrapClassName = "rail-unavailable",
}: {
	trackError?: string | null;
	onRetryTracks?: () => void;
	errorMessage: string | null;
	isLoadingTracks?: boolean;
	activeTrack: AudioTrackOption | null;
	activeLangCode: string;
	preferredLang: TranslationLanguage;
	tracks: AudioTrackOption[];
	onSelectLanguage: (lang: TranslationLanguage) => void;
	className?: string;
	wrapClassName?: string;
}) {
	if (errorMessage) return <p className={className}>{errorMessage}</p>;
	if (activeTrack) return null;
	if (isLoadingTracks) return <p className={className}>Checking available audio tracks...</p>;
	if (trackError) {
		return (
			<div className={wrapClassName}>
				<p className={className}>{trackError}</p>
				{onRetryTracks && (
					<button type="button" className="quick-inline-chip active" onClick={onRetryTracks}>
						Retry
					</button>
				)}
			</div>
		);
	}
	return (
		<div className={wrapClassName}>
			<p className={className}>No {activeLangCode} audio for this chapter.</p>
			<AudioFallbackAction
				preferredLang={preferredLang}
				tracks={tracks}
				onSelectLanguage={onSelectLanguage}
			/>
		</div>
	);
}

export function ConnectedAudioScrubber({
	timeStore,
	onSeek,
}: {
	timeStore: AudioTimeStore;
	onSeek: (sec: number) => void;
}) {
	const { currentTime, duration } = useAudioTime(timeStore);
	return <AudioScrubber currentTime={currentTime} duration={duration} onSeek={onSeek} />;
}

export function ConnectedAudioTime({
	timeStore,
	kind,
	className = "quick-time",
}: {
	timeStore: AudioTimeStore;
	kind: "current" | "duration";
	className?: string;
}) {
	const { currentTime, duration } = useAudioTime(timeStore);
	return (
		<span className={className}>
			{kind === "current" ? formatTime(currentTime) : formatDuration(duration)}
		</span>
	);
}

export function formatTime(totalSeconds: number): string {
	if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "0:00";
	const mins = Math.floor(totalSeconds / 60);
	const secs = Math.floor(totalSeconds % 60);
	return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatDuration(duration: number): string {
	return duration > 0 ? formatTime(duration) : "--:--";
}

export function formatTrackTooltip(track: AudioTrackOption | null, langCode: string): string {
	if (!track) return `No audio available for ${langCode}`;
	return track.label.includes(langCode) ? track.label : `${track.label} (${langCode})`;
}

export function AudioLanguageToggle({
	preferredLang,
	onSelectLanguage,
}: {
	preferredLang: TranslationLanguage;
	onSelectLanguage: (lang: TranslationLanguage) => void;
}) {
	return (
		<div className="quick-lang-toggle" role="group" aria-label="Audio language">
			<button
				type="button"
				className={`quick-lang-btn ${preferredLang === "ko" ? "active" : ""}`}
				aria-pressed={preferredLang === "ko"}
				onClick={() => {
					if (preferredLang !== "ko") onSelectLanguage("ko");
				}}
				title={`Korean AI audio (${CANONICAL_BIBLES.ko.code} · ${SUPERTONIC_COMPACT_BADGE})`}
			>
				한
			</button>
			<button
				type="button"
				className={`quick-lang-btn ${preferredLang === "en" ? "active" : ""}`}
				aria-pressed={preferredLang === "en"}
				onClick={() => {
					if (preferredLang !== "en") onSelectLanguage("en");
				}}
				title={`English audio (${CANONICAL_BIBLES.en.code})`}
			>
				EN
			</button>
		</div>
	);
}

export function AudioScrubber({
	currentTime,
	duration,
	onSeek,
}: {
	currentTime: number;
	duration: number;
	onSeek: (sec: number) => void;
}) {
	const canSeek = duration > 0;
	const safeMax = canSeek ? duration : 100;
	const safeValue = canSeek ? Math.min(currentTime, duration) : 0;
	const progressPct = canSeek ? Math.min(100, Math.max(0, (safeValue / duration) * 100)) : 0;

	return (
		<input
			type="range"
			className="audio-range"
			style={{ "--range-progress": `${progressPct}%` } as CSSProperties}
			min={0}
			max={safeMax}
			step={0.5}
			value={safeValue}
			disabled={!canSeek}
			onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
			aria-label="Audio playback progress"
		/>
	);
}

export function AudioSpeedSelect({
	playbackRate,
	onChangeSpeed,
}: {
	playbackRate: number;
	onChangeSpeed: (rate: number) => void;
}) {
	const [open, setOpen] = useState(false);
	const [customValue, setCustomValue] = useState(() => String(playbackRate));
	const [customError, setCustomError] = useState<string | null>(null);
	const inputId = useId();
	const errorId = useId();
	const dismissRef = useRef<() => void>(() => setOpen(false));
	const { triggerRef, menuRef, pos, updatePosition } = useAnchoredPopover(open, {
		minSpace: 108,
		halfWidth: 152,
		gap: 6,
		onDismiss: () => dismissRef.current(),
		onScroll: true,
		onResize: true,
	});
	const close = (restoreFocus = false) => {
		setOpen(false);
		if (restoreFocus) triggerRef.current?.focus();
	};
	dismissRef.current = () => close(Boolean(menuRef.current?.contains(document.activeElement)));

	useEffect(() => {
		if (!open) return;
		menuRef.current
			?.querySelector<HTMLButtonElement>(
				"button.speed-menu-option.active, button.speed-menu-option",
			)
			?.focus();
	}, [open, menuRef]);

	const handleCustomSubmit = (e: FormEvent) => {
		e.preventDefault();
		const parsed = parseCustomPlaybackRate(customValue);
		if (parsed === null) {
			setCustomError(`Enter ${MIN_PLAYBACK_SPEED}–${MAX_PLAYBACK_SPEED.toFixed(1)}`);
			return;
		}
		onChangeSpeed(parsed);
		setCustomError(null);
		close(true);
	};

	return (
		<div className="speed-select-wrap">
			<button
				ref={triggerRef}
				type="button"
				className={`speed-select ${open ? "active" : ""}`.trim()}
				onClick={() => {
					if (!open) {
						setCustomValue(String(playbackRate));
						setCustomError(null);
						updatePosition();
					}
					setOpen((prev) => !prev);
				}}
				aria-label="Playback speed"
				aria-haspopup="dialog"
				aria-expanded={open}
				title="Change playback speed"
			>
				<span>{playbackRate}x</span>
				<ChevronDown size={10} className="speed-select-caret" />
			</button>

			{open &&
				pos &&
				typeof document !== "undefined" &&
				createPortal(
					<div
						ref={menuRef}
						role="dialog"
						aria-label="Playback speed options"
						className="speed-menu"
						style={anchorPosStyle(pos)}
					>
						<div className="speed-menu-presets" role="group" aria-label="Preset speeds">
							{PLAYBACK_SPEEDS.map((speed) => {
								const active = speed === playbackRate;
								return (
									<button
										key={speed}
										type="button"
										aria-pressed={active}
										className={`speed-menu-option ${active ? "active" : ""}`.trim()}
										onClick={() => {
											onChangeSpeed(speed);
											close(true);
										}}
									>
										{speed}x
									</button>
								);
							})}
						</div>

						<form className="speed-menu-custom" noValidate onSubmit={handleCustomSubmit}>
							<label htmlFor={inputId} className="speed-custom-label">
								Custom
							</label>
							<div className="speed-custom-controls">
								<span className={`speed-custom-field ${customError ? "invalid" : ""}`.trim()}>
									<input
										id={inputId}
										type="number"
										inputMode="decimal"
										min={MIN_PLAYBACK_SPEED}
										max={MAX_PLAYBACK_SPEED}
										step={0.05}
										className="speed-custom-input"
										aria-label="Custom playback speed (0.1 to 2.0)"
										aria-invalid={customError ? true : undefined}
										aria-describedby={customError ? errorId : undefined}
										value={customValue}
										onChange={(e) => {
											setCustomValue(e.target.value);
											if (customError) setCustomError(null);
										}}
									/>
									<span className="speed-custom-suffix" aria-hidden="true">
										x
									</span>
								</span>
								<button type="submit" className="speed-custom-apply">
									Apply
								</button>
							</div>
						</form>

						{customError && (
							<p id={errorId} className="speed-custom-error" role="alert">
								{customError}
							</p>
						)}
					</div>,
					document.body,
				)}
		</div>
	);
}

/** Reserves the widest label width via CSS grid overlap so toggling states never shifts width. */
export function StableButtonLabel({ label, sizer }: { label: string; sizer: string }) {
	return (
		<span className="audio-btn-label" data-sizer={sizer}>
			<span>{label}</span>
		</span>
	);
}

export function AudioTransportControls({
	activeTrack,
	activeLangCode,
	isPlaying,
	isLoading,
	errorMessage,
	className,
	skipBackClassName = "rail-skip-btn",
	skipForwardClassName = "rail-skip-btn",
	onSkipBy,
	onTogglePlay,
}: {
	activeTrack: AudioTrackOption | null;
	activeLangCode: string;
	isPlaying: boolean;
	isLoading: boolean;
	errorMessage: string | null;
	className: string;
	skipBackClassName?: string;
	skipForwardClassName?: string;
	onSkipBy: (delta: number) => void;
	onTogglePlay: () => void;
}) {
	return (
		<div className={className}>
			<button
				type="button"
				className={skipBackClassName}
				disabled={!activeTrack || Boolean(errorMessage)}
				onClick={() => onSkipBy(-10)}
				aria-label="Rewind 10 seconds"
				title="Rewind 10 seconds"
			>
				<RotateCcw size={12} />
				<span>10s</span>
			</button>

			<button
				type="button"
				className={`rail-play-btn ${isPlaying ? "playing" : ""}`}
				disabled={!activeTrack && !isPlaying}
				onClick={onTogglePlay}
				aria-label={isPlaying ? "Pause audio" : "Play audio"}
				title={formatTrackTooltip(activeTrack, activeLangCode)}
			>
				{isLoading ? (
					<Loader2 size={14} className="spin" />
				) : isPlaying ? (
					<Pause size={14} />
				) : (
					<Play size={14} />
				)}
				<StableButtonLabel label={isPlaying ? "Pause" : "Play"} sizer="Pause" />
			</button>

			<button
				type="button"
				className={skipForwardClassName}
				disabled={!activeTrack || Boolean(errorMessage)}
				onClick={() => onSkipBy(10)}
				aria-label="Forward 10 seconds"
				title="Forward 10 seconds"
			>
				<span>10s</span>
				<RotateCw size={12} />
			</button>
		</div>
	);
}

export function AudioFallbackAction({
	preferredLang,
	tracks,
	onSelectLanguage,
}: {
	preferredLang: TranslationLanguage;
	tracks: AudioTrackOption[];
	onSelectLanguage: (lang: TranslationLanguage) => void;
}) {
	const fallbackLang: TranslationLanguage = preferredLang === "en" ? "ko" : "en";
	if (!tracks.some((t) => t.language === fallbackLang)) return null;
	return (
		<button
			type="button"
			className="quick-inline-chip active"
			onClick={() => onSelectLanguage(fallbackLang)}
		>
			Use {CANONICAL_BIBLES[fallbackLang].code} Audio
		</button>
	);
}

export function VerseAudioButton({
	language = "ko",
	iconOnly = false,
	isPlaying,
	isLoading,
	onToggle,
}: {
	language?: TranslationLanguage;
	iconOnly?: boolean;
	isPlaying: boolean;
	isLoading: boolean;
	onToggle: () => void;
}) {
	const isKo = language === "ko";
	const label = isKo
		? isPlaying
			? "Pause Korean verse audio"
			: "Listen to Korean verse (Supertonic 3 · AI 낭독)"
		: isPlaying
			? "Pause English verse audio"
			: "Listen to English verse (ESV)";
	const title = isKo ? SUPERTONIC_TRACK_LABEL : "David Cochran Heath (ESV)";
	const idleText = isKo ? SUPERTONIC_COMPACT_BADGE : CANONICAL_BIBLES.en.code;
	return (
		<button
			type="button"
			className={`votd-action-btn ${iconOnly ? "votd-audio-icon-btn" : ""} ${isPlaying || isLoading ? "active" : ""}`.trim()}
			onClick={onToggle}
			aria-pressed={isPlaying}
			aria-label={label}
			title={title}
		>
			{isLoading ? (
				<Loader2 size={13} className="spin" />
			) : isPlaying ? (
				<Pause size={13} />
			) : (
				<Volume2 size={13} />
			)}
			{!iconOnly && (
				<span lang={isKo && !isPlaying ? "ko" : undefined}>{isPlaying ? "Pause" : idleText}</span>
			)}
		</button>
	);
}
