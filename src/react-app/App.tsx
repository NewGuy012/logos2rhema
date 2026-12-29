import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useState } from "react";

import type { RightRailTab } from "../shared/types";
import { WordPopoverProvider } from "./components/KoreanToken";
import { PassagePicker } from "./components/PassagePicker";
import { TopBar } from "./components/TopBar";
import { PanelStatus } from "./components/UiPrimitives";
import { PreferencesProvider, usePreferences } from "./context/PreferencesContext";
import { UserLibraryProvider, useUserLibrary } from "./context/UserLibraryContext";
import { useAppRouter } from "./hooks/useAppRouter";

const HomePage = lazy(() => import("./components/HomePage").then((m) => ({ default: m.HomePage })));
const ReaderView = lazy(() =>
	import("./components/ReaderView").then((m) => ({ default: m.ReaderView })),
);
const MemorizePage = lazy(() =>
	import("./components/MemorizePage").then((m) => ({ default: m.MemorizePage })),
);

function AppShell() {
	const { prefs, lastLocation, patchPrefs } = usePreferences();
	const { readingRibbon } = useUserLibrary();
	const { route, view, bookNumber, chapter, navigateTo, goHome, openMemorize } = useAppRouter(
		lastLocation.bookNumber,
		lastLocation.chapter,
	);
	const [pickerOpen, setPickerOpen] = useState(false);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setPickerOpen((prev) => !prev);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const handleJumpToReadingRibbon = useCallback(() => {
		if (!readingRibbon) return;
		navigateTo(readingRibbon.bookNumber, readingRibbon.chapter, readingRibbon.verse);
	}, [readingRibbon, navigateTo]);

	const handleOpenFromHome = useCallback(
		(
			targetBook: number,
			targetChapter: number,
			verse?: number,
			options?: { rightRailTab?: RightRailTab },
		) => {
			if (options?.rightRailTab) patchPrefs({ rightRailTab: options.rightRailTab });
			navigateTo(targetBook, targetChapter, verse);
		},
		[navigateTo, patchPrefs],
	);

	return (
		<div
			className="app-shell"
			style={{ "--reader-scale": String(prefs.fontScale) } as CSSProperties}
			data-font-scale={prefs.fontScale}
			data-font-weight={prefs.fontWeight}
			data-en-font={prefs.enFontStyle}
			data-ko-font={prefs.koFontStyle}
		>
			<TopBar
				activeView={view}
				lastBookNumber={bookNumber}
				lastChapter={chapter}
				onGoHome={goHome}
				onJumpToRibbon={handleJumpToReadingRibbon}
				onOpenMemorize={openMemorize}
				onOpenPassage={navigateTo}
				onOpenSearch={() => setPickerOpen(true)}
			/>

			<Suspense fallback={<PanelStatus loading loadingText="Loading..." />}>
				{route.view === "home" ? (
					<HomePage onOpenMemorize={openMemorize} onOpenPassage={handleOpenFromHome} />
				) : route.view === "memorize" ? (
					<MemorizePage />
				) : (
					<ReaderView
						bookNumber={route.bookNumber}
						chapter={route.chapter}
						routeVerse={route.verse}
						pickerOpen={pickerOpen}
						onOpenPicker={() => setPickerOpen(true)}
						onNavigate={navigateTo}
					/>
				)}
			</Suspense>

			<PassagePicker
				isOpen={pickerOpen}
				currentBookNumber={bookNumber}
				currentChapter={chapter}
				currentVerse={lastLocation.verse}
				onClose={() => setPickerOpen(false)}
				onNavigate={navigateTo}
			/>
		</div>
	);
}

export default function App() {
	return (
		<PreferencesProvider>
			<UserLibraryProvider>
				<WordPopoverProvider>
					<AppShell />
				</WordPopoverProvider>
			</UserLibraryProvider>
		</PreferencesProvider>
	);
}
