import {
  CheckCircle2,
  Download,
  FolderOpen,
  RefreshCw,
  Save,
  Trash2,
  Unlink,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  disconnectLocalFolder,
  getLocalFolderStatus,
  pickLocalFolder,
  reconnectLocalFolder,
  type LocalFolderStatus,
} from '../client/localFolder';
import {
  clearLogsClient,
  fetchLogsClient,
  saveConfigClient,
  type RuntimeMode,
} from '../client/studioApi';
import type { AppConfig, LogEntry, SystemToolsReport } from '../types';

interface SettingsViewProps {
  runtimeMode: RuntimeMode;
  initialConfig: AppConfig | null;
  toolsReport: SystemToolsReport | null;
  onConfigSaved: (next: AppConfig) => void;
  onToolsDetected: (report: SystemToolsReport) => void;
  onDownloadPortable: () => void;
}

export function SettingsView({
  runtimeMode,
  initialConfig,
  toolsReport,
  onConfigSaved,
  onToolsDetected,
  onDownloadPortable,
}: SettingsViewProps) {
  const [config, setConfig] = useState<AppConfig | null>(initialConfig);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [folderStatus, setFolderStatus] = useState<LocalFolderStatus | null>(null);

  useEffect(() => {
    if (initialConfig) setConfig(initialConfig);
  }, [initialConfig]);

  const loadLogs = async () => {
    setLogs(await fetchLogsClient(runtimeMode));
  };

  useEffect(() => {
    void loadLogs();
    if (runtimeMode === 'browser') {
      void getLocalFolderStatus().then(setFolderStatus);
    }
  }, [runtimeMode]);

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      const saved = await saveConfigClient(runtimeMode, config);
      setConfig(saved);
      onConfigSaved(saved);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleDetectTools = async () => {
    if (runtimeMode !== 'server') return;
    setDetecting(true);
    try {
      const res = await fetch('/api/tools/detect', { method: 'POST' });
      if (res.ok) {
        const report: SystemToolsReport = await res.json();
        onToolsDetected(report);
        setConfig((prev) =>
          prev
            ? {
                ...prev,
                tools: {
                  ffmpegPath: report.ffmpeg.path || prev.tools.ffmpegPath,
                  ffprobePath: report.ffprobe.path || prev.tools.ffprobePath,
                  ytdlpPath: report.ytdlp.path || prev.tools.ytdlpPath,
                },
              }
            : prev,
        );
      }
    } finally {
      setDetecting(false);
    }
  };

  const handleClearLogs = async () => {
    await clearLogsClient(runtimeMode);
    setLogs([]);
  };

  const handlePickFolder = async () => {
    try {
      const status = await pickLocalFolder();
      setFolderStatus(status);
    } catch {
      // Cancelled
    }
  };

  const handleReconnectFolder = async () => {
    try {
      const status = await reconnectLocalFolder();
      setFolderStatus(status);
    } catch {
      // Cancelled
    }
  };

  const handleDisconnectFolder = async () => {
    await disconnectLocalFolder();
    setFolderStatus(await getLocalFolderStatus());
  };

  if (!config) {
    return <div className="text-sm text-[#949CAE]">Carregando configurações...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7]">
            Configurações
          </h1>
          <p className="mt-1 text-sm text-[#949CAE]">
            Preferências locais, armazenamento, motores de mídia e política de execução.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {savedNotice && (
            <span className="text-xs font-medium text-emerald-400">Alterações salvas</span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-lg bg-[#4F7CFF] px-4 py-2 text-xs font-medium text-white hover:bg-[#3F6DF5] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Salvar configurações'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* General & Processing */}
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
            Geral e Processamento
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#949CAE]">Idioma da interface</label>
              <select
                value={config.general.language}
                disabled
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#949CAE]"
              >
                <option value="pt-BR">Português (Brasil)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#949CAE]">Tela inicial</label>
              <select
                value={config.general.startView}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    general: {
                      ...config.general,
                      startView: e.target.value as AppConfig['general']['startView'],
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
              >
                <option value="dashboard">Dashboard</option>
                <option value="gif">GIF Maker</option>
                <option value="converter">Conversor</option>
                {runtimeMode === 'server' && (
                  <option value="downloader">YouTube Downloader</option>
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#949CAE]">Limite de tarefas simultâneas</label>
              <select
                value={config.processing.maxConcurrentTasks}
                disabled={runtimeMode === 'browser'}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    processing: {
                      ...config.processing,
                      maxConcurrentTasks: Number(e.target.value),
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] disabled:opacity-60 focus:border-[#4F7CFF] focus:outline-none"
              >
                <option value={1}>1 tarefa por vez</option>
                <option value={2}>2 tarefas simultâneas</option>
                <option value={3}>3 tarefas simultâneas</option>
                <option value={4}>4 tarefas simultâneas</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#949CAE]">Política de sobrescrita</label>
              <select
                value={config.processing.overwritePolicy}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    processing: {
                      ...config.processing,
                      overwritePolicy: e.target.value as AppConfig['processing']['overwritePolicy'],
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
              >
                <option value="rename">Renomear automaticamente (_1, _2)</option>
                <option value="overwrite">Sobrescrever arquivo existente</option>
                <option value="error">Impedir e reportar erro</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer">
              <input
                type="checkbox"
                checked={config.processing.cleanTempAfterJob}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    processing: {
                      ...config.processing,
                      cleanTempAfterJob: e.target.checked,
                    },
                  })
                }
                className="accent-[#4F7CFF]"
              />
              Limpar arquivos temporários automaticamente após concluir cada tarefa
            </label>

            <label className="flex items-center gap-2 text-xs text-[#CBD2E0] cursor-pointer">
              <input
                type="checkbox"
                checked={config.general.notifications}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    general: {
                      ...config.general,
                      notifications: e.target.checked,
                    },
                  })
                }
                className="accent-[#4F7CFF]"
              />
              Exibir avisos ao finalizar tarefas na fila
            </label>
          </div>
        </div>

        {/* Local Folder (Browser/Vercel) or Portable Directories (Server) */}
        {runtimeMode === 'browser' ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
                Pasta local no PC (Sincronização automática)
              </h2>
              <p className="text-xs leading-relaxed text-[#949CAE]">
                Vincule uma pasta do seu Windows (ex.: <code className="font-mono text-[#CBD2E0]">Documents\MultitoolStudio</code>).
                Sempre que você exportar um GIF ou converter áudio/vídeo, o arquivo será salvo automaticamente dentro de <code className="font-mono text-[#CBD2E0]">GIFs\</code>, <code className="font-mono text-[#CBD2E0]">Videos\</code> ou <code className="font-mono text-[#CBD2E0]">Audios\</code>, junto com o backup do histórico em <code className="font-mono text-[#CBD2E0]">data\history.json</code>.
              </p>
              {folderStatus?.connected && (
                <div className="pt-2 text-xs text-[#EDF0F7]">
                  Pasta atual: <span className="font-mono text-[#4F7CFF]">{folderStatus.folderName}</span>{' '}
                  ({folderStatus.permissionGranted ? 'permissão ativa' : 'clique em reconectar'})
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePickFolder}
                className="inline-flex items-center gap-2 rounded-lg bg-[#4F7CFF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#3F6DF5] transition-colors"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {folderStatus?.connected ? 'Trocar pasta no PC' : 'Escolher pasta no PC'}
              </button>

              {folderStatus?.connected && !folderStatus.permissionGranted && (
                <button
                  type="button"
                  onClick={handleReconnectFolder}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#181C26] px-3.5 py-2 text-xs font-medium text-[#CBD2E0] hover:text-white"
                >
                  Reconectar permissão
                </button>
              )}

              {folderStatus?.connected && (
                <button
                  type="button"
                  onClick={handleDisconnectFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#181C26] px-3 py-2 text-xs text-[#949CAE] hover:text-red-300"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Desvincular
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
              Diretórios relativos (Modo Portátil)
            </h2>

            {(
              [
                ['gifs', 'Pasta padrão de GIFs'],
                ['videos', 'Pasta padrão de Vídeos'],
                ['audios', 'Pasta padrão de Áudios'],
                ['downloads', 'Pasta padrão de Downloads'],
                ['temp', 'Pasta temporária'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="block text-xs text-[#949CAE]">{label}</label>
                <input
                  type="text"
                  value={config.directories[key]}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      directories: { ...config.directories, [key]: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
                />
              </div>
            ))}
          </div>
        )}

        {/* External Tools */}
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
              Motores de processamento
            </h2>
            {runtimeMode === 'server' && (
              <button
                type="button"
                disabled={detecting}
                onClick={handleDetectTools}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#181C26] px-3 py-1.5 text-xs font-medium text-[#CBD2E0] hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`} />
                Detectar automaticamente
              </button>
            )}
          </div>

          {[
            {
              key: 'ffmpegPath' as const,
              label: 'FFmpeg',
              status: toolsReport?.ffmpeg,
            },
            {
              key: 'ffprobePath' as const,
              label: 'FFprobe',
              status: toolsReport?.ffprobe,
            },
            ...(runtimeMode === 'server'
              ? [
                  {
                    key: 'ytdlpPath' as const,
                    label: 'yt-dlp',
                    status: toolsReport?.ytdlp,
                  },
                ]
              : []),
          ].map((item) => (
            <div key={item.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#949CAE]">{item.label}</span>
                {item.status && (
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      item.status.available ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {item.status.available ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    {item.status.available
                      ? `Disponível · ${item.status.version || 'OK'}`
                      : 'Indisponível'}
                  </span>
                )}
              </div>
              <input
                type="text"
                disabled={runtimeMode === 'browser'}
                value={config.tools[item.key]}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    tools: { ...config.tools, [item.key]: e.target.value },
                  })
                }
                placeholder="Detecção automática"
                className="w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] disabled:opacity-60 focus:border-[#4F7CFF] focus:outline-none"
              />
            </div>
          ))}
        </div>

        {/* Windows 11 Desktop Info */}
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h2 className="font-display text-sm font-semibold text-[#EDF0F7]">
              {runtimeMode === 'browser'
                ? 'Modo Aplicativo Desktop (Edge / PWA Offline)'
                : 'Distribuição Portátil Windows 11 (Python / PySide6)'}
            </h2>
            <p className="text-xs leading-relaxed text-[#949CAE]">
              {runtimeMode === 'browser'
                ? 'Este aplicativo funciona offline como PWA no Microsoft Edge ou Chrome. Sempre que uma nova versão for publicada na Vercel, o Service Worker atualiza os arquivos automaticamente sem precisar reinstalar.'
                : 'Baixe o pacote de código-fonte estruturado para Windows 11 64 bits com PySide6, Pillow, FFmpeg, FFprobe, yt-dlp, inicializador Iniciar.bat e script build_portable.ps1.'}
            </p>
          </div>
          {runtimeMode === 'server' && (
            <div>
              <button
                type="button"
                onClick={onDownloadPortable}
                className="inline-flex items-center gap-2 rounded-lg border border-[#4F7CFF]/40 bg-[#4F7CFF]/15 px-4 py-2 text-xs font-medium text-[#AFC4FF] hover:bg-[#4F7CFF]/25 hover:text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar Multitool-Studio-Windows11-Portable.zip
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Operation Logs */}
      <div className="rounded-xl border border-white/[0.07] bg-[#12151C] overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
          <span className="text-sm font-medium text-[#EDF0F7]">
            Registro de eventos e erros (<span className="font-mono">{logs.length}</span>)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadLogs}
              className="rounded px-2.5 py-1 text-xs text-[#949CAE] hover:bg-white/[0.05] hover:text-white"
            >
              Atualizar
            </button>
            <button
              type="button"
              onClick={handleClearLogs}
              className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs text-[#949CAE] hover:bg-red-500/15 hover:text-red-300"
            >
              <Trash2 className="h-3 w-3" />
              Limpar
            </button>
          </div>
        </div>
        <div className="max-h-56 overflow-y-auto bg-[#0B0D11] p-3 font-mono text-[11px] space-y-1">
          {logs.length === 0 ? (
            <div className="py-4 text-center text-[#6E778A]">Nenhum evento registrado.</div>
          ) : (
            logs.map((entry, idx) => (
              <div key={`${entry.timestamp}_${idx}`} className="flex gap-2">
                <span className="text-[#5E677A] shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString('pt-BR')}
                </span>
                <span
                  className={`shrink-0 ${
                    entry.level === 'ERROR'
                      ? 'text-red-400'
                      : entry.level === 'WARN'
                        ? 'text-amber-400'
                        : 'text-[#4F7CFF]'
                  }`}
                >
                  [{entry.level}]
                </span>
                <span className="text-[#8A93A6] shrink-0">[{entry.module}]</span>
                <span className="text-[#CBD2E0] break-all">{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
