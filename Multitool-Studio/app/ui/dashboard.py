from PySide6.QtWidgets import QFrame, QGridLayout, QLabel, QPushButton, QVBoxLayout, QWidget

from app.core.task_engine import TaskEngine


class DashboardWidget(QWidget):
    def __init__(self, ctx: dict, task_engine: TaskEngine, navigate_cb) -> None:
        super().__init__()
        self.ctx = ctx
        self.task_engine = task_engine
        self.navigate_cb = navigate_cb

        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(18)

        title = QLabel("Multitool Studio")
        title.setStyleSheet("font-size: 22px; font-weight: 700;")
        subtitle = QLabel("Estúdio portátil de processamento local de GIFs, áudio, vídeo e downloads.")
        subtitle.setStyleSheet("color: #949CAE;")
        layout.addWidget(title)
        layout.addWidget(subtitle)

        grid = QGridLayout()
        grid.setSpacing(14)

        cards = [
            ("GIF Maker", "Sequência de imagens para GIF animado", 1),
            ("Conversor de Mídia", "Conversão real via FFmpeg e FFprobe", 2),
            ("YouTube Downloader", "Consulta e download autorizado com yt-dlp", 3),
        ]

        for col, (name, desc, target_idx) in enumerate(cards):
            card = QFrame()
            card.setObjectName("PanelCard")
            c_layout = QVBoxLayout(card)
            c_layout.setContentsMargins(16, 16, 16, 16)
            lbl_name = QLabel(name)
            lbl_name.setStyleSheet("font-size: 15px; font-weight: 600;")
            lbl_desc = QLabel(desc)
            lbl_desc.setStyleSheet("color: #8A93A6;")
            btn = QPushButton("Abrir ferramenta")
            btn.setObjectName("PrimaryButton")
            btn.clicked.connect(lambda _=False, i=target_idx: self.navigate_cb(i))
            c_layout.addWidget(lbl_name)
            c_layout.addWidget(lbl_desc)
            c_layout.addSpacing(8)
            c_layout.addWidget(btn)
            grid.addWidget(card, 0, col)

        layout.addLayout(grid)
        layout.addStretch(1)
