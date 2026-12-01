import {
  Download,
  FileAudio,
  FileVideo,
  Info,
  Play,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelTaskClient,
  downloadOutputFileClient,
  probeMediaClient,
  startConversionJobsClient,
  type RuntimeMode,
} from '../client/studioApi';
import type { MediaProbeInfo, TaskItem } from '../types';
import { formatBytes } from '../utils/format';

interface QueuedInputFile {
  id: string;
  file: File;
  customOutName: string;
  probing: boolean;
  probe: MediaProbeInfo | null;
  probeError: string | null;
}

interface ConverterViewProps {
  runtimeMode: RuntimeMode;
  tasks: TaskItem[];
  defaultVideoDir: string;
  defaultAudioDir: string;
}

const VIDEO_FORMATS = ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'mpeg', 'm4v'] as const;
const AUDIO_FORMATS = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma'] as const;

const VIDEO_PRESETS = [
  { id: 'balanced', label: 'Qualidade equilibrada', format: 'mp4' },
  { id: 'high_quality', label: 'Alta qualidade (CRF 18)', format: 'mp4' },
  { id: 'compact', label: 'Arquivo compacto (CRF 28)', format: 'mp4' },
  { id: 'compatible', label: 'Compatibilidade ampla (H.264/AAC)', format: 'mp4' },
  { id: '1080p', label: 'Full HD 1080p', format: 'mp4' },
  { id: '720p', label: 'HD 720p', format: 'mp4' },
  { id: '480p', label: 'SD 480p', format: 'mp4' },
] as const;

const AUDIO_PRESETS = [
  { id: 'mp3_320', label: 'MP3 320 kbps', format: 'mp3' },
  { id: 'mp3_192', label: 'MP3 192 kbps', format: 'mp3' },
  { id: 'mp3_128', label: 'MP3 128 kbps', format: 'mp3' },
  { id: 'wav_pcm', label: 'WAV sem compressão (PCM)', format: 'wav' },
  { id: 'aac_256', label: 'AAC 256 kbps', format: 'aac' },
  { id: 'flac_lossless', label: 'FLAC sem perdas', format: 'flac' },
] as const;

