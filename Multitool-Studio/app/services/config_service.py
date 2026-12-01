import json
import os
import shutil
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Optional

from app.utils.paths import ensure_portable_directories, get_app_root


@dataclass
class ToolInfo:
    name: str
    available: bool
    path: str
    version: Optional[str] = None


class ConfigService:
    def __init__(self) -> None:
        self.dirs = ensure_portable_directories()
        self.config_path = self.dirs["data"] / "config.json"

    def default_config(self) -> dict:
        return {
            "general": {
                "language": "pt-BR",
                "theme": "dark",
                "notifications": True,
                "start_view": "dashboard",
            },
            "directories": {
                "gifs": "output/GIFs",
                "videos": "output/Videos",
                "audios": "output/Audios",
                "downloads": "output/Downloads",
                "temp": "runtime/temp",
            },
            "tools": {
                "ffmpeg_path": "",
                "ffprobe_path": "",
                "ytdlp_path": "",
            },
            "processing": {
                "max_concurrent_tasks": 2,
                "default_quality": "balanced",
                "clean_temp": True,
                "overwrite_policy": "rename",
            },
        }

    def load(self) -> dict:
        defaults = self.default_config()
        if not self.config_path.exists():
            self.save(defaults)
            return defaults
        try:
            with self.config_path.open("r", encoding="utf-8") as fh:
                loaded = json.load(fh)
            for section, values in defaults.items():
                if isinstance(loaded.get(section), dict):
                    values.update(loaded[section])
            return defaults
        except Exception:
            return defaults

    def save(self, data: dict) -> None:
        self.config_path.parent.mkdir(parents=True, exist_ok=True)
        with self.config_path.open("w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2, ensure_ascii=False)

    def _resolve_tool(self, configured: str, exe_name: str) -> Optional[Path]:
        root = get_app_root()
        if configured:
            p = Path(configured)
            if not p.is_absolute():
                p = root / p
            if p.exists():
                return p
        suffix = ".exe" if os.name == "nt" else ""
        local = self.dirs["engine"] / f"{exe_name}{suffix}"
        if local.exists():
            return local
        found = shutil.which(exe_name)
        return Path(found) if found else None

    def detect_tools(self) -> dict[str, dict]:
        cfg = self.load()
        tools_cfg = cfg["tools"]
        specs = [
            ("ffmpeg", tools_cfg.get("ffmpeg_path", ""), "-version"),
            ("ffprobe", tools_cfg.get("ffprobe_path", ""), "-version"),
            ("yt-dlp", tools_cfg.get("ytdlp_path", ""), "--version"),
        ]
        result: dict[str, dict] = {}
        for name, configured, arg in specs:
            path = self._resolve_tool(configured, name)
            if not path:
                result[name] = asdict(ToolInfo(name=name, available=False, path=""))
                continue
            try:
                proc = subprocess.run(
                    [str(path), arg],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                first_line = (proc.stdout or "").strip().splitlines()[0] if proc.stdout else ""
                result[name] = asdict(
                    ToolInfo(
                        name=name,
                        available=proc.returncode == 0,
                        path=str(path),
                        version=first_line[:60] if proc.returncode == 0 else None,
                    )
                )
            except Exception:
                result[name] = asdict(ToolInfo(name=name, available=False, path=str(path)))
        return result
