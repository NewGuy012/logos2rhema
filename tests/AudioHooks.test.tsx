import "./dom";

import { afterEach, describe, expect, it, mock } from "bun:test";

import { act } from "react";

import { AudioControlRail } from "../src/react-app/components/AudioControlRail";
import { FloatingBottomBar } from "../src/react-app/components/FloatingBottomBar";
import { useHumanAudio } from "../src/react-app/hooks/useHumanAudio";
import { useDismissListeners } from "../src/react-app/hooks/usePopover";
import { useVerseAudio } from "../src/react-app/hooks/useVerseAudio";
import { claimAudioPlayback, releaseAudioPlayback } from "../src/react-app/lib/audio";
import { speakKoreanWord, stopKoreanSpeech } from "../src/react-app/lib/speech";
import { SUPERTONIC_MOBILE_BADGE, SUPERTONIC_TRACK_ATTRIBUTION } from "../src/shared/audio-timings";
import type { AudioTrackOption } from "../src/shared/types";
import {
	cleanupDom,
	createReaderFetchHandler,
	fireClick,
	getButton,
	installMockAudio,
	makeMockTimeStore,
	makeSupertonicTrack,
	noop,
	render,
	renderHook,
	setInputValue,
	setupMockKoreanSpeech,
	submitForm,
	waitUntil,
	withMockFetch,
} from "./setup";

const baseAudioProps = {
	bookEn: "Genesis",
	bookKo: "창세기",
	chapter: 1,
	hasPrev: false,
	hasNext: true,
	tracks: [],
	preferredLang: "ko" as const,
	activeTrack: null,
	isPlaying: false,
	isLoading: false,
	timeStore: makeMockTimeStore(0, 120),
	playbackRate: 1,
	errorMessage: null,
	onPrevChapter: noop,
	onNextChapter: noop,
	onOpenPicker: noop,
	onTogglePlay: noop,
	onSeek: noop,
	onSkipBy: noop,
	onSelectLanguage: noop,
	onChangeSpeed: noop,
};

