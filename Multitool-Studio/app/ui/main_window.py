from PySide6.QtCore import QThreadPool
from PySide6.QtWidgets import (
    QFrame,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QPushButton,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from app.core.task_engine import TaskEngine
from app.ui.converter import ConverterWidget
from app.ui.dashboard import DashboardWidget
from app.ui.downloader import DownloaderWidget
from app.ui.gif_maker import GifMakerWidget
from app.ui.history import HistoryWidget
from app.ui.settings import SettingsWidget
from app.ui.task_manager import TaskManagerWidget


class MainWindow(QMainWindow):
    def __init__(self, ctx: dict) -> None:
        super().__init__()
        self.ctx = ctx
        self.task_engine = TaskEngine()
        self.thread_pool = QThreadPool.globalInstance()
        cfg = ctx["config_service"].load()
        self.thread_pool.setMaxThreadCount(cfg["processing"].get("max_concurrent_tasks", 2))

        self.setWindowTitle("Multitool Studio")
        self.resize(1360, 840)
        self.setMinimumSize(1024, 680)

        root = QWidget()
        self.setCentralWidget(root)
        outer = QVBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)

        body = QHBoxLayout()
        body.setContentsMargins(0, 0, 0, 0)
        body.setSpacing(0)
        outer.addLayout(body, 1)

        # Sidebar
        sidebar = QFrame()
        sidebar.setObjectName("Sidebar")
        sidebar.setFixedWidth(230)
        side_layout = QVBoxLayout(sidebar)
        side_layout.setContentsMargins(14, 18, 14, 14)
        side_layout.setSpacing(6)

        brand = QLabel("Multitool Studio")
        brand.setStyleSheet("font-size: 16px; font-weight: 700; color: #EDF0F7; padding: 6px 8px;")
        side_layout.addWidget(brand)

        self.stack = QStackedWidget()
        self.pages = [
            ("Dashboard", DashboardWidget(ctx, self.task_engine, self.navigate_to)),
            ("GIF Maker", GifMakerWidget(ctx, self.task_engine, self.thread_pool)),
            ("Conversor", ConverterWidget(ctx, self.task_engine, self.thread_pool)),
            ("YouTube Downloader", DownloaderWidget(ctx, self.task_engine, self.thread_pool)),
            ("Fila de tarefas", TaskManagerWidget(self.task_engine)),
            ("Histórico", HistoryWidget(ctx)),
            ("Configurações", SettingsWidget(ctx, self.thread_pool)),
        ]

        self.nav_buttons: list[QPushButton] = []
        for idx, (label, widget) in enumerate(self.pages):
            btn = QPushButton(label)
            btn.setObjectName("NavButton")
            btn.clicked.connect(lambda _=False, i=idx: self.navigate_to(i))
            side_layout.addWidget(btn)
            self.nav_buttons.append(btn)
            self.stack.addWidget(widget)

        side_layout.addStretch(1)
        ver = QLabel("Portable Edition · v1.0.0")
        ver.setStyleSheet("font-size: 11px; color: #6E778A; padding: 4px 8px;")
        side_layout.addWidget(ver)

        body.addWidget(sidebar)
        body.addWidget(self.stack, 1)

        # Bottom Status Bar
        status_bar = QFrame()
        status_bar.setObjectName("StatusBarFrame")
        status_bar.setFixedHeight(34)
        sb_layout = QHBoxLayout(status_bar)
        sb_layout.setContentsMargins(16, 0, 16, 0)

        tools = ctx["config_service"].detect_tools()
        ff_ok = "Disponível" if tools["ffmpeg"]["available"] else "Ausente"
        yt_ok = "Disponível" if tools["yt-dlp"]["available"] else "Ausente"

        self.status_label = QLabel("Estado: Pronto")
        self.tools_label = QLabel(f"FFmpeg: {ff_ok}  |  yt-dlp: {yt_ok}  |  v1.0.0")
        self.tools_label.setStyleSheet("color: #8A93A6; font-size: 11px;")

        sb_layout.addWidget(self.status_label)
        sb_layout.addStretch(1)
        sb_layout.addWidget(self.tools_label)
        outer.addWidget(status_bar)

        self.navigate_to(0)

    def navigate_to(self, index: int) -> None:
        self.stack.setCurrentIndex(index)
        for i, btn in enumerate(self.nav_buttons):
            btn.setProperty("active", i == index)
            btn.style().unpolish(btn)
            btn.style().polish(btn)
