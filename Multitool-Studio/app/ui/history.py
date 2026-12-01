from PySide6.QtWidgets import QHBoxLayout, QLabel, QListWidget, QPushButton, QVBoxLayout, QWidget


class HistoryWidget(QWidget):
    def __init__(self, ctx: dict) -> None:
        super().__init__()
        self.ctx = ctx
        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(12)

        top = QHBoxLayout()
        title = QLabel("Histórico")
        title.setStyleSheet("font-size: 20px; font-weight: 700;")
        refresh_btn = QPushButton("Atualizar")
        refresh_btn.clicked.connect(self.reload)
        clear_btn = QPushButton("Limpar histórico")
        clear_btn.clicked.connect(self.clear_all)
        top.addWidget(title)
        top.addStretch(1)
        top.addWidget(refresh_btn)
        top.addWidget(clear_btn)

        self.list_widget = QListWidget()
        layout.addLayout(top)
        layout.addWidget(self.list_widget, 1)
        self.reload()

    def reload(self) -> None:
        self.list_widget.clear()
        for row in self.ctx["history_service"].list_records():
            self.list_widget.addItem(
                f"{row['created_at']} · {row['tool']} · {row['output_name']} · {row['status']}"
            )

    def clear_all(self) -> None:
        self.ctx["history_service"].clear()
        self.reload()