export function ConverterView({
  runtimeMode,
  tasks,
  defaultVideoDir,
  defaultAudioDir,
}: ConverterViewProps) {
  const [files, setFiles] = useState<QueuedInputFile[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [category, setCategory] = useState<'video' | 'audio'>('video');
  const [outputFormat, setOutputFormat] = useState<string>('mp4');
  const [preset, setPreset] = useState<string>('balanced');

  // Technical overrides
  const [videoCodec, setVideoCodec] = useState<string>('auto');
  const [audioCodec, setAudioCodec] = useState<string>('auto');
  const [videoBitrate, setVideoBitrate] = useState<string>('auto');
  const [audioBitrate, setAudioBitrate] = useState<string>('192k');
  const [resolution, setResolution] = useState<string>('original');
  const [fps, setFps] = useState<string>('original');
  const [sampleRate, setSampleRate] = useState<string>('original');
  const [audioChannels, setAudioChannels] = useState<string>('original');
  const [stripMetadata, setStripMetadata] = useState<boolean>(false);
  const [outputDir, setOutputDir] = useState<string>(defaultVideoDir);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchTaskIds, setBatchTaskIds] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setOutputDir(category === 'audio' ? defaultAudioDir : defaultVideoDir);
  }, [category, defaultAudioDir, defaultVideoDir]);

  const selectedEntry = useMemo(
    () => files.find((f) => f.id === selectedFileId) || files[0] || null,
    [files, selectedFileId],
  );

  const trackedTasks = useMemo(
    () => tasks.filter((t) => batchTaskIds.includes(t.id)),
    [tasks, batchTaskIds],
  );

  const probeSingleFile = async (id: string, file: File) => {
    try {
      const data = await probeMediaClient(runtimeMode, file);
      setFiles((prev) =>
        prev.map((item) => (item.id === id ? { ...item, probing: false, probe: data } : item)),
      );
    } catch (err) {
      setFiles((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                probing: false,
                probeError: err instanceof Error ? err.message : 'Erro no FFprobe',
              }
            : item,
        ),
      );
    }
  };

  const handleFilesSelected = (incoming: FileList | File[]) => {
    setErrorMsg(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const added: QueuedInputFile[] = list.map((file) => {
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return {
        id,
        file,
        customOutName: baseName,
        probing: true,
        probe: null,
        probeError: null,
      };
    });

    setFiles((prev) => [...prev, ...added]);
    if (!selectedFileId && added[0]) {
      setSelectedFileId(added[0].id);
    }

    added.forEach((entry) => {
      void probeSingleFile(entry.id, entry.file);
    });
  };

  const applyCategory = (nextCat: 'video' | 'audio') => {
    setCategory(nextCat);
    if (nextCat === 'audio') {
      setOutputFormat('mp3');
      setPreset('mp3_192');
      setAudioBitrate('192k');
    } else {
      setOutputFormat('mp4');
      setPreset('balanced');
    }
  };

  const handlePresetChange = (presetId: string) => {
    setPreset(presetId);
    const match = [...VIDEO_PRESETS, ...AUDIO_PRESETS].find((p) => p.id === presetId);
    if (match) {
      setOutputFormat(match.format);
    }
  };

  const handleStartConversion = async () => {
    if (files.length === 0) {
      setErrorMsg('Adicione pelo menos um arquivo de áudio ou vídeo.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const created = await startConversionJobsClient(runtimeMode, {
        entries: files.map((f) => ({ file: f.file, customOutName: f.customOutName })),
        category,
        outputFormat,
        outputDir,
        preset,
        videoCodec,
        audioCodec,
        videoBitrate,
        audioBitrate,
        resolution,
        fps,
        sampleRate,
        audioChannels,
        stripMetadata,
      });

      setBatchTaskIds(created.map((t) => t.id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao iniciar conversão.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7]">
            Conversor de Arquivos
          </h1>
          <p className="mt-1 text-sm text-[#949CAE]">
            Conversão individual ou em lote de áudio e vídeo com inspeção técnica via FFprobe e FFmpeg.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#12151C] px-3.5 py-2 text-xs font-medium text-[#CBD2E0] hover:bg-[#181C26] hover:text-white transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Selecionar arquivos
          </button>
          <button
            type="button"
            disabled={submitting || files.length === 0}
            onClick={handleStartConversion}
            className="inline-flex items-center gap-2 rounded-lg bg-[#4F7CFF] px-4 py-2 text-xs font-medium text-white hover:bg-[#3F6DF5] disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {submitting ? 'Enfileirando...' : `Converter (${files.length})`}
          </button>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept="video/*,audio/*,.mkv,.avi,.wmv,.flv,.mov,.webm,.flac,.ogg,.opus,.wma,.m4a,.m4v,.mpeg"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {errorMsg && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Active Batch Tasks Progress */}
      {trackedTasks.length > 0 && (
        <div className="rounded-xl border border-white/[0.08] bg-[#12151C] divide-y divide-white/[0.06]">
          {trackedTasks.map((t) => (
            <div key={t.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-[#EDF0F7]">{t.name}</div>
                  <div className="mt-0.5 text-xs text-[#949CAE] tabular-nums">
                    {t.status} · {t.statusText}
                    {t.etaSec !== null && t.etaSec !== undefined && t.status === 'Em processamento'
                      ? ` · Restante ~${t.etaSec}s`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs font-medium text-[#EDF0F7] tabular-nums">
                    {t.progress}%
                  </span>
                  {(t.status === 'Aguardando' || t.status === 'Em processamento') && (
                    <button
                      type="button"
                      onClick={() => void cancelTaskClient(runtimeMode, t.id)}
                      className="rounded-md border border-white/[0.1] bg-[#181C26] px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/15"
                    >
                      Cancelar
                    </button>
                  )}
                  {t.status === 'Concluída' && t.destinationPath && (
                    <button
                      type="button"
                      onClick={() => void downloadOutputFileClient(t.destinationPath, t.name)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Baixar ({formatBytes(t.fileSize)})
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full transition-all duration-200 ${
                    t.status === 'Erro'
                      ? 'bg-red-500'
                      : t.status === 'Concluída'
                        ? 'bg-emerald-500'
                        : 'bg-[#4F7CFF]'
                  }`}
                  style={{ width: `${t.progress}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Files & Technical FFprobe Panel (7 cols) */}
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
                handleFilesSelected(e.dataTransfer.files);
              }
            }}
            onClick={() => inputRef.current?.click()}
            className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#4F7CFF] bg-[#4F7CFF]/10'
                : 'border-white/[0.12] bg-[#12151C] hover:border-white/[0.22] hover:bg-[#151922]'
            }`}
          >
            <Upload className="mx-auto h-6 w-6 text-[#4F7CFF]" />
            <div className="mt-2 text-sm font-medium text-[#EDF0F7]">
              Arraste arquivos de áudio ou vídeo ou clique para importar
            </div>
            <div className="mt-1 text-xs text-[#7D8699]">
              Suporte a lote: MP4, MKV, MOV, AVI, WEBM, MP3, WAV, FLAC, AAC, OGG, OPUS e mais
            </div>
          </div>

          {/* Selected Files List */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <span className="text-sm font-medium text-[#EDF0F7] tabular-nums">
                Arquivos na fila de entrada ({files.length})
              </span>
              {files.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setSelectedFileId(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#949CAE] hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Limpar lista
                </button>
              )}
            </div>

            {files.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[#6E778A]">
                Nenhum arquivo selecionado. O FFprobe inspecionará automaticamente codecs, resolução e duração ao importar.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {files.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => setSelectedFileId(item.id)}
                    className={`flex items-center justify-between gap-3 px-4 py-3 cursor-pointer transition-colors ${
                      selectedEntry?.id === item.id ? 'bg-[#181E2B]' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-[#EDF0F7]">
                        {item.file.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#7D8699] tabular-nums">
                        <span>{formatBytes(item.file.size)}</span>
                        {item.probing && <span>· Analisando com FFprobe...</span>}
                        {item.probe && (
                          <>
                            <span>· {item.probe.durationFormatted}</span>
                            {item.probe.video && (
                              <span>
                                · {item.probe.video.width}×{item.probe.video.height} ({item.probe.video.codec})
                              </span>
                            )}
                            {item.probe.audio && <span>· Áudio {item.probe.audio.codec}</span>}
                          </>
                        )}
                        {item.probeError && <span className="text-red-400">· {item.probeError}</span>}
                      </div>
                      <div className="mt-2 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[11px] text-[#7D8699]">Saída:</span>
                        <input
                          type="text"
                          value={item.customOutName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFiles((prev) =>
                              prev.map((f) => (f.id === item.id ? { ...f, customOutName: val } : f)),
                            );
                          }}
                          className="w-56 rounded border border-white/[0.08] bg-[#0B0D11] px-2 py-1 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                        />
                        <span className="font-mono text-[11px] text-[#949CAE]">.{outputFormat}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFiles((prev) => prev.filter((f) => f.id !== item.id));
                      }}
                      className="rounded p-1 text-[#8A93A6] hover:bg-red-500/15 hover:text-red-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* FFprobe Technical Details Panel */}
          {selectedEntry?.probe && (
            <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-[#EDF0F7]">
                <Info className="h-4 w-4 text-[#4F7CFF]" />
                Informações técnicas (FFprobe)
              </div>
              <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[#7D8699]">Formato</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] truncate">
                    {selectedEntry.probe.formatName.toUpperCase()}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Duração</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] tabular-nums">
                    {selectedEntry.probe.durationFormatted}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Tamanho</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] tabular-nums">
                    {formatBytes(selectedEntry.probe.sizeBytes)}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Resolução</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] tabular-nums">
                    {selectedEntry.probe.video
                      ? `${selectedEntry.probe.video.width} × ${selectedEntry.probe.video.height}`
                      : 'Sem faixa de vídeo'}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">FPS</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] tabular-nums">
                    {selectedEntry.probe.video?.fps ? `${selectedEntry.probe.video.fps} fps` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Bitrate global</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] tabular-nums">
                    {selectedEntry.probe.bitRate > 0
                      ? `${Math.round(selectedEntry.probe.bitRate / 1000)} kbps`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Codec de vídeo</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7]">
                    {selectedEntry.probe.video?.codec || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Codec de áudio</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7]">
                    {selectedEntry.probe.audio?.codec || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#7D8699]">Amostragem / Canais</div>
                  <div className="mt-0.5 font-mono text-[#EDF0F7] tabular-nums">
                    {selectedEntry.probe.audio
                      ? `${selectedEntry.probe.audio.sampleRate} Hz · ${selectedEntry.probe.audio.channels} ch`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Format, Presets & Parameters (5 cols) */}
        <div className="space-y-4 xl:col-span-5">
          {/* Category Switch & Output Format */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4 space-y-4">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0B0D11] p-1">
              <button
                type="button"
                onClick={() => applyCategory('video')}
                className={`inline-flex items-center justify-center gap-2 rounded-md py-2 text-xs font-medium transition-colors ${
                  category === 'video' ? 'bg-[#181C26] text-white' : 'text-[#8A93A6] hover:text-white'
                }`}
              >
                <FileVideo className="h-3.5 w-3.5" />
                Vídeo
              </button>
              <button
                type="button"
                onClick={() => applyCategory('audio')}
                className={`inline-flex items-center justify-center gap-2 rounded-md py-2 text-xs font-medium transition-colors ${
                  category === 'audio' ? 'bg-[#181C26] text-white' : 'text-[#8A93A6] hover:text-white'
                }`}
              >
                <FileAudio className="h-3.5 w-3.5" />
                Áudio / Extração
              </button>
            </div>

            <div>
              <label className="block text-xs text-[#949CAE]">Formato de saída</label>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {(category === 'video' ? VIDEO_FORMATS : AUDIO_FORMATS).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setOutputFormat(fmt);
                      setPreset('custom');
                    }}
                    className={`rounded-md border py-1.5 font-mono text-xs font-medium uppercase transition-colors ${
                      outputFormat === fmt
                        ? 'border-[#4F7CFF]/60 bg-[#4F7CFF]/15 text-white'
                        : 'border-white/[0.08] bg-[#0B0D11] text-[#949CAE] hover:text-white'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#949CAE]">Preset recomendado</label>
              <select
                value={preset}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
              >
                {(category === 'video' ? VIDEO_PRESETS : AUDIO_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">Configuração manual</option>
              </select>
            </div>
          </div>

          {/* Technical Parameters */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4 space-y-3">
            <div className="text-sm font-medium text-[#EDF0F7]">Parâmetros de codificação</div>

            {category === 'video' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#949CAE]">Codec de vídeo</label>
                    <select
                      value={videoCodec}
                      onChange={(e) => setVideoCodec(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                    >
                      <option value="auto">Automático por formato</option>
                      <option value="libx264">H.264 (libx264)</option>
                      <option value="libx265">H.265 / HEVC (libx265)</option>
                      <option value="libvpx-vp9">VP9 (libvpx-vp9)</option>
                      <option value="mpeg4">MPEG-4</option>
                      <option value="copy">Copiar stream original</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#949CAE]">Resolução</label>
                    <select
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                    >
                      <option value="original">Manter original</option>
                      <option value="1920x1080">1920 × 1080 (1080p)</option>
                      <option value="1280x720">1280 × 720 (720p)</option>
                      <option value="854x480">854 × 480 (480p)</option>
                      <option value="640x360">640 × 360 (360p)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#949CAE]">Taxa de quadros (FPS)</label>
                    <select
                      value={fps}
                      onChange={(e) => setFps(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                    >
                      <option value="original">Original</option>
                      <option value="60">60 fps</option>
                      <option value="30">30 fps</option>
                      <option value="24">24 fps</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#949CAE]">Bitrate de vídeo</label>
                    <select
                      value={videoBitrate}
                      onChange={(e) => setVideoBitrate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                    >
                      <option value="auto">Controlado por CRF</option>
                      <option value="8000k">8000 kbps</option>
                      <option value="5000k">5000 kbps</option>
                      <option value="2500k">2500 kbps</option>
                      <option value="1200k">1200 kbps</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Codec de áudio</label>
                <select
                  value={audioCodec}
                  onChange={(e) => setAudioCodec(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="auto">Automático por formato</option>
                  <option value="aac">AAC</option>
                  <option value="libmp3lame">MP3 (LAME)</option>
                  <option value="flac">FLAC</option>
                  <option value="pcm_s16le">PCM 16-bit (WAV)</option>
                  <option value="libopus">Opus</option>
                  <option value="libvorbis">Vorbis</option>
                  <option value="copy">Copiar stream original</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#949CAE]">Bitrate de áudio</label>
                <select
                  value={audioBitrate}
                  onChange={(e) => setAudioBitrate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="auto">Automático</option>
                  <option value="320k">320 kbps</option>
                  <option value="256k">256 kbps</option>
                  <option value="192k">192 kbps</option>
                  <option value="128k">128 kbps</option>
                  <option value="96k">96 kbps</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#949CAE]">Taxa de amostragem</label>
                <select
                  value={sampleRate}
                  onChange={(e) => setSampleRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="original">Original</option>
                  <option value="44100">44100 Hz</option>
                  <option value="48000">48000 Hz</option>
                  <option value="96000">96000 Hz</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#949CAE]">Canais de áudio</label>
                <select
                  value={audioChannels}
                  onChange={(e) => setAudioChannels(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="original">Original</option>
                  <option value="2">Estéreo (2 canais)</option>
                  <option value="1">Mono (1 canal)</option>
                </select>
              </div>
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

            <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={stripMetadata}
                onChange={(e) => setStripMetadata(e.target.checked)}
                className="accent-[#4F7CFF]"
              />
              Remover metadados incorporados do arquivo de saída
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
