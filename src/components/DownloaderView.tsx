import {
  AlertCircle,
  Download,
  FileAudio,
  FileVideo,
  Globe,
  Search,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { TaskItem, YoutubeInspectResult } from '../types';
import { formatBytes } from '../utils/format';

interface DownloaderViewProps {
  tasks: TaskItem[];
  defaultDownloadDir: string;
  onTaskCreated: (taskId: string) => void;
}

export function DownloaderView({
  tasks,
  defaultDownloadDir,
  onTaskCreated,
}: DownloaderViewProps) {
  const [url, setUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [info, setInfo] = useState<YoutubeInspectResult | null>(null);

  const [mode, setMode] = useState<'video' | 'audio'>('video');
  const [outputFormat, setOutputFormat] = useState<'mp4' | 'mkv' | 'webm' | 'mp3' | 'm4a' | 'wav'>('mp4');
  const [qualityHeight, setQualityHeight] = useState<number | 'best'>('best');
  const [useOriginalName, setUseOriginalName] = useState(true);
  const [customName, setCustomName] = useState('');
  const [createSubfolder, setCreateSubfolder] = useState(false);
  const [outputDir, setOutputDir] = useState(defaultDownloadDir);

  const [submitting, setSubmitting] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  useEffect(() => {
    setOutputDir(defaultDownloadDir);
  }, [defaultDownloadDir]);

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) || null,
    [tasks, activeTaskId],
  );

  const handleInspect = async () => {
    const trimmed = url.trim();
    if (!trimmed) {
      setInspectError('Cole uma URL válida antes de consultar.');
      return;
    }

    setInspecting(true);
    setInspectError(null);
    setInfo(null);

    try {
      const res = await fetch('/api/downloader/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao consultar informações da URL.');
      }
      setInfo(data as YoutubeInspectResult);
      setQualityHeight('best');
      setCustomName((data as YoutubeInspectResult).title || '');
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Erro ao consultar mídia.');
    } finally {
      setInspecting(false);
    }
  };

  const handleModeChange = (nextMode: 'video' | 'audio') => {
    setMode(nextMode);
    setOutputFormat(nextMode === 'audio' ? 'mp3' : 'mp4');
  };

  const handleStartDownload = async () => {
    if (!info) {
      setDownloadError('Consulte uma URL válida primeiro para verificar os formatos reais disponíveis.');
      return;
    }

    setSubmitting(true);
    setDownloadError(null);

    try {
      const res = await fetch('/api/downloader/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: info.url,
          mode,
          outputFormat,
          qualityHeight,
          customName: useOriginalName ? undefined : customName.trim(),
          createSubfolder,
          outputDir,
          titleHint: info.title,
          channelHint: info.channel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao iniciar download.');
      }

      setActiveTaskId(data.id);
      onTaskCreated(data.id);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Erro ao iniciar download.');
    } finally {
      setSubmitting(false);
    }
  };

  const visibleFormats = useMemo(() => {
    if (!info) return [];
    if (mode === 'audio') {
      return info.formats.filter((f) => f.kind === 'audio' || f.acodec);
    }
    return info.formats.filter((f) => f.kind === 'video+audio' || f.kind === 'video');
  }, [info, mode]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7]">
          YouTube Downloader
        </h1>
        <p className="mt-1 text-sm text-[#949CAE]">
          Consulta real de metadados e download de conteúdos autorizados via yt-dlp e FFmpeg.
        </p>
      </div>

      {/* URL Input Bar */}
      <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4">
        <label className="block text-xs font-medium text-[#949CAE]">
          Link do vídeo ou mídia pública autorizada
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E778A]" />
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleInspect();
              }}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] py-2.5 pl-9 pr-3 text-sm text-[#EDF0F7] placeholder:text-[#5E677A] focus:border-[#4F7CFF] focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={inspecting}
            onClick={handleInspect}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#4F7CFF] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#3F6DF5] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="h-3.5 w-3.5" />
            {inspecting ? 'Consultando...' : 'Consultar URL'}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-[#6E778A]">
          Uso exclusivo para conteúdos públicos ou autorizados pelo titular. Não realiza contorno de DRM, paywalls ou contas privadas.
        </p>
      </div>

      {inspectError && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{inspectError}</span>
        </div>
      )}

      {downloadError && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{downloadError}</span>
        </div>
      )}

      {/* Active Download Progress */}
      {activeTask && (
        <div className="rounded-xl border border-white/[0.08] bg-[#12151C] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[#EDF0F7]">{activeTask.name}</div>
              <div className="mt-0.5 text-xs text-[#949CAE] tabular-nums">
                {activeTask.status} · {activeTask.statusText}
                {activeTask.speed && activeTask.speed !== '—' ? ` · ${activeTask.speed}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-medium text-[#EDF0F7] tabular-nums">
                {activeTask.progress}%
              </span>
              {(activeTask.status === 'Aguardando' || activeTask.status === 'Em processamento') && (
                <button
                  type="button"
                  onClick={() => fetch(`/api/tasks/${activeTask.id}/cancel`, { method: 'POST' })}
                  className="rounded-md border border-white/[0.1] bg-[#181C26] px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/15"
                >
                  Cancelar
                </button>
              )}
              {activeTask.status === 'Concluída' && activeTask.destinationPath && (
                <a
                  href={`/api/files/download?path=${encodeURIComponent(activeTask.destinationPath)}`}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar ({formatBytes(activeTask.fileSize)})
                </a>
              )}
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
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
        </div>
      )}

      {/* Inspected Media Results & Download Options */}
      {info && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left: Metadata & Real Formats Table (7 cols) */}
          <div className="space-y-4 xl:col-span-7">
            <div className="flex flex-col gap-4 rounded-xl border border-white/[0.07] bg-[#12151C] p-4 sm:flex-row">
              {info.thumbnail ? (
                <img
                  src={info.thumbnail}
                  alt={info.title}
                  referrerPolicy="no-referrer"
                  className="h-32 w-full shrink-0 rounded-lg bg-[#0B0D11] object-cover sm:w-52"
                />
              ) : (
                <div className="flex h-32 w-full shrink-0 items-center justify-center rounded-lg bg-[#0B0D11] text-xs text-[#6E778A] sm:w-52">
                  Sem miniatura
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-2">
                <h2 className="font-display text-base font-semibold text-[#EDF0F7] leading-snug">
                  {info.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#949CAE] tabular-nums">
                  <span>{info.channel}</span>
                  <span aria-hidden="true">·</span>
                  <span>Duração: {info.durationFormatted}</span>
                  <span aria-hidden="true">·</span>
                  <span>Fonte: {info.extractor}</span>
                </div>
                <div className="text-xs text-[#7D8699] tabular-nums">
                  Resoluções de vídeo encontradas:{' '}
                  {info.availableHeights.length > 0
                    ? info.availableHeights.map((h) => `${h}p`).join(', ')
                    : 'Somente áudio / formato único'}
                </div>
              </div>
            </div>

            {/* Real Formats Table */}
            <div className="rounded-xl border border-white/[0.07] bg-[#12151C] overflow-hidden">
              <div className="border-b border-white/[0.06] px-4 py-3 text-sm font-medium text-[#EDF0F7]">
                Formatos disponíveis retornados pelo yt-dlp ({visibleFormats.length})
              </div>
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.06] bg-[#0F1218] text-[#8A93A6]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">ID</th>
                      <th className="px-4 py-2.5 font-medium">Tipo</th>
                      <th className="px-4 py-2.5 font-medium">Resolução</th>
                      <th className="px-4 py-2.5 font-medium">Codecs</th>
                      <th className="px-4 py-2.5 text-right font-medium">Tamanho est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {visibleFormats.slice(0, 30).map((f) => (
                      <tr key={f.formatId} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2 font-mono text-[#CBD2E0]">{f.formatId}</td>
                        <td className="px-4 py-2 text-[#949CAE] uppercase">{f.ext}</td>
                        <td className="px-4 py-2 font-mono text-[#EDF0F7] tabular-nums">
                          {f.resolution}
                          {f.fps ? ` · ${f.fps}fps` : ''}
                        </td>
                        <td className="px-4 py-2 font-mono text-[#7D8699]">
                          {[f.vcodec, f.acodec].filter(Boolean).join(' / ') || '—'}
                        </td>
                        <td className="px-4 py-2 text-right font-mono text-[#949CAE] tabular-nums">
                          {f.filesize ? formatBytes(f.filesize) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right: Download Settings (5 cols) */}
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-4 space-y-4 xl:col-span-5 h-fit">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0B0D11] p-1">
              <button
                type="button"
                onClick={() => handleModeChange('video')}
                className={`inline-flex items-center justify-center gap-2 rounded-md py-2 text-xs font-medium transition-colors ${
                  mode === 'video' ? 'bg-[#181C26] text-white' : 'text-[#8A93A6] hover:text-white'
                }`}
              >
                <FileVideo className="h-3.5 w-3.5" />
                Vídeo
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('audio')}
                className={`inline-flex items-center justify-center gap-2 rounded-md py-2 text-xs font-medium transition-colors ${
                  mode === 'audio' ? 'bg-[#181C26] text-white' : 'text-[#8A93A6] hover:text-white'
                }`}
              >
                <FileAudio className="h-3.5 w-3.5" />
                Áudio
              </button>
            </div>

            <div>
              <label className="block text-xs text-[#949CAE]">Formato de saída</label>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(mode === 'video' ? (['mp4', 'mkv', 'webm'] as const) : (['mp3', 'm4a', 'wav'] as const)).map(
                  (fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setOutputFormat(fmt)}
                      className={`rounded-md border py-1.5 font-mono text-xs font-medium uppercase transition-colors ${
                        outputFormat === fmt
                          ? 'border-[#4F7CFF]/60 bg-[#4F7CFF]/15 text-white'
                          : 'border-white/[0.08] bg-[#0B0D11] text-[#949CAE] hover:text-white'
                      }`}
                    >
                      {fmt}
                    </button>
                  ),
                )}
              </div>
            </div>

            {mode === 'video' && (
              <div>
                <label className="block text-xs text-[#949CAE]">Resolução desejada</label>
                <select
                  value={String(qualityHeight)}
                  onChange={(e) =>
                    setQualityHeight(e.target.value === 'best' ? 'best' : Number(e.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                >
                  <option value="best">Melhor qualidade disponível</option>
                  {info.availableHeights.map((h) => (
                    <option key={h} value={String(h)}>
                      Até {h}p
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-2 border-t border-white/[0.06] pt-3">
              <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useOriginalName}
                  onChange={(e) => setUseOriginalName(e.target.checked)}
                  className="accent-[#4F7CFF]"
                />
                Utilizar título original do conteúdo
              </label>

              {!useOriginalName && (
                <div>
                  <label className="block text-xs text-[#949CAE]">Nome personalizado</label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={createSubfolder}
                  onChange={(e) => setCreateSubfolder(e.target.checked)}
                  className="accent-[#4F7CFF]"
                />
                Criar subpasta automática com o nome do canal
              </label>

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

            <button
              type="button"
              disabled={submitting}
              onClick={handleStartDownload}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#4F7CFF] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#3F6DF5] disabled:opacity-50 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              {submitting ? 'Iniciando...' : 'Iniciar download'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