describe("Audio Controls, Playback Coordinator & Speech Hooks", () => {
	afterEach(cleanupDom);

	it("renders audio controls/speed menu and verifies useHumanAudio auto-advance, active-lang stability, deferred seek, and URL safety", () => {
		const onChangeSpeed = mock((_r: number) => {});
		const onSkipBy = mock((_d: number) => {});
		const track = makeSupertonicTrack("/api/audio/krv/JHN/3", { 1: 2.3, 12: 34.5, 16: 48.2 });

		const bar = render(
			<FloatingBottomBar
				{...baseAudioProps}
				tracks={[track]}
				activeTrack={track}
				isPlaying={true}
				timeStore={makeMockTimeStore(15, 120)}
				dictionaryOpen={false}
				onToggleDictionary={noop}
				onSkipBy={onSkipBy}
			/>,
		);
		expect(bar.container.querySelector(".quick-strip-ai-badge")?.textContent).toBe(
			SUPERTONIC_MOBILE_BADGE,
		);
		const barPlayLabel = bar.container.querySelector(".pill-audio-btn .audio-btn-label");
		expect(barPlayLabel?.getAttribute("data-sizer")).toBe("Listen");
		expect(barPlayLabel?.textContent).toBe("Pause");
		fireClick(getButton(bar.container, "Rewind 10 seconds"));
		fireClick(getButton(bar.container, "Forward 10 seconds"));
		expect(onSkipBy).toHaveBeenNthCalledWith(1, -10);
		expect(onSkipBy).toHaveBeenNthCalledWith(2, 10);

		const railProps = {
			...baseAudioProps,
			tracks: [track],
			activeTrack: track,
			timeStore: makeMockTimeStore(35, 120),
			visibleVerse: 16,
			activeVerse: 12,
			autoSync: true,
			isFollowingAudio: false,
			onChangeSpeed,
			onToggleAutoSync: noop,
			onSyncToVisibleVerse: noop,
			onFollowActiveVerse: noop,
		};
		const rail = render(<AudioControlRail {...railProps} isPlaying={false} />);
		const railPlayLabel = rail.container.querySelector(".rail-play-btn .audio-btn-label");
		expect(railPlayLabel?.getAttribute("data-sizer")).toBe("Pause");
		expect(railPlayLabel?.textContent).toBe("Play");
		rail.rerender(<AudioControlRail {...railProps} isPlaying={true} />);
		expect(railPlayLabel?.getAttribute("data-sizer")).toBe("Pause");
		expect(railPlayLabel?.textContent).toBe("Pause");
		expect(rail.container.querySelector(".rail-track-caption")?.textContent).toContain(
			SUPERTONIC_TRACK_ATTRIBUTION,
		);
		fireClick(getButton(rail.container, "Playback speed"));
		const speedMenu = document.body.querySelector('.speed-menu[role="dialog"]') as ParentNode;
		const speedInput = speedMenu.querySelector(
			'input[aria-label="Custom playback speed (0.1 to 2.0)"]',
		) as HTMLInputElement;
		setInputValue(speedInput, "0.05");
		submitForm(speedMenu.querySelector("form.speed-menu-custom")!);
		expect(speedInput.getAttribute("aria-invalid")).toBe("true");
		setInputValue(speedInput, "0.85");
		submitForm(speedMenu.querySelector("form.speed-menu-custom")!);
		expect(onChangeSpeed).toHaveBeenCalledWith(0.85);

		// Hook regressions: active-language re-click doesn't reset time, auto-advance survives isLoadingTracks
		const mockAudio = installMockAudio();
		const nextTrack = makeSupertonicTrack("/api/audio/krv/JHN/4", { 1: 1.0 });
		const hook = renderHook(
			(props: { tracks: AudioTrackOption[]; isLoadingTracks: boolean }) =>
				useHumanAudio({
					tracks: props.tracks,
					isLoadingTracks: props.isLoadingTracks,
					visibleVerse: 16,
					autoSync: true,
					onChapterEnded: () => true,
				}),
			{ tracks: [track] as AudioTrackOption[], isLoadingTracks: false },
		);

		act(() => {
			hook.result.current.togglePlay();
		});
		expect(mockAudio.getCurrentTime()).toBe(48.2);

		// Clicking already-active language ("ko") must NOT reset currentTime or stall
		act(() => {
			hook.result.current.selectLanguage("ko");
		});
		expect(mockAudio.getCurrentTime()).toBe(48.2);
		expect(hook.result.current.isPlaying).toBe(true);

		// Chapter ended -> tracks momentarily empty while loading -> new chapter arrives -> auto-plays!
		const playsBeforeAdvance = mockAudio.latest().playCalls;
		act(() => {
			mockAudio.emit("ended");
		});
		hook.rerender({ tracks: [], isLoadingTracks: true });
		hook.rerender({ tracks: [nextTrack], isLoadingTracks: false });
		expect(mockAudio.latest().playCalls).toBeGreaterThan(playsBeforeAdvance);
		expect(mockAudio.latest().src).toBe("/api/audio/krv/JHN/4");

		// Switching timed KO -> untimed EN with autoSync must NOT freeze timeupdate at 0:00
		const enTrack = {
			id: "esv-api:JHN:4",
			label: "ESV",
			language: "en" as const,
			url: "https://audio.esv.org/hw/jhn4.mp3",
		};
		hook.rerender({ tracks: [nextTrack, enTrack], isLoadingTracks: false });
		act(() => {
			hook.result.current.selectLanguage("en");
		});
		act(() => {
			mockAudio.latest().currentTime = 12.5;
			mockAudio.emit("timeupdate");
		});
		expect(hook.result.current.currentTime).toBe(12.5);

		// jumpToVerse reloads an errored media element before retrying playback, and surfaces renderer errors accurately
		act(() => {
			hook.result.current.selectLanguage("ko");
		});
		act(() => {
			hook.result.current.pause();
			mockAudio.latest().error = {
				code: 3,
				message: "PipelineStatus::AUDIO_RENDERER_ERROR: audio render error",
			};
			mockAudio.emit("error");
		});
		expect(hook.result.current.errorMessage).toBe(
			"Audio output failed. Check system sound and tap Play to retry.",
		);
		act(() => {
			mockAudio.latest().error = { code: 2 };
			mockAudio.emit("error");
		});
		expect(hook.result.current.errorMessage).toBe(
			"Audio stream could not be loaded for this chapter.",
		);
		const loadsBeforeJump = mockAudio.latest().loadCalls;
		act(() => {
			expect(hook.result.current.jumpToVerse(1)).toBe(true);
		});
		expect(mockAudio.latest().loadCalls).toBe(loadsBeforeJump + 1);
		expect(mockAudio.latest().error).toBeNull();

		// Rejects unsafe track URL
		const unsafe = renderHook(() =>
			useHumanAudio({
				tracks: [{ id: "bad", label: "Bad", language: "ko", url: "javascript:alert(1)" }],
			}),
		);
		expect(unsafe.result.current.errorMessage).toBe("Audio stream URL was rejected.");

		// Deferred seek when readyState === 0
		mockAudio.restore();
		const deferred = installMockAudio({ readyState: 0 });
		const dHook = renderHook(() =>
			useHumanAudio({ tracks: [track], visibleVerse: 16, autoSync: true }),
		);
		act(() => {
			dHook.result.current.togglePlay();
		});
		expect(deferred.getCurrentTime()).toBe(0);
		act(() => {
			deferred.emit("loadedmetadata");
		});
		expect(deferred.getCurrentTime()).toBe(48.2);
	});

	it("enforces mutual-exclusion audio claims, resize dismiss, speech supersede/canceled events, and useVerseAudio error recovery", async () => {
		const idA = Symbol("a");
		const idB = Symbol("b");
		const stopA = mock(() => {});
		const stopB = mock(() => {});
		claimAudioPlayback(idA, stopA);
		claimAudioPlayback(idB, stopB);
		expect(stopA).toHaveBeenCalledTimes(1);
		expect(stopB).not.toHaveBeenCalled();
		releaseAudioPlayback(idA);
		claimAudioPlayback(Symbol("c"), noop);
		expect(stopB).toHaveBeenCalledTimes(1);

		const onDismiss = mock(() => {});
		renderHook(() => {
			useDismissListeners(true, { onDismiss, onResize: true });
		});
		act(() => {
			window.dispatchEvent(new window.Event("resize"));
		});
		expect(onDismiss).toHaveBeenCalledTimes(1);

		const speech = setupMockKoreanSpeech({ autoComplete: false });
		const firstEnd = mock(() => {});
		const secondEnd = mock(() => {});
		const secondErr = mock(() => {});
		speakKoreanWord("태초", { onEnd: firstEnd });
		speakKoreanWord("빛", { onEnd: secondEnd, onError: secondErr });
		expect(firstEnd).toHaveBeenCalledTimes(1);
		speech.getLastUtterance()!.onerror?.({ error: "canceled" });
		expect(secondErr).not.toHaveBeenCalled();
		expect(secondEnd).toHaveBeenCalledTimes(1);
		stopKoreanSpeech();

		// useVerseAudio reloads an errored media element on same-chapter retry
		const mockAudio = installMockAudio();
		await withMockFetch(
			createReaderFetchHandler({
				audio: () =>
					Response.json({
						tracks: [makeSupertonicTrack("/api/audio/krv/JHN/3", { 16: 12.0, 17: 20.0 })],
					}),
			}),
			async () => {
				const hook = renderHook(() => useVerseAudio());
				act(() => {
					hook.result.current.togglePlay({ usfm: "JHN", chapter: 3, verseStart: 16 });
				});
				await waitUntil(() => expect(mockAudio.latest()?.paused).toBe(false));
				const loadsAfterFirst = mockAudio.latest().loadCalls;
				act(() => {
					mockAudio.latest().error = { code: 2 };
					hook.result.current.stop();
					hook.result.current.togglePlay({ usfm: "JHN", chapter: 3, verseStart: 16 });
				});
				await waitUntil(() => expect(mockAudio.latest().loadCalls).toBe(loadsAfterFirst + 1));
				expect(mockAudio.latest().error).toBeNull();
			},
		);
	});
});
