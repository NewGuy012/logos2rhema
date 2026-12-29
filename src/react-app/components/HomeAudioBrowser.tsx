import { useCallback } from "react";

import { hasVerseTimings, SUPERTONIC_COMPACT_BADGE } from "../../shared/audio-timings";
import { getAdjacentChapter } from "../../shared/books";
import { CANONICAL_BIBLES } from "../../shared/translations";
import type { TranslationLanguage } from "../../shared/types";
import { usePreferences } from "../context/PreferencesContext";
import { useChapterAudioTracks, useHumanAudio } from "../hooks/useHumanAudio";
import {
	AudioLanguageToggle,
	AudioSpeedSelect,
	AudioStatusNotice,
	AudioTransportControls,
	ConnectedAudioScrubber,
	ConnectedAudioTime,
} from "./AudioShared";
import { HomePassageBar, usePassageSelection } from "./HomeStudyShared";
import { Headphones } from "./Icons";

interface HomeAudioBrowserProps {
	initialBookNumber: number;
	initialChapter: number;
	onOpenPassage: (bookNumber: number, chapter: number, verse?: number) => void;
}

export function HomeAudioBrowser({
	initialBookNumber,
	initialChapter,
	onOpenPassage,
}: HomeAudioBrowserProps) {
	const {
		book: currentBook,
		chapter,
		selectPassage,
	} = usePassageSelection(initialBookNumber, initialChapter);
	const { prefs, patchPrefs } = usePreferences();
	const { tracks, loadingTracks, trackError, retryTracks } = useChapterAudioTracks(
		currentBook.usfm,
		chapter,
		true,
		prefs.audioLang,
	);

	const handleChapterEnded = useCallback(() => {
		const next = getAdjacentChapter(currentBook.number, chapter, 1);
		if (!next) return false;
		selectPassage(next.bookNumber, next.chapter);
		return true;
	}, [currentBook.number, chapter, selectPassage]);

	const handleLangChange = useCallback(
		(audioLang: TranslationLanguage) => patchPrefs({ audioLang }),
		[patchPrefs],
	);
	const handleRateChange = useCallback(
		(playbackRate: number) => patchPrefs({ playbackRate }),
		[patchPrefs],
	);

	const audio = useHumanAudio({
		tracks,
		chapterKey: `${currentBook.usfm}:${chapter}`,
		isLoadingTracks: loadingTracks,
		preferredLang: prefs.audioLang,
		onPreferredLangChange: handleLangChange,
		playbackRate: prefs.playbackRate,
		onPlaybackRateChange: handleRateChange,
		visibleVerse: 1,
		autoSync: false,
		isolateTime: true,
		onChapterEnded: handleChapterEnded,
	});

	const activeLangCode = CANONICAL_BIBLES[audio.preferredLang].code;
	const hasTimings = hasVerseTimings(audio.activeTrack?.verseTimings);

	return (
		<div className="home-study-browser">
			<div className="home-study-card home-study-toolbar">
				<HomePassageBar
					bookNumber={currentBook.number}
					chapter={chapter}
					onChangePassage={selectPassage}
					onOpenInReader={() =>
						onOpenPassage(currentBook.number, chapter, audio.activeVerse ?? undefined)
					}
				/>
			</div>

			<section className="home-study-card home-audio-card" aria-label="Chapter audio player">
				<div className="home-audio-title-group">
					<div className="home-audio-eyebrow">
						<Headphones size={13} />
						<span>Chapter Audio</span>
						{audio.activeTrack?.isAiGenerated && (
							<span className="home-study-badge" lang="ko">
								{SUPERTONIC_COMPACT_BADGE}
							</span>
						)}
						{hasTimings && <span className="home-study-badge">Verse-synced</span>}
					</div>
					<h3 className="home-study-passage-title">
						{currentBook.en} {chapter}{" "}
						<span className="home-continue-ko" lang="ko">
							· {currentBook.ko} {chapter}장
						</span>
					</h3>
					{audio.activeTrack && <p className="home-audio-track-label">{audio.activeTrack.label}</p>}
				</div>

				<div className="home-audio-controls">
					<div className="home-audio-row">
						<AudioLanguageToggle
							preferredLang={audio.preferredLang}
							onSelectLanguage={audio.selectLanguage}
						/>

						<AudioTransportControls
							className="home-audio-transport"
							activeTrack={audio.activeTrack}
							activeLangCode={activeLangCode}
							isPlaying={audio.isPlaying}
							isLoading={audio.isLoading || loadingTracks}
							errorMessage={audio.errorMessage}
							onSkipBy={audio.skipBy}
							onTogglePlay={audio.togglePlay}
						/>

						<div className="home-audio-meta">
							<ConnectedAudioTime timeStore={audio.timeStore} kind="current" />
							<AudioSpeedSelect
								playbackRate={audio.playbackRate}
								onChangeSpeed={audio.setPlaybackRate}
							/>
							<ConnectedAudioTime timeStore={audio.timeStore} kind="duration" />
						</div>
					</div>

					{audio.activeTrack && !audio.errorMessage && (
						<div className="home-audio-scrubber">
							<ConnectedAudioScrubber timeStore={audio.timeStore} onSeek={audio.seekTo} />
						</div>
					)}

					<AudioStatusNotice
						trackError={trackError}
						onRetryTracks={retryTracks}
						errorMessage={audio.errorMessage}
						isLoadingTracks={loadingTracks}
						activeTrack={audio.activeTrack}
						activeLangCode={activeLangCode}
						preferredLang={audio.preferredLang}
						tracks={tracks}
						onSelectLanguage={audio.selectLanguage}
						wrapClassName="home-audio-unavailable"
					/>

					{audio.activeTrack && !audio.errorMessage && audio.isPlaying && audio.activeVerse && (
						<div className="home-audio-live">
							<button
								type="button"
								className="verse-ref-chip"
								onClick={() =>
									onOpenPassage(currentBook.number, chapter, audio.activeVerse ?? undefined)
								}
							>
								Playing v.{audio.activeVerse} · Open verse
							</button>
						</div>
					)}
				</div>
			</section>
		</div>
	);
}
