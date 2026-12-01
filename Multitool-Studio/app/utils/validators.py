from pathlib import Path
from urllib.parse import urlparse

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tiff", ".tif"}
VIDEO_EXTENSIONS = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".wmv", ".mpeg", ".mpg", ".m4v"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".aac", ".m4a", ".ogg", ".opus", ".wma"}


def validate_http_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url or url.startswith("-"):
        raise ValueError("Informe uma URL HTTP/HTTPS válida.")
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("URL inválida. Utilize um link começando com http:// ou https://.")
    return url


def is_supported_image(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS


def is_supported_media(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in (VIDEO_EXTENSIONS | AUDIO_EXTENSIONS)
