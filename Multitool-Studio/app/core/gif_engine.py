from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional
import threading

from PIL import Image, ImageOps


@dataclass
class GifSlideSpec:
    image_path: Path
    duration_ms: int = 500


class GifEngine:
    RESAMPLE_MAP = {
        "lanczos": Image.Resampling.LANCZOS,
        "bicubic": Image.Resampling.BICUBIC,
        "bilinear": Image.Resampling.BILINEAR,
        "neighbor": Image.Resampling.NEAREST,
    }

    def generate_gif(
        self,
        slides: list[GifSlideSpec],
        output_path: Path,
        width: int = 640,
        height: int = 480,
        framing_mode: str = "fit",
        resize_method: str = "lanczos",
        speed_multiplier: float = 1.0,
        loop_count: int = 0,
        max_colors: int = 256,
        cancel_event: Optional[threading.Event] = None,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> Path:
        if not slides:
            raise ValueError("Nenhuma imagem fornecida para gerar GIF.")

        resample = self.RESAMPLE_MAP.get(resize_method, Image.Resampling.LANCZOS)
        frames: list[Image.Image] = []
        durations: list[int] = []
        total = len(slides)

        for idx, slide in enumerate(slides):
            if cancel_event and cancel_event.is_set():
                raise InterruptedError("Operação cancelada pelo usuário.")

            if not slide.image_path.exists():
                raise FileNotFoundError(f"Imagem não encontrada: {slide.image_path}")

            with Image.open(slide.image_path) as img:
                rgba = img.convert("RGBA")
                if framing_mode == "stretch":
                    fitted = rgba.resize((width, height), resample)
                elif framing_mode == "fill":
                    fitted = ImageOps.fit(rgba, (width, height), method=resample)
                else:
                    fitted = ImageOps.pad(rgba, (width, height), method=resample, color=(11, 13, 17, 255))

                quantized = fitted.convert("RGB").quantize(
                    colors=max(16, min(256, max_colors)),
                    method=Image.Quantize.MEDIANCUT,
                )
                frames.append(quantized)

            eff_ms = max(30, int(slide.duration_ms / max(0.2, speed_multiplier)))
            durations.append(eff_ms)

            if progress_cb:
                progress_cb(int(((idx + 1) / total) * 80), f"Processando quadro {idx + 1}/{total}")

        if cancel_event and cancel_event.is_set():
            raise InterruptedError("Operação cancelada pelo usuário.")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        frames[0].save(
            output_path,
            save_all=True,
            append_images=frames[1:],
            duration=durations,
            loop=max(0, loop_count),
            optimize=True,
        )

        if progress_cb:
            progress_cb(100, "GIF exportado com sucesso.")
        return output_path
