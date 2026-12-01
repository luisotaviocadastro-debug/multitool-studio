import os
import subprocess
import threading
from pathlib import Path
from typing import Callable, Optional


def _popen_flags() -> int:
    return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


class FFmpegEngine:
    def __init__(self, ffmpeg_path: str) -> None:
        self.ffmpeg_path = ffmpeg_path

    def build_command(
        self,
        input_path: Path,
        output_path: Path,
        video_codec: str = "libx264",
        audio_codec: str = "aac",
        audio_only: bool = False,
        crf: Optional[int] = 23,
        audio_bitrate: str = "192k",
        resolution: Optional[str] = None,
        strip_metadata: bool = False,
    ) -> list[str]:
        cmd = [self.ffmpeg_path, "-y", "-i", str(input_path), "-progress", "pipe:1", "-nostats"]
        if strip_metadata:
            cmd.extend(["-map_metadata", "-1"])
        if audio_only:
            cmd.extend(["-vn", "-c:a", audio_codec])
            if audio_bitrate and audio_codec not in {"pcm_s16le", "flac"}:
                cmd.extend(["-b:a", audio_bitrate])
        else:
            cmd.extend(["-c:v", video_codec])
            if crf is not None and video_codec in {"libx264", "libx265", "libvpx-vp9"}:
                cmd.extend(["-crf", str(crf)])
            if resolution and resolution != "original":
                w, h = resolution.split("x", 1)
                cmd.extend(["-vf", f"scale={w}:{h}:force_original_aspect_ratio=decrease"])
            cmd.extend(["-c:a", audio_codec])
            if audio_bitrate and audio_codec not in {"copy", "pcm_s16le", "flac"}:
                cmd.extend(["-b:a", audio_bitrate])
        cmd.append(str(output_path))
        return cmd

    def convert(
        self,
        cmd: list[str],
        duration_sec: float,
        cancel_event: Optional[threading.Event] = None,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> None:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            creationflags=_popen_flags(),
        )
        try:
            assert proc.stdout is not None
            for raw_line in proc.stdout:
                if cancel_event and cancel_event.is_set():
                    proc.terminate()
                    try:
                        proc.wait(timeout=2)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                    raise InterruptedError("Conversão cancelada.")

                line = raw_line.strip()
                if line.startswith("out_time_us=") and duration_sec > 0:
                    try:
                        out_us = int(line.split("=", 1)[1])
                        pct = min(99, max(1, int((out_us / 1_000_000 / duration_sec) * 100)))
                        if progress_cb:
                            progress_cb(pct, f"Convertendo ({pct}%)")
                    except ValueError:
                        pass
                elif line == "progress=end" and progress_cb:
                    progress_cb(100, "Conversão concluída.")

            ret = proc.wait()
            if ret != 0:
                stderr_tail = proc.stderr.read() if proc.stderr else ""
                raise RuntimeError(f"FFmpeg encerrou com código {ret}: {stderr_tail[-400:]}")
        finally:
            if proc.stdout:
                proc.stdout.close()
            if proc.stderr:
                proc.stderr.close()
