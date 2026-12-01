from datetime import datetime
from pathlib import Path
from PySide6.QtCore import QThreadPool
from PySide6.QtWidgets import (
    QComboBox,
    QFileDialog,
    QHBoxLayout,
    QLabel,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from app.core.ffmpeg_engine import FFmpegEngine
from app.core.ffprobe_engine import FFprobeEngine
from app.core.task_engine import TaskEngine, TaskRecord
from app.utils.paths import resolve_output_file
from app.workers.conversion_worker import ConversionWorker


class ConverterWidget(QWidget):
    def __init__(self, ctx: dict, task_engine: TaskEngine, thread_pool: QThreadPool) -> None:
        super().__init__()
        self.ctx = ctx
        self.task_engine = task_engine
        self.thread_pool = thread_pool
        self.input_file: Path | None = None
        self.duration_sec = 0.0

        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(12)

        title = QLabel("Conversor de Arquivos (FFmpeg / FFprobe)")
        title.setStyleSheet("font-size: 20px; font-weight: 700;")
        layout.addWidget(title)

        pick_btn = QPushButton("Selecionar arquivo de mídia")
        pick_btn.clicked.connect(self.pick_file)
        self.file_label = QLabel("Nenhum arquivo selecionado")
        self.probe_label = QLabel("")
        self.probe_label.setStyleSheet("color: #949CAE;")

        row = QHBoxLayout()
        self.format_combo = QComboBox()
        self.format_combo.addItems(["mp4", "mkv", "mov", "avi", "webm", "mp3", "wav", "flac", "aac", "m4a", "ogg", "opus"])
        row.addWidget(QLabel("Formato de saída:"))
        row.addWidget(self.format_combo)
        row.addStretch(1)

        self.progress_bar = QProgressBar()
        self.status_label = QLabel("Aguardando arquivo")
        convert_btn = QPushButton("Converter")
        convert_btn.setObjectName("PrimaryButton")
        convert_btn.clicked.connect(self.start_conversion)

        layout.addWidget(pick_btn)
        layout.addWidget(self.file_label)
        layout.addWidget(self.probe_label)
        layout.addLayout(row)
        layout.addWidget(self.progress_bar)
        layout.addWidget(self.status_label)
        layout.addWidget(convert_btn)
        layout.addStretch(1)

    def pick_file(self) -> None:
        file_str, _ = QFileDialog.getOpenFileName(self, "Selecionar arquivo", "")
        if not file_str:
            return
        self.input_file = Path(file_str)
        self.file_label.setText(self.input_file.name)
        tools = self.ctx["config_service"].detect_tools()
        ffprobe_path = tools["ffprobe"]["path"]
        if ffprobe_path:
            try:
                info = FFprobeEngine(ffprobe_path).inspect(self.input_file)
                self.duration_sec = float(info.get("format", {}).get("duration", 0) or 0)
                fmt_name = info.get("format", {}).get("format_name", "desconhecido")
                self.probe_label.setText(f"Formato: {fmt_name} · Duração: {self.duration_sec:.1f}s")
            except Exception as exc:
                self.probe_label.setText(f"Falha no FFprobe: {exc}")

    def start_conversion(self) -> None:
        if not self.input_file:
            QMessageBox.warning(self, "Conversor", "Selecione um arquivo de entrada.")
            return
        tools = self.ctx["config_service"].detect_tools()
        ffmpeg_path = tools["ffmpeg"]["path"]
        if not ffmpeg_path:
            QMessageBox.critical(self, "Conversor", "FFmpeg não encontrado.")
            return

        fmt = self.format_combo.currentText()
        audio_only = fmt in {"mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma"}
        out_dir = self.ctx["dirs"]["audios" if audio_only else "videos"]
        out_path = resolve_output_file(out_dir, self.input_file.stem, fmt)

        engine = FFmpegEngine(ffmpeg_path)
        audio_codec = "libmp3lame" if fmt == "mp3" else "pcm_s16le" if fmt == "wav" else "flac" if fmt == "flac" else "aac"
        cmd = engine.build_command(
            self.input_file,
            out_path,
            audio_codec=audio_codec,
            audio_only=audio_only,
        )
        task = TaskRecord(
            name=out_path.name,
            tool="converter",
            operation_type=f"Conversão -> {fmt.upper()}",
            source_name=self.input_file.name,
            output_format=fmt,
            status="Em processamento",
        )
        self.task_engine.register(task)
        worker = ConversionWorker(task, ffmpeg_path, cmd, out_path, self.duration_sec)
        worker.signals.progress.connect(lambda _id, pct, msg: (self.progress_bar.setValue(pct), self.status_label.setText(msg)))
        worker.signals.finished.connect(self._on_finished)
        worker.signals.error.connect(lambda _id, err: self.status_label.setText(f"Erro: {err}"))
        self.thread_pool.start(worker)

    def _on_finished(self, task_id: str, out_path: str, elapsed_ms: int) -> None:
        self.progress_bar.setValue(100)
        self.status_label.setText(f"Convertido: {out_path}")
        p = Path(out_path)
        self.ctx["history_service"].add_record(
            task_id,
            datetime.now().isoformat(timespec="seconds"),
            "converter",
            self.input_file.name if self.input_file else "",
            p.name,
            p.suffix.lstrip("."),
            out_path,
            "Concluída",
            elapsed_ms,
            p.stat().st_size if p.exists() else 0,
        )
