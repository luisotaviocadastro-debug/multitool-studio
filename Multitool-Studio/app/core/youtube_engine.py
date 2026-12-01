import json
import os
import re
import subprocess
import threading
from pathlib import Path
from typing import Callable, Optional

from app.utils.validators import validate_http_url


def _popen_flags() -> int:
    return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


class YoutubeEngine:
    def __init__(self, ytdlp_path: str, ffmpeg_path: str = "") -> None:
        self.ytdlp_path = ytdlp_path
        self.ffmpeg_path = ffmpeg_path

    def inspect_url(self, raw_url: str) -> dict:
        url = validate_http_url(raw_url)
        cmd = [
            self.ytdlp_path,
            "--dump-single-json",
            "--no-warnings",
            "--no-playlist",
            "--skip-download",
            "--",
            url,
        ]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=30,
            creationflags=_popen_flags(),
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Falha ao consultar yt-dlp: {proc.stderr.strip()}")
        return json.loads(proc.stdout)

    def download(
        self,
        raw_url: str,
        output_template: Path,
        mode: str = "video",
        output_format: str = "mp4",
        quality_height: Optional[int] = None,
        cancel_event: Optional[threading.Event] = None,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> None:
        url = validate_http_url(raw_url)
        cmd = [
            self.ytdlp_path,
            "--newline",
            "--progress",
            "--no-playlist",
            "--no-warnings",
        ]
        if self.ffmpeg_path:
            cmd.extend(["--ffmpeg-location", str(Path(self.ffmpeg_path).parent)])

        if mode == "audio":
            cmd.extend(["-x", "--audio-format", output_format, "--audio-quality", "0"])
        else:
            fmt = (
                f"bestvideo[height<={quality_height}]+bestaudio/best[height<={quality_height}]"
                if quality_height
                else "bestvideo+bestaudio/best"
            )
            cmd.extend(["-f", fmt, "--merge-output-format", output_format])

        cmd.extend(["-o", str(output_template), "--", url])

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            creationflags=_popen_flags(),
        )
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                if cancel_event and cancel_event.is_set():
                    proc.terminate()
                    raise InterruptedError("Download cancelado.")
                m = re.search(r"\[download\]\s+([\d.]+)%", line)
                if m and progress_cb:
                    pct = min(99, int(float(m.group(1))))
                    progress_cb(pct, f"Baixando ({pct}%)")
            ret = proc.wait()
            if ret != 0:
                err = proc.stderr.read() if proc.stderr else ""
                raise RuntimeError(f"yt-dlp retornou código {ret}: {err[-400:]}")
            if progress_cb:
                progress_cb(100, "Download concluído.")
        finally:
            if proc.stdout:
                proc.stdout.close()
            if proc.stderr:
                proc.stderr.close()
