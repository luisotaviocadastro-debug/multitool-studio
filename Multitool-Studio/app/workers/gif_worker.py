import time
from PySide6.QtCore import QObject, QRunnable, Signal

from app.core.gif_engine import GifEngine, GifSlideSpec
from app.core.task_engine import TaskRecord


class WorkerSignals(QObject):
    progress = Signal(str, int, str)
    finished = Signal(str, str, int)
    error = Signal(str, str)
    cancelled = Signal(str)


class GifWorker(QRunnable):
    def __init__(self, task: TaskRecord, slides: list[GifSlideSpec], output_path, options: dict) -> None:
        super().__init__()
        self.task = task
        self.slides = slides
        self.output_path = output_path
        self.options = options
        self.signals = WorkerSignals()

    def run(self) -> None:
        started = time.monotonic()
        try:
            engine = GifEngine()
            engine.generate_gif(
                slides=self.slides,
                output_path=self.output_path,
                width=self.options.get("width", 640),
                height=self.options.get("height", 480),
                framing_mode=self.options.get("framing_mode", "fit"),
                resize_method=self.options.get("resize_method", "lanczos"),
                speed_multiplier=self.options.get("speed_multiplier", 1.0),
                loop_count=self.options.get("loop_count", 0),
                max_colors=self.options.get("max_colors", 256),
                cancel_event=self.task.cancel_event,
                progress_cb=lambda pct, msg: self.signals.progress.emit(self.task.id, pct, msg),
            )
            elapsed_ms = int((time.monotonic() - started) * 1000)
            self.signals.finished.emit(self.task.id, str(self.output_path), elapsed_ms)
        except InterruptedError:
            self.signals.cancelled.emit(self.task.id)
        except Exception as exc:
            self.signals.error.emit(self.task.id, str(exc))
