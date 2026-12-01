import json
import os
import subprocess
from pathlib import Path


def _popen_flags() -> int:
    return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


class FFprobeEngine:
    def __init__(self, ffprobe_path: str) -> None:
        self.ffprobe_path = ffprobe_path

    def inspect(self, file_path: Path) -> dict:
        if not file_path.exists():
            raise FileNotFoundError(f"Arquivo não encontrado: {file_path}")
        if not self.ffprobe_path:
            raise RuntimeError("FFprobe não configurado.")

        cmd = [
            self.ffprobe_path,
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(file_path),
        ]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=15,
            creationflags=_popen_flags(),
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"FFprobe falhou: {proc.stderr.strip()}")
        return json.loads(proc.stdout)
