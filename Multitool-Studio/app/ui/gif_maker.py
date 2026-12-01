from datetime import datetime
from pathlib import Path
from PySide6.QtCore import QThreadPool
from PySide6.QtWidgets import (
    QComboBox,
    QFileDialog,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QSpinBox,
    QVBoxLayout,
    QWidget,
)

from app.core.gif_engine import GifSlideSpec
from app.core.task_engine import TaskEngine, TaskRecord
from app.utils.paths import resolve_output_file
from app.workers.gif_worker import GifWorker


class GifMakerWidget(QWidget):
    def __init__(self, ctx: dict, task_engine: TaskEngine, thread_pool: QThreadPool) -> None:
        super().__init__()
        self.ctx = ctx
        self.task_engine = task_engine
        self.thread_pool = thread_pool
        self.image_paths: list[Path] = []

        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(12)

        header = QLabel("GIF Maker")
        header.setStyleSheet("font-size: 20px; font-weight: 700;")
        layout.addWidget(header)

        btn_row = QHBoxLayout()
        add_btn = QPushButton("Adicionar imagens")
        add_btn.clicked.connect(self.select_images)
        clear_btn = QPushButton("Limpar lista")
        clear_btn.clicked.connect(self.clear_images)
        btn_row.addWidget(add_btn)
        btn_row.addWidget(clear_btn)
        btn_row.addStretch(1)
        layout.addLayout(btn_row)

        self.list_widget = QListWidget()
        layout.addWidget(self.list_widget, 1)

        cfg_row = QHBoxLayout()
        self.width_spin = QSpinBox()
        self.width_spin.setRange(32, 2160)
        self.width_spin.setValue(640)
        self.height_spin = QSpinBox()
        self.height_spin.setRange(32, 2160)
        self.height_spin.setValue(480)
        self.duration_spin = QSpinBox()
        self.duration_spin.setRange(40, 10000)
        self.duration_spin.setValue(500)
        self.framing_combo = QComboBox()
        self.framing_combo.addItems(["fit", "fill", "stretch"])
        self.out_name = QLineEdit("animacao_studio")

        cfg_row.addWidget(QLabel("Largura:"))
        cfg_row.addWidget(self.width_spin)
        cfg_row.addWidget(QLabel("Altura:"))
        cfg_row.addWidget(self.height_spin)
        cfg_row.addWidget(QLabel("Tempo (ms):"))
        cfg_row.addWidget(self.duration_spin)
        cfg_row.addWidget(QLabel("Enquadramento:"))
        cfg_row.addWidget(self.framing_combo)
        cfg_row.addWidget(QLabel("Arquivo:"))
        cfg_row.addWidget(self.out_name)
        layout.addLayout(cfg_row)

        self.progress_bar = QProgressBar()
        self.status_label = QLabel("Pronto para exportar")
        export_btn = QPushButton("Exportar GIF")
        export_btn.setObjectName("PrimaryButton")
        export_btn.clicked.connect(self.export_gif)

        layout.addWidget(self.progress_bar)
        layout.addWidget(self.status_label)
        layout.addWidget(export_btn)

    def select_images(self) -> None:
        files, _ = QFileDialog.getOpenFileNames(
            self,
            "Selecionar imagens",
            "",
            "Imagens (*.jpg *.jpeg *.png *.webp *.bmp *.tiff *.tif)",
        )
        for f in files:
            p = Path(f)
            self.image_paths.append(p)
            self.list_widget.addItem(p.name)

    def clear_images(self) -> None:
        self.image_paths.clear()
        self.list_widget.clear()

    def export_gif(self) -> None:
        if not self.image_paths:
            QMessageBox.warning(self, "GIF Maker", "Selecione ao menos uma imagem.")
            return
        cfg = self.ctx["config_service"].load()
        out_dir = self.ctx["dirs"]["gifs"]
        output_path = resolve_output_file(
            out_dir,
            self.out_name.text().strip() or "animacao",
            "gif",
            cfg["processing"].get("overwrite_policy", "rename"),
        )
        slides = [GifSlideSpec(p, self.duration_spin.value()) for p in self.image_paths]
        task = TaskRecord(
            name=output_path.name,
            tool="gif",
            operation_type="GIF Animado",
            source_name=f"{len(slides)} imagem(ns)",
            output_format="gif",
            status="Em processamento",
        )
        self.task_engine.register(task)
        worker = GifWorker(
            task,
            slides,
            output_path,
            {
                "width": self.width_spin.value(),
                "height": self.height_spin.value(),
                "framing_mode": self.framing_combo.currentText(),
            },
        )
        worker.signals.progress.connect(lambda _id, pct, msg: (self.progress_bar.setValue(pct), self.status_label.setText(msg)))
        worker.signals.finished.connect(self._on_finished)
        worker.signals.error.connect(lambda _id, err: self.status_label.setText(f"Erro: {err}"))
        self.thread_pool.start(worker)

    def _on_finished(self, task_id: str, out_path: str, elapsed_ms: int) -> None:
        self.progress_bar.setValue(100)
        self.status_label.setText(f"GIF salvo em: {out_path}")
        p = Path(out_path)
        self.ctx["history_service"].add_record(
            task_id,
            datetime.now().isoformat(timespec="seconds"),
            "gif",
            f"{len(self.image_paths)} imagens",
            p.name,
            "gif",
            out_path,
            "Concluída",
            elapsed_ms,
            p.stat().st_size if p.exists() else 0,
        )
