from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

SCRIPT_PATH = Path(__file__).resolve().parent.parent / "scripts" / "generate-krv-audio.py"
SPEC = importlib.util.spec_from_file_location("generate_krv_audio", SCRIPT_PATH)
assert SPEC is not None and SPEC.loader is not None
tts = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = tts
SPEC.loader.exec_module(tts)


class GenerateKrvAudioTests(unittest.TestCase):
    def test_format_chapter_header(self) -> None:
        self.assertEqual(tts.format_chapter_header("PSA", "시편", 23), "시편 23편.")
        self.assertEqual(tts.format_chapter_header("GEN", "창세기", 1), "창세기 1장.")

    def test_normalize_krv_text(self) -> None:
        self.assertIsNone(tts.normalize_krv_text("   "))
        self.assertIsNone(tts.normalize_krv_text("(없음)"))
        self.assertEqual(tts.normalize_krv_text("하나님이 계시니라 (셀라)"), "하나님이 계시니라.")
        self.assertEqual(tts.normalize_krv_text("므두셀라가 살았고"), "므두셀라가 살았고.")
        self.assertEqual(
            tts.normalize_krv_text("그의(다윗의)말이라"),
            "그의, 다윗의 말이라.",
        )
        self.assertEqual(tts.normalize_krv_text("「빛이 있으라」―"), "'빛이 있으라'.")

    def test_split_korean_chunks_respects_max_len(self) -> None:
        short = "태초에 하나님이 천지를 창조하시니라."
        self.assertEqual(tts.split_korean_chunks(short), [short])

        long_verse = (
            "이러므로 사람이 부모를 떠나 그 아내와 합하여 그 둘이 한 몸이 될지니라. "
            "이는 비밀이라 내가 그리스도와 교회에 대하여 말하노라. "
            "그러나 너희도 각각 자기의 아내 사랑하기를 자기 같이 하고 아내도 그 남편을 경외하라."
        )
        chunks = tts.split_korean_chunks(long_verse, max_len=60)
        self.assertGreaterEqual(len(chunks), 3)
        for chunk in chunks:
            self.assertLessEqual(len(chunk), 61)
            self.assertTrue(chunk.strip())

    def test_trim_silence_and_master_chapter_audio(self) -> None:
        sr = 16_000
        lead = np.zeros(4_000, dtype=np.float32)
        tone = 0.2 * np.sin(2 * np.pi * 440 * np.arange(8_000, dtype=np.float32) / sr)
        tail = np.zeros(4_000, dtype=np.float32)
        trimmed = tts.trim_silence(np.concatenate([lead, tone, tail]), sr)
        self.assertLess(trimmed.size, 12_000)
        self.assertGreater(trimmed.size, 7_500)

        mastered, rms_db, peak_db = tts.master_chapter_audio([tone])
        self.assertEqual(mastered.size, tone.size)
        self.assertLessEqual(peak_db, -0.99)
        self.assertGreater(rms_db, -30.0)

    def test_finalize_chapter_monotonic_timings(self) -> None:
        sr = 8_000
        header_pcm = 0.1 * np.ones(int(0.5 * sr), dtype=np.float32)
        v1_pcm = 0.1 * np.ones(int(0.6 * sr), dtype=np.float32)
        v2_pcm = 0.1 * np.ones(int(0.4 * sr), dtype=np.float32)
        verses = [
            tts.VerseJob(verse=1, spoken_text="하나.", chunks=["하나."]),
            tts.VerseJob(verse=2, spoken_text="둘.", chunks=["둘."]),
        ]
        cfg = tts.SynthConfig(
            steps=10,
            speed=0.95,
            verse_pause_sec=0.3,
            header_pause_sec=0.6,
            bitrate_kbps=96,
        )
        with tempfile.TemporaryDirectory() as tmp:
            out_mp3 = Path(tmp) / "RUT" / "1.mp3"
            with mock.patch.object(tts, "encode_cbr_mp3", return_value=2048):
                timings, metrics = tts.finalize_chapter_from_raw_chunks(
                    [header_pcm, v1_pcm, v2_pcm],
                    sr,
                    usfm="RUT",
                    chapter=1,
                    verses=verses,
                    header_text="룻기 1장.",
                    cfg=cfg,
                    mp3_path=out_mp3,
                )
        self.assertEqual(list(timings.keys()), ["1", "2"])
        self.assertLess(timings["1"], timings["2"])
        self.assertEqual(metrics["mp3Bytes"], 2048)

        with tempfile.TemporaryDirectory() as tmp:
            out_mp3 = Path(tmp) / "RUT" / "1.mp3"
            too_short = 0.1 * np.ones(int(0.05 * sr), dtype=np.float32)
            with self.assertRaisesRegex(RuntimeError, "too short"):
                tts.finalize_chapter_from_raw_chunks(
                    [header_pcm, too_short],
                    sr,
                    usfm="RUT",
                    chapter=1,
                    verses=verses[:1],
                    header_text="룻기 1장.",
                    cfg=cfg,
                    mp3_path=out_mp3,
                )

    def test_load_job_manifest_requires_book_ko(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.json"
            manifest.write_text(
                json.dumps({"books": {"RUT": {"bookKo": "룻기", "chapters": [1, 2]}}}),
                encoding="utf-8",
            )
            usfms, names, chapters = tts.load_job_manifest(manifest)
            self.assertEqual(usfms, ["RUT"])
            self.assertEqual(names, {"RUT": "룻기"})
            self.assertEqual(chapters, {"RUT": {1, 2}})

            bad = Path(tmp) / "bad.json"
            bad.write_text(json.dumps({"books": {"RUT": {"chapters": [1]}}}), encoding="utf-8")
            with self.assertRaises(SystemExit):
                tts.load_job_manifest(bad)

    def test_chapter_recorder_flushes_book_and_summary(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            timings_dir = root / "timings"
            report_path = root / "report.json"
            job = tts.ChapterJob(
                usfm="JUD",
                book_ko="유다서",
                chapter=1,
                verses=[tts.VerseJob(verse=1, spoken_text="유다.", chunks=["유다."])],
                total_verses=25,
            )
            recorder = tts.ChapterRecorder(
                [job], timings_dir, report_path, preserve_existing_timings=True
            )
            recorder.record_success(
                1,
                "JUD",
                1,
                25,
                {"1": 1.2, "2": 2.4},
                {
                    "duration": 10.5,
                    "versesSynthesized": 25,
                    "headerText": "유다서 1장.",
                    "v1Start": 1.2,
                    "rmsDbfs": -19.0,
                    "peakDbfs": -1.0,
                    "mp3Bytes": 4096,
                },
                1.5,
            )
            recorder.flush_and_write_summary({"device": "cpu"})

            timing_data = json.loads((timings_dir / "JUD.json").read_text(encoding="utf-8"))
            self.assertEqual(timing_data["chapters"]["1"], {"1": 1.2, "2": 2.4})
            report = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertEqual(report["summary"]["completedInRun"], 1)
            self.assertEqual(report["summary"]["errorsInRun"], 0)
            self.assertEqual(report["chapters"]["JUD:1"]["status"], "ok")


if __name__ == "__main__":
    unittest.main()
