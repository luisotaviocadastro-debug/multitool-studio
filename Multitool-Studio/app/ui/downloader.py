from PySide6.QtCore import QThreadPool
from PySide6.QtWidgets import (
    QComboBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from app.core.task_engine import TaskEngine, TaskRecord
from app.core.youtube_engine import YoutubeEngine
from app.workers.download_worker import DownloadWorker


class DownloaderWidget(QWidget):
    def __init__(self, ctx: dict, task_engine: TaskEngine, thread_pool: QThreadPool) -> None:
        super().__init__()
        self.ctx = ctx
        self.task_engine = task_engine
        self.thread_pool = thread_pool

        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(12)

        title = QLabel("YouTube Downloader (yt-dlp)")
        title.setStyleSheet("font-size: 20px; font-weight: 700;")
        layout.addWidget(title)

        url_row = QHBoxLayout()
        self.url_input = QLineEdit()
        self.url_input.setPlaceholderText("https://www.youtube.com/watch?v=...")
        inspect_btn = QPushButton("Consultar URL")
        inspect_btn.clicked.connect(self.inspect_url)
        url_row.addWidget(self.url_input, 1)
        url_row.addWidget(inspect_btn)
        layout.addLayout(url_row)

        self.info_label = QLabel("Cole uma URL autorizada e clique em Consultar URL.")
        self.info_label.setStyleSheet("color: #949CAE;")
        layout.addWidget(self.info_label)

        opts_row = QHBoxLayout()
        self.mode_combo = QComboBox()
        self.mode_combo.addItems(["video", "audio"])
        self.fmt_combo = QComboBox()
        self.fmt_combo.addItems(["mp4", "mkv", "webm", "mp3", "m4a", "wav"])
        opts_row.addWidget(QLabel("Modo:"))
        opts_row.addWidget(self.mode_combo)
        opts_row.addWidget(QLabel("Formato:"))
        opts_row.addWidget(self.fmt_combo)
        opts_row.addStretch(1)
        layout.addLayout(opts_row)

        self.progress_bar = QProgressBar()
        self.status_label = QLabel("Pronto")
        dl_btn = QPushButton("Iniciar download")
        dl_btn.setObjectName("PrimaryButton")
        dl_btn.clicked.connect(self.start_download)

        layout.addWidget(self.progress_bar)
        layout.addWidget(self.status_label)
        layout.addWidget(dl_btn)
        layout.addStretch(1)

    def inspect_url(self) -> None:
        tools = self.ctx["config_service"].detect_tools()
        ytdlp_path = tools["yt-dlp"]["path"]
        if not ytdlp_path:
            QMessageBox.critical(self, "Downloader", "yt-dlp não encontrado.")
            return
        try:
            info = YoutubeEngine(ytdlp_path).inspect_url(self.url_input.text())
            self.info_label.setText(f"{info.get('title', 'Sem título')} · {info.get('channel', 'Canal')}")
        except Exception as exc:
            QMessageBox.warning(self, "Downloader", str(exc))

    def start_download(self) -> None:
        tools = self.ctx["config_service"].detect_tools()
        ytdlp_path = tools["yt-dlp"]["path"]
        ffmpeg_path = tools["ffmpeg"]["path"]
        if not ytdlp_path:
            QMessageBox.critical(self, "Downloader", "yt-dlp não encontrado.")
            return

        url = self.url_input.text().strip()
        mode = self.mode_combo.currentText()
        fmt = self.fmt_combo.currentText()
        template = self.ctx["dirs"]["downloads"] / "%(title)s.%(ext)s"

        task = TaskRecord(
            name=f"Download.{fmt}",
            tool="downloader",
            operation_type=f"Download {mode}",
            source_name=url,
            output_format=fmt,
            status="Em processamento",
        )
        self.task_engine.register(task)
        worker = DownloadWorker(task, ytdlp_path, ffmpeg_path, url, template, mode, fmt)
        worker.signals.progress.connect(lambda _id, pct, msg: (self.progress_bar.setValue(pct), self.status_label.setText(msg)))
        worker.signals.finished.connect(lambda _id, out, _ms: self.status_label.setText(f"Salvo em: {out}"))
        worker.signals.error.connect(lambda _id, err: self.status_label.setText(f"Erro: {err}"))
        self.thread_pool.start(worker)
