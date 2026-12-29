import { DEFAULT_COMMENTARY_ID, isCommentaryId } from "../../shared/commentaries";
import type {
	CommentaryId,
	RightRailTab,
	StackOrder,
	TranslationLanguage,
} from "../../shared/types";
import {
	isOneOf,
	parseStoredBookChapter,
	parseStoredVerse,
	readJsonStorage,
	writeJsonStorage,
} from "./storage";

export const PREFS_STORAGE_KEY = "logos.reader.preferences.v1";
export const FONT_SCALES = [0.9, 1, 1.12, 1.24] as const;

export const DEFAULT_MIN_RAIL_WIDTH = 200;
export const DEFAULT_MAX_AUDIO_RAIL_WIDTH = 480;
export const DEFAULT_MAX_DICT_RAIL_WIDTH = 560;
export const DEFAULT_MIN_AUDIO_HEIGHT = 180;
export const DEFAULT_MIN_DICT_HEIGHT = 240;
export const DEFAULT_MAX_RAIL_HEIGHT = 960;

export const MIN_PLAYBACK_RATE = 0.1;
export const MAX_PLAYBACK_RATE = 2.0;

export type ThemeMode = "paper" | "sepia" | "dark";
export type LightThemeMode = "paper" | "sepia";
export type FontWeightMode = "regular" | "bold";
export type EnFontStyleMode = "serif" | "sans";
export type KoFontStyleMode = "serif" | "sans";
export type StudyMaskMode = "none" | "mask-en" | "mask-ko";

export interface DisplayPrefs {
	stackOrder: StackOrder;
	theme: ThemeMode;
	lightTheme: LightThemeMode;
	fontScale: number;
	fontWeight: FontWeightMode;
	enFontStyle: EnFontStyleMode;
	koFontStyle: KoFontStyleMode;
	studyMask: StudyMaskMode;
	autoSync: boolean;
	wordTooltip: boolean;
	rightRailTab: RightRailTab;
	commentarySource: CommentaryId;
	audioLang: TranslationLanguage;
	playbackRate: number;
	audioRailWidth: number | null;
	audioRailHeight: number | null;
	dictRailWidth: number | null;
	dictRailHeight: number | null;
}

export interface StoredPrefs extends DisplayPrefs {
	bookNumber: number;
	chapter: number;
	verse: number;
}

export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
	stackOrder: "en-first",
	theme: "paper",
	lightTheme: "paper",
	fontScale: 1,
	fontWeight: "regular",
	enFontStyle: "serif",
	koFontStyle: "serif",
	studyMask: "none",
	autoSync: true,
	wordTooltip: true,
	rightRailTab: "dictionary",
	commentarySource: DEFAULT_COMMENTARY_ID,
	audioLang: "ko",
	playbackRate: 1,
	audioRailWidth: null,
	audioRailHeight: null,
	dictRailWidth: null,
	dictRailHeight: null,
};

export const DEFAULT_PREFS: StoredPrefs = {
	bookNumber: 1,
	chapter: 1,
	verse: 1,
	...DEFAULT_DISPLAY_PREFS,
};

export function normalizePlaybackRate(rate: unknown): number {
	if (typeof rate !== "number" || !Number.isFinite(rate)) return 1;
	return Math.round(Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, rate)) * 10) / 10;
}

export function parseStoredRailDimension(value: unknown, min: number, max: number): number | null {
	if (typeof value !== "number" || !Number.isFinite(value)) return null;
	return Math.min(max, Math.max(min, Math.round(value)));
}

export function readStoredPrefs(): StoredPrefs {
	const raw = readJsonStorage(PREFS_STORAGE_KEY);
	if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
	const parsed = raw as Record<string, unknown>;
	const ref = parseStoredBookChapter(parsed);
	const verse = parseStoredVerse(parsed.verse) ?? DEFAULT_PREFS.verse;
	const theme = isOneOf(parsed.theme, ["paper", "sepia", "dark"])
		? parsed.theme
		: DEFAULT_PREFS.theme;
	const lightTheme = isOneOf(parsed.lightTheme, ["paper", "sepia"])
		? parsed.lightTheme
		: theme === "paper" || theme === "sepia"
			? theme
			: DEFAULT_PREFS.lightTheme;
	return {
		bookNumber: ref ? ref.book.number : DEFAULT_PREFS.bookNumber,
		chapter: ref ? ref.chapter : DEFAULT_PREFS.chapter,
		verse,
		stackOrder: isOneOf(parsed.stackOrder, ["en-first", "ko-first"])
			? parsed.stackOrder
			: DEFAULT_PREFS.stackOrder,
		theme,
		lightTheme,
		fontScale:
			typeof parsed.fontScale === "number" &&
			(FONT_SCALES as readonly number[]).includes(parsed.fontScale)
				? parsed.fontScale
				: DEFAULT_PREFS.fontScale,
		fontWeight: isOneOf(parsed.fontWeight, ["regular", "bold"])
			? parsed.fontWeight
			: DEFAULT_PREFS.fontWeight,
		enFontStyle:
			parsed.enFontStyle === "sans" || parsed.enFontStyle === "inter"
				? "sans"
				: DEFAULT_PREFS.enFontStyle,
		koFontStyle: isOneOf(parsed.koFontStyle, ["serif", "sans"])
			? parsed.koFontStyle
			: DEFAULT_PREFS.koFontStyle,
		studyMask: isOneOf(parsed.studyMask, ["none", "mask-en", "mask-ko"])
			? parsed.studyMask
			: DEFAULT_PREFS.studyMask,
		autoSync: typeof parsed.autoSync === "boolean" ? parsed.autoSync : DEFAULT_PREFS.autoSync,
		wordTooltip:
			typeof parsed.wordTooltip === "boolean" ? parsed.wordTooltip : DEFAULT_PREFS.wordTooltip,
		rightRailTab: isOneOf(parsed.rightRailTab, ["dictionary", "commentary"])
			? parsed.rightRailTab
			: DEFAULT_PREFS.rightRailTab,
		commentarySource: isCommentaryId(parsed.commentarySource)
			? parsed.commentarySource
			: DEFAULT_PREFS.commentarySource,
		audioLang: isOneOf(parsed.audioLang, ["ko", "en"]) ? parsed.audioLang : DEFAULT_PREFS.audioLang,
		playbackRate: normalizePlaybackRate(parsed.playbackRate),
		audioRailWidth: parseStoredRailDimension(
			parsed.audioRailWidth,
			DEFAULT_MIN_RAIL_WIDTH,
			DEFAULT_MAX_AUDIO_RAIL_WIDTH,
		),
		audioRailHeight: parseStoredRailDimension(
			parsed.audioRailHeight,
			DEFAULT_MIN_AUDIO_HEIGHT,
			DEFAULT_MAX_RAIL_HEIGHT,
		),
		dictRailWidth: parseStoredRailDimension(
			parsed.dictRailWidth,
			DEFAULT_MIN_RAIL_WIDTH,
			DEFAULT_MAX_DICT_RAIL_WIDTH,
		),
		dictRailHeight: parseStoredRailDimension(
			parsed.dictRailHeight,
			DEFAULT_MIN_DICT_HEIGHT,
			DEFAULT_MAX_RAIL_HEIGHT,
		),
	};
}

export function writeStoredPrefs(prefs: StoredPrefs): void {
	writeJsonStorage(PREFS_STORAGE_KEY, prefs);
}
