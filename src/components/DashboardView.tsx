import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileAudio,
  Film,
  FolderOpen,
  HardDrive,
  ImagePlus,
  ListTodo,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getLocalFolderStatus,
  pickLocalFolder,
  reconnectLocalFolder,
  type LocalFolderStatus,
} from '../client/localFolder';
import { downloadOutputFileClient, type RuntimeMode } from '../client/studioApi';
import type { NavSection, SystemStatusResponse, TaskItem } from '../types';
import { formatBytes, formatDateTime, formatDurationMs, formatToolLabel } from '../utils/format';

interface DashboardViewProps {
  runtimeMode: RuntimeMode;
  status: SystemStatusResponse | null;
  tasks: TaskItem[];
  onNavigate: (section: NavSection) => void;
  onRefresh: () => void;
  onDownloadPortable: () => void;
}

export function DashboardView({
  runtimeMode,
  status,
  tasks,
  onNavigate,
  onRefresh,
  onDownloadPortable,
}: DashboardViewProps) {
  const [folderStatus, setFolderStatus] = useState<LocalFolderStatus | null>(null);

  useEffect(() => {
    if (runtimeMode === 'browser') {
      void getLocalFolderStatus().then(setFolderStatus);
    }
  }, [runtimeMode]);

  const activeCount = tasks.filter(
    (t) => t.status === 'Aguardando' || t.status === 'Em processamento',
  ).length;
  const completedCount = status?.stats.completedCount ?? 0;
  const totalProcessedBytes = status?.stats.totalProcessedBytes ?? 0;
  const freeDiskBytes = status?.stats.freeDiskBytes ?? null;
  const recentFiles = status?.recentFiles ?? [];

  const quickTools: Array<{
    id: NavSection;
    title: string;
    subtitle: string;
    detail: string;
    icon: typeof ImagePlus;
  }> = [
    {
      id: 'gif',
      title: 'GIF Maker',
      subtitle: 'Sequência de imagens para GIF animado',
      detail: 'Paleta otimizada, tempo por quadro e enquadramento',
      icon: ImagePlus,
    },
    {
      id: 'converter',
      title: 'Conversor de Mídia',
      subtitle: 'Áudio e vídeo com FFmpeg e FFprobe',
      detail: 'Presets técnicos, extração de áudio e lote',
      icon: FileAudio,
    },
    ...(runtimeMode === 'server'
      ? [
          {
            id: 'downloader' as NavSection,
            title: 'YouTube Downloader',
            subtitle: 'Consulta de formatos e download autorizado',
            detail: 'Integração direta com yt-dlp e mesclagem MP4/MP3',
            icon: Film,
          },
        ]
      : [
          {
            id: 'tasks' as NavSection,
            title: 'Fila de Tarefas',
            subtitle: 'Processamento local em fila',
            detail: 'Acompanhe progresso, cancelamentos e saídas',
            icon: ListTodo,
          },
        ]),
  ];

  const toolsList = status
    ? runtimeMode === 'server'
      ? [status.tools.ffmpeg, status.tools.ffprobe, status.tools.ytdlp]
      : [status.tools.ffmpeg, status.tools.ffprobe]
    : [];

  const handleLinkFolder = async () => {
    try {
      const next = folderStatus?.connected
        ? await reconnectLocalFolder()
        : await pickLocalFolder();
      setFolderStatus(next);
    } catch {
      // User cancelled directory picker
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7] sm:text-3xl">
            Multitool Studio
          </h1>
          <p className="mt-1.5 text-sm text-[#949CAE]">
            {runtimeMode === 'browser'
              ? 'Estúdio multimídia local no navegador (offline via WebAssembly e IndexedDB).'
              : 'Central local de processamento multimídia, conversão audiovisual e criação de GIFs.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#12151C] px-3.5 py-2 text-xs font-medium text-[#CBD2E0] transition-colors hover:bg-[#181C26] hover:text-white whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar estado
          </button>

          {runtimeMode === 'browser' && folderStatus?.supported ? (
            <button
              type="button"
              onClick={handleLinkFolder}
              className="inline-flex items-center gap-2 rounded-lg bg-[#4F7CFF] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#3F6DF5] whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              {folderStatus.connected && folderStatus.permissionGranted
                ? `Pasta vinculada: ${folderStatus.folderName}`
                : folderStatus.connected
                  ? `Reconectar: ${folderStatus.folderName}`
                  : 'Vincular pasta do PC'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onDownloadPortable}
              className="inline-flex items-center gap-2 rounded-lg bg-[#4F7CFF] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#3F6DF5] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Pacote Portátil Windows 11
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5">
          <div className="text-xs text-[#8A93A6]">Tarefas concluídas</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#EDF0F7] tabular-nums">
            {completedCount}
          </div>
          <div className="mt-1 text-xs text-[#6E778A]">
            {runtimeMode === 'browser' ? 'Registros no IndexedDB' : 'Registros no histórico SQLite'}
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5">
          <div className="text-xs text-[#8A93A6]">Em andamento</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#4F7CFF] tabular-nums">
            {activeCount}
          </div>
          <div className="mt-1 text-xs text-[#6E778A]">
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="inline-flex items-center gap-1 text-[#949CAE] hover:text-white transition-colors"
            >
              <ListTodo className="h-3 w-3" />
              Abrir fila de tarefas
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5">
          <div className="text-xs text-[#8A93A6]">Volume processado</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#EDF0F7] tabular-nums">
            {formatBytes(totalProcessedBytes)}
          </div>
          <div className="mt-1 text-xs text-[#6E778A]">Arquivos gerados com sucesso</div>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5">
          <div className="text-xs text-[#8A93A6]">
            {runtimeMode === 'browser' ? 'Armazenamento disponível' : 'Espaço livre em disco'}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#EDF0F7] tabular-nums">
            {freeDiskBytes !== null ? formatBytes(freeDiskBytes) : '—'}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-[#6E778A]">
            <HardDrive className="h-3 w-3" />
            <span>{runtimeMode === 'browser' ? 'Cota local do navegador' : 'Diretório de saída local'}</span>
          </div>
        </div>
      </div>

      {/* Quick Access Tool Cards */}
      <div>
        <h2 className="font-display text-base font-semibold text-[#EDF0F7]">
          Ferramentas principais
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
          {quickTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onNavigate(tool.id)}
                className="group flex flex-col justify-between rounded-xl border border-white/[0.07] bg-[#12151C] p-5 text-left transition-colors hover:border-[#4F7CFF]/40 hover:bg-[#161A23]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <Icon className="h-5 w-5 text-[#4F7CFF]" />
                    <ArrowRight className="h-4 w-4 text-[#6E778A] transition-transform group-hover:translate-x-0.5 group-hover:text-[#EDF0F7]" />
                  </div>
                  <h3 className="mt-4 font-display text-base font-semibold text-[#EDF0F7]">
                    {tool.title}
                  </h3>
                  <p className="mt-1 text-sm text-[#949CAE]">{tool.subtitle}</p>
                </div>
                <div className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-[#7D8699]">
                  {tool.detail}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lower Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
              Últimos arquivos processados
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#4F7CFF] hover:text-[#7A9EFF] transition-colors whitespace-nowrap"
            >
              Ver histórico completo
            </button>
          </div>

          {recentFiles.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm text-[#949CAE]">Nenhuma operação concluída ainda.</p>
              <p className="mt-1 text-xs text-[#6E778A]">
                Os arquivos gerados pelo GIF Maker e Conversor aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {recentFiles.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#EDF0F7]">
                      {item.output_name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#7D8699] tabular-nums">
                      <span>{formatToolLabel(item.tool)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.output_format.toUpperCase()}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(item.file_size)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDurationMs(item.duration_ms)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(item.created_at)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        item.status === 'Concluída'
                          ? 'text-emerald-400'
                          : item.status === 'Erro'
                            ? 'text-red-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {item.status === 'Concluída' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {item.status}
                    </span>
                    {item.status === 'Concluída' && item.output_path && (
                      <button
                        type="button"
                        onClick={() =>
                          void downloadOutputFileClient(item.output_path, item.output_name)
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#181C26] px-2.5 py-1.5 text-xs font-medium text-[#CBD2E0] hover:bg-[#202634] hover:text-white transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Baixar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
                Motores de mídia
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-xs text-[#949CAE] hover:text-white transition-colors"
              >
                Configurar
              </button>
            </div>

            <div className="mt-4 divide-y divide-white/[0.06]">
              {toolsList.map((tool) => (
                <div
                  key={tool.name}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#EDF0F7]">{tool.name}</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-[#6E778A]">
                      {tool.path || 'Não localizado'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        tool.available ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {tool.available ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {tool.available ? 'Disponível' : 'Ausente'}
                    </div>
                    {tool.version && (
                      <div className="mt-0.5 font-mono text-[11px] text-[#8A93A6] tabular-nums">
                        {tool.version}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#EDF0F7] font-display">
              <FolderOpen className="h-4 w-4 text-[#4F7CFF]" />
              {runtimeMode === 'browser' ? 'Pasta local vinculada' : 'Pastas de saída configuradas'}
            </div>
            {runtimeMode === 'browser' ? (
              <div className="mt-3 space-y-2 text-xs text-[#949CAE]">
                <p>
                  {folderStatus?.connected
                    ? `Pasta selecionada: ${folderStatus.folderName} (subpastas GIFs/, Videos/, Audios/, data/).`
                    : 'Nenhuma pasta do Windows vinculada ainda. Vincule uma pasta para salvar seus arquivos e backups JSON diretamente no disco.'}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 text-[#949CAE]">
                  <span>GIFs</span>
                  <span className="font-mono text-[#CBD2E0]">
                    {status?.config.directories.gifs || 'output/GIFs'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#949CAE]">
                  <span>Vídeos</span>
                  <span className="font-mono text-[#CBD2E0]">
                    {status?.config.directories.videos || 'output/Videos'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#949CAE]">
                  <span>Áudios</span>
                  <span className="font-mono text-[#CBD2E0]">
                    {status?.config.directories.audios || 'output/Audios'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
