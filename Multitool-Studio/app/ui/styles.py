DARK_THEME_QSS = """
QMainWindow, QWidget {
    background-color: #0B0D11;
    color: #EDF0F7;
    font-family: "Segoe UI", "Inter", sans-serif;
    font-size: 13px;
}

QFrame#Sidebar {
    background-color: #0F1218;
    border-right: 1px solid rgba(255, 255, 255, 0.07);
}

QFrame#StatusBarFrame {
    background-color: #0F1218;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
}

QPushButton#NavButton {
    background-color: transparent;
    color: #949CAE;
    border: none;
    border-radius: 8px;
    padding: 10px 14px;
    text-align: left;
    font-weight: 500;
}

QPushButton#NavButton:hover {
    background-color: rgba(255, 255, 255, 0.04);
    color: #EDF0F7;
}

QPushButton#NavButton[active="true"] {
    background-color: rgba(79, 124, 255, 0.16);
    color: #FFFFFF;
}

QPushButton#PrimaryButton {
    background-color: #4F7CFF;
    color: #FFFFFF;
    border: none;
    border-radius: 8px;
    padding: 9px 16px;
    font-weight: 600;
}

QPushButton#PrimaryButton:hover {
    background-color: #3F6DF5;
}

QFrame#PanelCard {
    background-color: #12151C;
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 10px;
}

QLineEdit, QComboBox, QSpinBox, QDoubleSpinBox {
    background-color: #0B0D11;
    color: #EDF0F7;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 6px;
    padding: 6px 10px;
}

QProgressBar {
    background-color: rgba(255, 255, 255, 0.06);
    border: none;
    border-radius: 3px;
    height: 6px;
    text-align: center;
}

QProgressBar::chunk {
    background-color: #4F7CFF;
    border-radius: 3px;
}
"""
