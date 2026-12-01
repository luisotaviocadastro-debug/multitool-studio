import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.core.ffmpeg_engine import FFmpegEngine
from app.core.task_engine import TaskEngine, TaskRecord
from app.services.config_service import ConfigService
from app.services.history_service import HistoryService
from app.utils.paths import resolve_output_file, sanitize_filename
from app.utils.validators import validate_http_url


class MultitoolCoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["MULTITOOL_HOME"] = self.tmp.name

    def tearDown(self) -> None:
        os.environ.pop("MULTITOOL_HOME", None)
        self.tmp.cleanup()

    def test_sanitize_and_collision_rename(self) -> None:
        self.assertEqual(sanitize_filename('video<>:"/\\|?*.mp4'), "video_________.mp4")
        out_dir = Path(self.tmp.name) / "out"
        first = resolve_output_file(out_dir, "teste", "gif", "rename")
        first.write_bytes(b"GIF89a")
        second = resolve_output_file(out_dir, "teste", "gif", "rename")
        self.assertEqual(second.name, "teste_1.gif")

    def test_url_validator(self) -> None:
        self.assertEqual(
            validate_http_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        )
        with self.assertRaises(ValueError):
            validate_http_url("ftp://example.com/file.mp4")
        with self.assertRaises(ValueError):
            validate_http_url("--exec-malicious")

    def test_config_persistence_and_history_sqlite(self) -> None:
        cfg_srv = ConfigService()
        cfg = cfg_srv.load()
        cfg["processing"]["max_concurrent_tasks"] = 3
        cfg_srv.save(cfg)
        reloaded = cfg_srv.load()
        self.assertEqual(reloaded["processing"]["max_concurrent_tasks"], 3)

        hist = HistoryService()
        hist.add_record(
            "task-1",
            "2026-12-01T12:00:00",
            "gif",
            "frames",
            "demo.gif",
            "gif",
            "output/GIFs/demo.gif",
            "Concluída",
            450,
            10240,
        )
        rows = hist.list_records()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["output_name"], "demo.gif")

    def test_ffmpeg_command_builder_and_task_cancel(self) -> None:
        engine = FFmpegEngine("/usr/bin/ffmpeg")
        cmd = engine.build_command(
            Path("in.mp4"),
            Path("out.mp3"),
            audio_codec="libmp3lame",
            audio_only=True,
            audio_bitrate="320k",
        )
        self.assertIn("-vn", cmd)
        self.assertIn("libmp3lame", cmd)

        te = TaskEngine()
        t = TaskRecord("job", "converter", "Conversão", "in.mp4", "mp3")
        te.register(t)
        self.assertTrue(te.cancel(t.id))
        self.assertTrue(t.cancel_event.is_set())


if __name__ == "__main__":
    unittest.main()
