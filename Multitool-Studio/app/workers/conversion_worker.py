import time
from pathlib import Path
from PySide6.QtCore import QRunnable

from app.core.ffmpeg_engine import FFmpegEngine
from app.core.task_engine import TaskRecord
from app.workers.gif_worker import WorkerSignals


class ConversionWorker(QRunnable):
    def __init__(
        self,
        task: TaskRecord,
        ffmpeg_path: str,
        cmd: list[str],
        output_path: Path,
        duration_sec: float,
    ) -> None:
        super().__init__()
        self.task = task
        self.ffmpeg_path = ffmpeg_path
        self.cmd = cmd
        self.output_path = output_path
        self.duration_sec = duration_sec
        self.signals = WorkerSignals()

    def run(self) -> None:
        started = time.monotonic()
        try:
            engine = FFmpegEngine(self.ffmpeg_path)
            engine.convert(
                cmd=self.cmd,
                duration_sec=self.duration_sec,
                cancel_event=self.task.cancel_event,
                progress_cb=lambda pct, msg: self.signals.progress.emit(self.task.id, pct, msg),
            )
            elapsed_ms = int((time.monotonic() - started) * 1000)
            self.signals.finished.emit(self.task.id, str(self.output_path), elapsed_ms)
        except InterruptedError:
            self.signals.cancelled.emit(self.task.id)
        except Exception as exc:
            self.signals.error.emit(self.task.id, str(exc))
