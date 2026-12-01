import {
  ArrowDown,
  ArrowUp,
  Download,
  ImagePlus,
  Pause,
  Play,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelTaskClient,
  createGifJobClient,
  downloadOutputFileClient,
  resolveOutputPreviewUrl,
  type RuntimeMode,
} from '../client/studioApi';
import type { TaskItem } from '../types';
import { estimateGifSizeBytes, formatBytes } from '../utils/format';

interface GifSlide {
  id: string;
  file: File;
  url: string;
  name: string;
  width: number;
  height: number;
  durationMs: number;
}

interface GifMakerViewProps {
  runtimeMode: RuntimeMode;
  tasks: TaskItem[];
  defaultOutputDir: string;
}

const DIMENSION_PRESETS = [
  { label: '320 px', size: 320 },
  { label: '480 px', size: 480 },
  { label: '640 px', size: 640 },
  { label: '720 px', size: 720 },
  { label: '1080 px', size: 1080 },
] as const;

export function GifMakerView({ runtimeMode, tasks, defaultOutputDir }: GifMakerViewProps) {
  const [slides, setSlides] = useState<GifSlide[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [dragSlideIndex, setDragSlideIndex] = useState<number | null>(null);

  // Timing
  const [timeUnit, setTimeUnit] = useState<'ms' | 's'>('ms');
  const [globalDurationMs, setGlobalDurationMs] = useState(600);
  const [useIndividualTime, setUseIndividualTime] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [infiniteLoop, setInfiniteLoop] = useState(true);
  const [loopCount, setLoopCount] = useState(3);
  const [pauseBetweenMs, setPauseBetweenMs] = useState(0);

  // Dimensions & Quality
  const [presetMode, setPresetMode] = useState<'320' | '480' | '640' | '720' | '1080' | 'custom'>('640');
  const [width, setWidth] = useState(640);
  const [height, setHeight] = useState(480);
  const [keepAspect, setKeepAspect] = useState(true);
  const [framingMode, setFramingMode] = useState<'fit' | 'fill' | 'stretch'>('fit');
  const [resizeMethod, setResizeMethod] = useState<'lanczos' | 'bicubic' | 'bilinear' | 'neighbor'>('lanczos');
  const [maxColors, setMaxColors] = useState(256);
  const [dither, setDither] = useState<'floyd_steinberg' | 'bayer' | 'none'>('floyd_steinberg');

  // Output
  const [outputName, setOutputName] = useState('animacao_studio');
  const [outputDir, setOutputDir] = useState(defaultOutputDir);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  // Preview animation state
  const [isPlayingPreview, setIsPlayingPreview] = useState(true);
  const [previewFrameIdx, setPreviewFrameIdx] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    setOutputDir(defaultOutputDir);
  }, [defaultOutputDir]);

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) || null,
    [tasks, activeTaskId],
  );

  // Load image dimensions when files added
  const handleFilesAdded = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const validExts = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tiff', '.tif'];
    const incoming = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      return f.type.startsWith('image/') || validExts.some((ext) => lower.endsWith(ext));
    });

    if (incoming.length === 0) {
      setErrorMsg('Selecione imagens válidas nos formatos JPG, JPEG, PNG, WEBP, BMP ou TIFF.');
      return;
    }

    const newSlides: GifSlide[] = await Promise.all(
      incoming.map(
        (file) =>
          new Promise<GifSlide>((resolve) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
              const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
              loadedImagesRef.current.set(id, img);
              resolve({
                id,
                file,
                url,
                name: file.name,
                width: img.naturalWidth || 640,
                height: img.naturalHeight || 480,
                durationMs: globalDurationMs,
              });
            };
            img.onerror = () => {
              const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
              resolve({
                id,
                file,
                url,
                name: file.name,
                width: 640,
                height: 480,
                durationMs: globalDurationMs,
              });
            };
            img.src = url;
          }),
      ),
    );

    setSlides((prev) => {
      const merged = [...prev, ...newSlides];
      if (prev.length === 0 && merged.length > 0 && keepAspect) {
        const first = merged[0];
        if (first.width > 0 && first.height > 0) {
          const targetW = presetMode === 'custom' ? width : Number(presetMode);
          setWidth(targetW);
          setHeight(Math.max(32, Math.round((targetW * first.height) / first.width)));
        }
      }
      return merged;
    });
  };

  // Cleanup URLs on unmount
  useEffect(() => {
    return () => {
      slides.forEach((s) => URL.revokeObjectURL(s.url));
    };
  }, []);

  const applyPresetSize = (px: number) => {
    setPresetMode(String(px) as '320' | '480' | '640' | '720' | '1080');
    setWidth(px);
    if (keepAspect && slides.length > 0 && slides[0].width > 0) {
      setHeight(Math.max(32, Math.round((px * slides[0].height) / slides[0].width)));
    } else {
      setHeight(Math.round((px * 3) / 4));
    }
  };

  const handleWidthChange = (val: number) => {
    const cleanW = Math.max(32, Math.min(2160, val || 320));
    setPresetMode('custom');
    setWidth(cleanW);
    if (keepAspect && slides.length > 0 && slides[0].width > 0) {
      setHeight(Math.max(32, Math.round((cleanW * slides[0].height) / slides[0].width)));
    }
  };

  const handleHeightChange = (val: number) => {
    const cleanH = Math.max(32, Math.min(2160, val || 240));
    setPresetMode('custom');
    setHeight(cleanH);
    if (keepAspect && slides.length > 0 && slides[0].height > 0) {
      setWidth(Math.max(32, Math.round((cleanH * slides[0].width) / slides[0].height)));
    }
  };

  const moveSlide = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= slides.length) return;
    setSlides((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const removeSlide = (id: string) => {
    setSlides((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target) URL.revokeObjectURL(target.url);
      loadedImagesRef.current.delete(id);
      return prev.filter((s) => s.id !== id);
    });
  };

  const clearAllSlides = () => {
    slides.forEach((s) => URL.revokeObjectURL(s.url));
    loadedImagesRef.current.clear();
    setSlides([]);
    setPreviewFrameIdx(0);
  };

  // Real-time animated canvas preview loop
  useEffect(() => {
    if (slides.length === 0) {
      setPreviewFrameIdx(0);
      return;
    }
    if (previewFrameIdx >= slides.length) {
      setPreviewFrameIdx(0);
    }
    if (!isPlayingPreview) return;

    const currentSlide = slides[previewFrameIdx % slides.length];
    const baseMs = useIndividualTime ? currentSlide.durationMs : globalDurationMs;
    const effectiveMs = Math.max(40, Math.round((baseMs + pauseBetweenMs) / Math.max(0.2, speedMultiplier)));

    const timer = window.setTimeout(() => {
      setPreviewFrameIdx((idx) => (idx + 1) % slides.length);
    }, effectiveMs);

    return () => window.clearTimeout(timer);
  }, [
    slides,
    previewFrameIdx,
    isPlayingPreview,
    useIndividualTime,
    globalDurationMs,
    speedMultiplier,
    pauseBetweenMs,
  ]);

  // Draw current slide onto preview canvas matching selected framingMode
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#0B0D11';
    ctx.fillRect(0, 0, width, height);

    if (slides.length === 0) return;
    const slide = slides[previewFrameIdx % slides.length];
    const img = loadedImagesRef.current.get(slide.id);
    if (!img || !img.complete || img.naturalWidth === 0) return;

    ctx.imageSmoothingEnabled = resizeMethod !== 'neighbor';
    ctx.imageSmoothingQuality = resizeMethod === 'lanczos' || resizeMethod === 'bicubic' ? 'high' : 'medium';

    const iw = img.naturalWidth;
    const ih = img.naturalHeight;

    if (framingMode === 'stretch') {
      ctx.drawImage(img, 0, 0, width, height);
    } else if (framingMode === 'fill') {
      const scale = Math.max(width / iw, height / ih);
      const sw = width / scale;
      const sh = height / scale;
      const sx = (iw - sw) / 2;
      const sy = (ih - sh) / 2;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
    } else {
      const scale = Math.min(width / iw, height / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    }
  }, [slides, previewFrameIdx, width, height, framingMode, resizeMethod]);

  const estimatedBytes = useMemo(
    () => estimateGifSizeBytes(slides.length, width, height, maxColors),
    [slides.length, width, height, maxColors],
  );

  const [generatedPreviewUrl, setGeneratedPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let revokedUrl: string | null = null;
    if (activeTask?.status === 'Concluída' && activeTask.destinationPath) {
      void resolveOutputPreviewUrl(activeTask.destinationPath).then((url) => {
        if (url && url.startsWith('blob:')) revokedUrl = url;
        setGeneratedPreviewUrl(url);
      });
    } else {
      setGeneratedPreviewUrl(null);
    }
    return () => {
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [activeTask?.status, activeTask?.destinationPath]);

  const handleExportGif = async () => {
    if (slides.length === 0) {
      setErrorMsg('Adicione pelo menos uma imagem antes de exportar o GIF.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const task = await createGifJobClient(runtimeMode, {
        files: slides.map((s) => s.file),
        durationsMs: slides.map((s) => (useIndividualTime ? s.durationMs : globalDurationMs)),
        outputName: outputName.trim() || 'animacao_studio',
        outputDir,
        width,
        height,
        framingMode,
        resizeMethod,
        speedMultiplier,
        loopCount: infiniteLoop ? 0 : loopCount,
        pauseBetweenMs,
        maxColors,
        dither,
      });

      setActiveTaskId(task.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao exportar GIF.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelActive = async () => {
    if (!activeTaskId) return;
    await cancelTaskClient(runtimeMode, activeTaskId);
  };

  const formatTimeInput = (ms: number) => (timeUnit === 's' ? Number((ms / 1000).toFixed(2)) : ms);
  const parseTimeInput = (val: number) =>
    Math.max(40, Math.min(30000, Math.round(timeUnit === 's' ? val * 1000 : val)));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7]">
            GIF Maker
          </h1>
          <p className="mt-1 text-sm text-[#949CAE]">
            Combine imagens em GIFs animados reais com paleta otimizada via FFmpeg.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#12151C] px-3.5 py-2 text-xs font-medium text-[#CBD2E0] hover:bg-[#181C26] hover:text-white transition-colors whitespace-nowrap"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Adicionar imagens
          </button>
          <button
            type="button"
            disabled={submitting || slides.length === 0}
            onClick={handleExportGif}
            className="inline-flex items-center gap-2 rounded-lg bg-[#4F7CFF] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#3F6DF5] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {submitting ? 'Enviando...' : 'Exportar GIF'}
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,.bmp,.tiff,.tif,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void handleFilesAdded(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {errorMsg && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Active Task Feedback */}
      {activeTask && (
        <div className="rounded-xl border border-white/[0.08] bg-[#12151C] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[#EDF0F7]">{activeTask.name}</div>
              <div className="mt-0.5 text-xs text-[#949CAE]">
                {activeTask.status} · {activeTask.statusText}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-medium text-[#EDF0F7] tabular-nums">
                {activeTask.progress}%
              </span>
              {(activeTask.status === 'Aguardando' || activeTask.status === 'Em processamento') && (
                <button
                  type="button"
                  onClick={handleCancelActive}
                  className="rounded-md border border-white/[0.1] bg-[#181C26] px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/15 transition-colors"
                >
                  Cancelar
                </button>
              )}
              {activeTask.status === 'Concluída' && activeTask.destinationPath && (
                <button
                  type="button"
                  onClick={() =>
                    void downloadOutputFileClient(activeTask.destinationPath, activeTask.name)
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar GIF ({formatBytes(activeTask.fileSize)})
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className={`h-full transition-all duration-200 ${
                activeTask.status === 'Erro'
                  ? 'bg-red-500'
                  : activeTask.status === 'Concluída'
                    ? 'bg-emerald-500'
                    : 'bg-[#4F7CFF]'
              }`}
              style={{ width: `${activeTask.progress}%` }}
            />
          </div>

          {activeTask.status === 'Concluída' && generatedPreviewUrl && (
            <div className="mt-4 flex flex-col gap-3 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center">
              <img
                src={generatedPreviewUrl}
                alt={activeTask.name}
                className="h-28 w-auto rounded-lg border border-white/[0.08] bg-[#0B0D11] object-contain"
              />
              <div className="text-xs text-[#949CAE] space-y-1">
                <div className="font-medium text-[#EDF0F7]">Arquivo gerado pronto</div>
                <div className="tabular-nums">Tamanho final: {formatBytes(activeTask.fileSize)}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Dropzone & Slide Organizer (7 cols) */}
        <div className="space-y-4 xl:col-span-7">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) {
                void handleFilesAdded(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#4F7CFF] bg-[#4F7CFF]/10'
                : 'border-white/[0.12] bg-[#12151C] hover:border-white/[0.22] hover:bg-[#151922]'
            }`}
          >
            <Upload className="mx-auto h-6 w-6 text-[#4F7CFF]" />
            <div className="mt-2 text-sm font-medium text-[#EDF0F7]">
              Arraste imagens aqui ou clique para selecionar
            </div>
            <div className="mt-1 text-xs text-[#7D8699]">
              Formatos aceitos: JPG, JPEG, PNG, WEBP, BMP e TIFF
            </div>
          </div>

          {/* Slide Sequence */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <div className="text-sm font-medium text-[#EDF0F7] tabular-nums">
                Sequência de quadros ({slides.length})
              </div>
              {slides.length > 0 && (
                <button
                  type="button"
                  onClick={clearAllSlides}
                  className="inline-flex items-center gap-1.5 text-xs text-[#949CAE] hover:text-red-400 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Limpar seleção
                </button>
              )}
            </div>

            {slides.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-[#6E778A]">
                Nenhuma imagem adicionada. Importe dois ou mais quadros para montar a sequência.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
                {slides.map((slide, idx) => (
                  <div
                    key={slide.id}
                    draggable
                    onDragStart={() => setDragSlideIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragSlideIndex === null || dragSlideIndex === idx) return;
                      setSlides((prev) => {
                        const copy = [...prev];
                        const [moved] = copy.splice(dragSlideIndex, 1);
                        copy.splice(idx, 0, moved);
                        return copy;
                      });
                      setDragSlideIndex(null);
                    }}
                    className={`flex items-center gap-3 rounded-lg border p-2.5 transition-colors cursor-grab active:cursor-grabbing ${
                      previewFrameIdx === idx
                        ? 'border-[#4F7CFF]/60 bg-[#181E2B]'
                        : 'border-white/[0.07] bg-[#161A22]'
                    }`}
                  >
                    <img
                      src={slide.url}
                      alt={slide.name}
                      className="h-14 w-14 shrink-0 rounded-md bg-[#0B0D11] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#4F7CFF] tabular-nums">
                          #{idx + 1}
                        </span>
                        <span className="truncate text-xs font-medium text-[#EDF0F7]">
                          {slide.name}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#7D8699] tabular-nums">
                        {slide.width} × {slide.height} px
                      </div>
                      {useIndividualTime && (
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <input
                            type="number"
                            min={timeUnit === 's' ? 0.05 : 40}
                            max={timeUnit === 's' ? 30 : 30000}
                            step={timeUnit === 's' ? 0.1 : 50}
                            value={formatTimeInput(slide.durationMs)}
                            onChange={(e) => {
                              const nextMs = parseTimeInput(Number(e.target.value));
                              setSlides((prev) =>
                                prev.map((item) =>
                                  item.id === slide.id ? { ...item, durationMs: nextMs } : item,
                                ),
                              );
                            }}
                            className="w-20 rounded border border-white/[0.1] bg-[#0B0D11] px-2 py-0.5 font-mono text-[11px] text-[#EDF0F7] tabular-nums focus:border-[#4F7CFF] focus:outline-none"
                          />
                          <span className="text-[11px] text-[#7D8699]">{timeUnit}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveSlide(idx, -1)}
                        disabled={idx === 0}
                        title="Mover para cima"
                        className="rounded p-1 text-[#8A93A6] hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSlide(idx, 1)}
                        disabled={idx === slides.length - 1}
                        title="Mover para baixo"
                        className="rounded p-1 text-[#8A93A6] hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSlide(slide.id)}
                        title="Remover quadro"
                        className="rounded p-1 text-[#8A93A6] hover:bg-red-500/15 hover:text-red-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Preview + Config Panels (5 cols) */}
        <div className="space-y-4 xl:col-span-5">
          {/* Live Canvas Preview */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#EDF0F7]">Pré-visualização animada</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[#8A93A6] tabular-nums">
                  {slides.length > 0 ? `${(previewFrameIdx % slides.length) + 1}/${slides.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  disabled={slides.length === 0}
                  onClick={() => setIsPlayingPreview((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#181C26] px-2.5 py-1 text-xs font-medium text-[#CBD2E0] hover:text-white disabled:opacity-40"
                >
                  {isPlayingPreview ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {isPlayingPreview ? 'Pausar' : 'Reproduzir'}
                </button>
              </div>
            </div>

            <div className="mt-3 flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-white/[0.06] bg-[#0B0D11]">
              {slides.length === 0 ? (
                <span className="text-xs text-[#6E778A]">O preview aparecerá após importar imagens</span>
              ) : (
                <canvas
                  ref={canvasRef}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A93A6] tabular-nums">
              <span>Saída: {width} × {height} px</span>
              <span>Estimativa: ~{formatBytes(estimatedBytes)}</span>
            </div>
          </div>

          {/* Timing & Animation Settings */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium text-[#EDF0F7]">
                <Sliders className="h-4 w-4 text-[#4F7CFF]" />
                Tempo e animação
              </div>
              <div className="flex items-center gap-1 rounded-md bg-[#0B0D11] p-0.5">
                <button
                  type="button"
                  onClick={() => setTimeUnit('ms')}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    timeUnit === 'ms' ? 'bg-[#181C26] text-white' : 'text-[#7D8699]'
                  }`}
                >
                  ms
                </button>
                <button
                  type="button"
                  onClick={() => setTimeUnit('s')}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    timeUnit === 's' ? 'bg-[#181C26] text-white' : 'text-[#7D8699]'
                  }`}
                >
                  seg
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Tempo global ({timeUnit})</label>
                <input
                  type="number"
                  min={timeUnit === 's' ? 0.05 : 40}
                  max={timeUnit === 's' ? 30 : 30000}
                  step={timeUnit === 's' ? 0.1 : 50}
                  value={formatTimeInput(globalDurationMs)}
                  onChange={(e) => setGlobalDurationMs(parseTimeInput(Number(e.target.value)))}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] tabular-nums focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[#949CAE]">Velocidade ({speedMultiplier}x)</label>
                <input
                  type="range"
                  min={0.25}
                  max={3}
                  step={0.25}
                  value={speedMultiplier}
                  onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
                  className="mt-3 w-full accent-[#4F7CFF]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Pausa entre slides (ms)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={pauseBetweenMs}
                  onChange={(e) => setPauseBetweenMs(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] tabular-nums focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[#949CAE]">Repetições</label>
                <div className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInfiniteLoop((v) => !v)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium whitespace-nowrap ${
                      infiniteLoop
                        ? 'border-[#4F7CFF]/50 bg-[#4F7CFF]/15 text-[#9BB6FF]'
                        : 'border-white/[0.08] bg-[#0B0D11] text-[#949CAE]'
                    }`}
                  >
                    Loop infinito
                  </button>
                  {!infiniteLoop && (
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={loopCount}
                      onChange={(e) => setLoopCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 font-mono text-xs text-[#EDF0F7] tabular-nums focus:border-[#4F7CFF] focus:outline-none"
                    />
                  )}
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer">
              <input
                type="checkbox"
                checked={useIndividualTime}
                onChange={(e) => setUseIndividualTime(e.target.checked)}
                className="accent-[#4F7CFF]"
              />
              Definir tempo individual por imagem na lista de quadros
            </label>
          </div>

          {/* Dimensions, Framing & Palette */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4 space-y-4">
            <div className="text-sm font-medium text-[#EDF0F7]">Dimensões e qualidade</div>

            <div className="flex flex-wrap gap-1.5">
              {DIMENSION_PRESETS.map((p) => (
                <button
                  key={p.size}
                  type="button"
                  onClick={() => applyPresetSize(p.size)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    presetMode === String(p.size)
                      ? 'border-[#4F7CFF]/60 bg-[#4F7CFF]/15 text-white'
                      : 'border-white/[0.08] bg-[#0B0D11] text-[#949CAE] hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPresetMode('custom')}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  presetMode === 'custom'
                    ? 'border-[#4F7CFF]/60 bg-[#4F7CFF]/15 text-white'
                    : 'border-white/[0.08] bg-[#0B0D11] text-[#949CAE] hover:text-white'
                }`}
              >
                Personalizado
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Largura (px)</label>
                <input
                  type="number"
                  min={32}
                  max={2160}
                  value={width}
                  onChange={(e) => handleWidthChange(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] tabular-nums focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[#949CAE]">Altura (px)</label>
                <input
                  type="number"
                  min={32}
                  max={2160}
                  value={height}
                  onChange={(e) => handleHeightChange(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] tabular-nums focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer">
              <input
                type="checkbox"
                checked={keepAspect}
                onChange={(e) => setKeepAspect(e.target.checked)}
                className="accent-[#4F7CFF]"
              />
              Manter proporção automática com base no primeiro quadro
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Enquadramento</label>
                <select
                  value={framingMode}
                  onChange={(e) => setFramingMode(e.target.value as 'fit' | 'fill' | 'stretch')}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="fit">Ajustar imagem inteira (margens)</option>
                  <option value="fill">Preencher área (cortar)</option>
                  <option value="stretch">Esticar para dimensões exatas</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#949CAE]">Redimensionamento</label>
                <select
                  value={resizeMethod}
                  onChange={(e) =>
                    setResizeMethod(e.target.value as 'lanczos' | 'bicubic' | 'bilinear' | 'neighbor')
                  }
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="lanczos">Lanczos (nítido)</option>
                  <option value="bicubic">Bicubic</option>
                  <option value="bilinear">Bilinear</option>
                  <option value="neighbor">Vizinho mais próximo (pixel)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Paleta de cores ({maxColors})</label>
                <select
                  value={maxColors}
                  onChange={(e) => setMaxColors(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value={256}>256 cores (máxima qualidade)</option>
                  <option value={128}>128 cores (equilibrado)</option>
                  <option value={64}>64 cores (compacto)</option>
                  <option value={32}>32 cores (ultra compacto)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#949CAE]">Dithering</label>
                <select
                  value={dither}
                  onChange={(e) => setDither(e.target.value as 'floyd_steinberg' | 'bayer' | 'none')}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="floyd_steinberg">Floyd-Steinberg (suave)</option>
                  <option value="bayer">Bayer (ordenado)</option>
                  <option value="none">Sem dithering</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Nome do arquivo</label>
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="animacao_studio"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[#949CAE]">Pasta de destino</label>
                <input
                  type="text"
                  value={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
