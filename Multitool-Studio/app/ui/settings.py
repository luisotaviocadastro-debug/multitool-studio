from PySide6.QtCore import QThreadPool
from PySide6.QtWidgets import (
    QFormLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QSpinBox,
    QVBoxLayout,
    QWidget,
)


class SettingsWidget(QWidget):
    def __init__(self, ctx: dict, thread_pool: QThreadPool) -> None:
        super().__init__()
        self.ctx = ctx
        self.thread_pool = thread_pool
        self.cfg = ctx["config_service"].load()

        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(14)

        title = QLabel("Configurações")
        title.setStyleSheet("font-size: 20px; font-weight: 700;")
        layout.addWidget(title)

        form = QFormLayout()
        self.ffmpeg_edit = QLineEdit(self.cfg["tools"].get("ffmpeg_path", ""))
        self.ffprobe_edit = QLineEdit(self.cfg["tools"].get("ffprobe_path", ""))
        self.ytdlp_edit = QLineEdit(self.cfg["tools"].get("ytdlp_path", ""))
        self.threads_spin = QSpinBox()
        self.threads_spin.setRange(1, 4)
        self.threads_spin.setValue(self.cfg["processing"].get("max_concurrent_tasks", 2))

        form.addRow("FFmpeg:", self.ffmpeg_edit)
        form.addRow("FFprobe:", self.ffprobe_edit)
        form.addRow("yt-dlp:", self.ytdlp_edit)
        form.addRow("Tarefas simultâneas:", self.threads_spin)
        layout.addLayout(form)

        detect_btn = QPushButton("Detectar ferramentas automaticamente")
        detect_btn.clicked.connect(self.detect_tools)
        save_btn = QPushButton("Salvar configurações")
        save_btn.setObjectName("PrimaryButton")
        save_btn.clicked.connect(self.save_settings)

        layout.addWidget(detect_btn)
        layout.addWidget(save_btn)
        layout.addStretch(1)

    def detect_tools(self) -> None:
        report = self.ctx["config_service"].detect_tools()
        self.ffmpeg_edit.setText(report["ffmpeg"]["path"])
        self.ffprobe_edit.setText(report["ffprobe"]["path"])
        self.ytdlp_edit.setText(report["yt-dlp"]["path"])

    def save_settings(self) -> None:
        self.cfg["tools"]["ffmpeg_path"] = self.ffmpeg_edit.text().strip()
        self.cfg["tools"]["ffprobe_path"] = self.ffprobe_edit.text().strip()
        self.cfg["tools"]["ytdlp_path"] = self.ytdlp_edit.text().strip()
        self.cfg["processing"]["max_concurrent_tasks"] = self.threads_spin.value()
        self.ctx["config_service"].save(self.cfg)
        self.thread_pool.setMaxThreadCount(self.threads_spin.value())
        QMessageBox.information(self, "Configurações", "Configurações salvas com sucesso.")
