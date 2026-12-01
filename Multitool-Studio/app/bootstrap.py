from app.services.config_service import ConfigService
from app.services.history_service import HistoryService
from app.services.logging_service import setup_logging
from app.utils.paths import ensure_portable_directories


def bootstrap_environment() -> dict:
    dirs = ensure_portable_directories()
    logger = setup_logging()
    config_service = ConfigService()
    history_service = HistoryService()
    logger.info("Multitool Studio inicializado em modo portátil: %s", dirs["root"])
    return {
        "dirs": dirs,
        "logger": logger,
        "config_service": config_service,
        "history_service": history_service,
    }
