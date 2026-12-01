from PySide6.QtWidgets import QHBoxLayout, QLabel, QListWidget, QPushButton, QVBoxLayout, QWidget

from app.core.task_engine import TaskEngine


class TaskManagerWidget(QWidget):
    def __init__(self, task_engine: TaskEngine) -> None:
        super().__init__()
        self.task_engine = task_engine
        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 24, 28, 24)
        layout.setSpacing(12)

        top = QHBoxLayout()
        title = QLabel("Fila de Tarefas")
        title.setStyleSheet("font-size: 20px; font-weight: 700;")
        refresh_btn = QPushButton("Atualizar")
        refresh_btn.clicked.connect(self.reload)
        clear_btn = QPushButton("Limpar concluídas")
        clear_btn.clicked.connect(self.clear_done)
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
        for t in self.task_engine.list_tasks():
            self.list_widget.addItem(f"[{t.status}] {t.name} ({t.progress}%) - {t.operation_type}")

    def clear_done(self) -> None:
        self.task_engine.clear_finished()
        self.reload()
