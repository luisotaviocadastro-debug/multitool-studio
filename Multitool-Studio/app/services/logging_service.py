import logging
from logging.handlers import RotatingFileHandler
from app.utils.paths import ensure_portable_directories


def setup_logging() -> logging.Logger:
    dirs = ensure_portable_directories()
    log_path = dirs["logs"] / "app.log"
    logger = logging.getLogger("multitool_studio")
    logger.setLevel(logging.INFO)
    if not logger.handlers:
        handler = RotatingFileHandler(log_path, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8")
        formatter = logging.Formatter("[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s")
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    return logger
