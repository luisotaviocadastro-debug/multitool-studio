import os
import re
import shutil
from pathlib import Path
from typing import Optional


def get_app_root() -> Path:
    env_home = os.environ.get("MULTITOOL_HOME")
    if env_home:
        return Path(env_home).resolve()
    import sys
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[2]


def ensure_portable_directories() -> dict[str, Path]:
    root = get_app_root()
    dirs = {
        "root": root,
        "engine": root / "engine",
        "runtime": root / "runtime",
        "data": root / "runtime" / "data",
        "logs": root / "runtime" / "logs",
        "temp": root / "runtime" / "temp",
        "output": root / "output",
        "gifs": root / "output" / "GIFs",
        "videos": root / "output" / "Videos",
        "audios": root / "output" / "Audios",
        "downloads": root / "output" / "Downloads",
    }
    for path in dirs.values():
        path.mkdir(parents=True, exist_ok=True)
    return dirs


def sanitize_filename(name: str, fallback: str = "arquivo") -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    return cleaned[:140] if cleaned else fallback


def resolve_output_file(
    target_dir: Path,
    base_name: str,
    extension: str,
    overwrite_policy: str = "rename",
) -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    safe_base = sanitize_filename(base_name, "saida")
    ext = extension.lstrip(".").lower()
    candidate = target_dir / f"{safe_base}.{ext}"

    if not candidate.exists() or overwrite_policy == "overwrite":
        return candidate
    if overwrite_policy == "error":
        raise FileExistsError(f'O arquivo "{candidate.name}" já existe no destino.')

    counter = 1
    while counter < 1000:
        alt = target_dir / f"{safe_base}_{counter}.{ext}"
        if not alt.exists():
            return alt
        counter += 1
    raise RuntimeError("Não foi possível gerar um nome único de arquivo.")


def get_free_disk_bytes(path: Path) -> Optional[int]:
    try:
        usage = shutil.disk_usage(path)
        return usage.free
    except OSError:
        return None
