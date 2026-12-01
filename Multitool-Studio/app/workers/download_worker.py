import time
from pathlib import Path
from PySide6.QtCore import QRunnable

from app.core.task_engine import TaskRecord
from app.core.youtube_engine import YoutubeEngine
from app.workers.gif_worker import WorkerSignals


class DownloadWorker(QRunnable):
    def __init__(
        self,
        task: TaskRecord,
        ytdlp_path: str,
        ffmpeg_path: str,
        url: str,
        output_template: Path,
        mode: str,
        output_format: str,
        quality_height=None,
    ) -> None:
        super().__init__()
        self.task = task
        self.ytdlp_path = ytdlp_path
        self.ffmpeg_path = ffmpeg_path
        self.url = url
        self.output_template = output_template
        self.mode = mode
        self.output_format = output_format
        self.quality_height = quality_height
        self.signals = WorkerSignals()

    def run(self) -> None:
        started = time.monotonic()
        try:
            engine = YoutubeEngine(self.ytdlp_path, self.ffmpeg_path)
            engine.download(
                raw_url=self.url,
                output_template=self.output_template,
                mode=self.mode,
                output_format=self.output_format,
                quality_height=self.quality_height,
                cancel_event=self.task.cancel_event,
                progress_cb=lambda pct, msg: self.signals.progress.emit(self.task.id, pct, msg),
            )
            elapsed_ms = int((time.monotonic() - started) * 1000)
            self.signals.finished.emit(self.task.id, str(self.output_template.parent), elapsed_ms)
        except InterruptedError:
            self.signals.cancelled.emit(self.task.id)
        except Exception as exc:
            self.signals.error.emit(self.task.id, str(exc))
