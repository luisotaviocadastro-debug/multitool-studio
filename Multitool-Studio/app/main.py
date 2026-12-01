import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from PySide6.QtWidgets import QApplication
from app.bootstrap import bootstrap_environment
from app.ui.main_window import MainWindow
from app.ui.styles import DARK_THEME_QSS


def main() -> int:
    ctx = bootstrap_environment()
    app = QApplication(sys.argv)
    app.setApplicationName("Multitool Studio")
    app.setStyleSheet(DARK_THEME_QSS)

    window = MainWindow(ctx)
    window.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
