import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import {
	type DisplayPrefs,
	readStoredPrefs,
	type StoredPrefs,
	writeStoredPrefs,
} from "../lib/preferences";

export {
	type DisplayPrefs,
	FONT_SCALES,
	type FontWeightMode,
	type LightThemeMode,
	type StudyMaskMode,
	type ThemeMode,
} from "../lib/preferences";

const PREFS_WRITE_DEBOUNCE_MS = 300;

interface ReadingLocation {
	bookNumber: number;
	chapter: number;
	verse: number;
}

interface PreferencesContextValue {
	prefs: DisplayPrefs;
	lastLocation: ReadingLocation;
	patchPrefs: (patch: Partial<DisplayPrefs>) => void;
	setLastLocation: (patch: Partial<ReadingLocation>) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
	const initial = useMemo(() => readStoredPrefs(), []);
	const [prefs, setPrefs] = useState<DisplayPrefs>(() => ({
		stackOrder: initial.stackOrder,
		theme: initial.theme,
		lightTheme: initial.lightTheme,
		fontScale: initial.fontScale,
		fontWeight: initial.fontWeight,
		enFontStyle: initial.enFontStyle,
		koFontStyle: initial.koFontStyle,
		studyMask: initial.studyMask,
		autoSync: initial.autoSync,
		wordTooltip: initial.wordTooltip,
		rightRailTab: initial.rightRailTab,
		commentarySource: initial.commentarySource,
		audioLang: initial.audioLang,
		playbackRate: initial.playbackRate,
		audioRailWidth: initial.audioRailWidth,
		audioRailHeight: initial.audioRailHeight,
		dictRailWidth: initial.dictRailWidth,
		dictRailHeight: initial.dictRailHeight,
	}));
	const [lastLocation, setLastLocationState] = useState<ReadingLocation>(() => ({
		bookNumber: initial.bookNumber,
		chapter: initial.chapter,
		verse: initial.verse,
	}));

	const patchPrefs = useCallback((patch: Partial<DisplayPrefs>) => {
		setPrefs((prev) => {
			const nextPatch =
				patch.theme === "paper" || patch.theme === "sepia"
					? { ...patch, lightTheme: patch.theme }
					: patch;
			for (const key of Object.keys(nextPatch) as Array<keyof DisplayPrefs>) {
				if (nextPatch[key] !== undefined && prev[key] !== nextPatch[key]) {
					return { ...prev, ...nextPatch };
				}
			}
			return prev;
		});
	}, []);

	const setLastLocation = useCallback((patch: Partial<ReadingLocation>) => {
		setLastLocationState((prev) => {
			const bookNumber = patch.bookNumber ?? prev.bookNumber;
			const chapter = patch.chapter ?? prev.chapter;
			const verse = patch.verse ?? prev.verse;
			if (bookNumber === prev.bookNumber && chapter === prev.chapter && verse === prev.verse) {
				return prev;
			}
			return { bookNumber, chapter, verse };
		});
	}, []);

	const storedPrefs = useMemo<StoredPrefs>(
		() => ({ ...lastLocation, ...prefs }),
		[lastLocation, prefs],
	);
	const initialStoredRef = useRef(storedPrefs);
	const pendingWriteRef = useRef<StoredPrefs | null>(null);
	const writeTimerRef = useRef<number | null>(null);
	const hasChangedRef = useRef(false);

	const flushPendingWrite = useCallback(() => {
		if (writeTimerRef.current !== null) {
			window.clearTimeout(writeTimerRef.current);
			writeTimerRef.current = null;
		}
		if (pendingWriteRef.current) {
			writeStoredPrefs(pendingWriteRef.current);
			pendingWriteRef.current = null;
		}
	}, []);

	// Debounce writes so scroll tracking, audio playback, and resizing never thrash localStorage.
	useEffect(() => {
		if (!hasChangedRef.current && storedPrefs === initialStoredRef.current) return;
		hasChangedRef.current = true;
		pendingWriteRef.current = storedPrefs;
		if (writeTimerRef.current !== null) window.clearTimeout(writeTimerRef.current);
		writeTimerRef.current = window.setTimeout(flushPendingWrite, PREFS_WRITE_DEBOUNCE_MS);
	}, [storedPrefs, flushPendingWrite]);

	useEffect(() => {
		window.addEventListener("pagehide", flushPendingWrite);
		return () => {
			window.removeEventListener("pagehide", flushPendingWrite);
			flushPendingWrite();
		};
	}, [flushPendingWrite]);

	useLayoutEffect(() => {
		document.documentElement.setAttribute("data-theme", prefs.theme);
	}, [prefs.theme]);

	const value = useMemo<PreferencesContextValue>(
		() => ({ prefs, lastLocation, patchPrefs, setLastLocation }),
		[prefs, lastLocation, patchPrefs, setLastLocation],
	);

	return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
	const ctx = useContext(PreferencesContext);
	if (!ctx) throw new Error("usePreferences must be used within PreferencesProvider");
	return ctx;
}
