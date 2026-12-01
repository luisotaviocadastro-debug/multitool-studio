import {
  CheckCircle2,
  Download,
  FileAudio,
  History,
  ImagePlus,
  LayoutDashboard,
  ListTodo,
  Menu,
  Settings,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  detectRuntimeMode,
  fetchSystemStatusClient,
  type RuntimeMode,
} from './client/studioApi';
import { browserTaskRunner } from './client/wasmEngine';
import { ConverterView } from './components/ConverterView';
import { DashboardView } from './components/DashboardView';
import { DownloaderView } from './components/DownloaderView';
import { GifMakerView } from './components/GifMakerView';
import { HistoryView } from './components/HistoryView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { TaskQueueView } from './components/TaskQueueView';
import type {
  AppConfig,
  NavSection,
  SystemStatusResponse,
  SystemToolsReport,
  TaskItem,
} from './types';

export default function App() {
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>('server');
  const [modeReady, setModeReady] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const initializedStartViewRef = useRef(false);
  const prevTaskStatusRef = useRef<Map<string, TaskItem['status']>>(new Map());

  const refreshStatus = useCallback(
    async (overrideMode?: RuntimeMode) => {
      const targetMode = overrideMode || runtimeMode;
      const next = await fetchSystemStatusClient(targetMode);
      if (next) setSystemStatus(next);
    },
    [runtimeMode],
  );

  // Detect whether Express backend is available or running standalone (Vercel/PWA)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { mode, initialStatus } = await detectRuntimeMode();
      if (cancelled) return;
      setRuntimeMode(mode);
      setSystemStatus(initialStatus);
      setModeReady(true);

      if (!initializedStartViewRef.current) {
        initializedStartViewRef.current = true;
        const startView = initialStatus.config?.general?.startView;
        if (startView && !(mode === 'browser' && startView === 'downloader')) {
          setActiveSection(startView);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTaskUpdates = useCallback(
    (nextTasks: TaskItem[], currentMode: RuntimeMode) => {
      setTasks(nextTasks);

      let anyFinishedNow = false;
      for (const t of nextTasks) {
        const prev = prevTaskStatusRef.current.get(t.id);
        if (prev && prev !== t.status && (t.status === 'Concluída' || t.status === 'Erro')) {
          anyFinishedNow = true;
          if (systemStatus?.config?.general?.notifications !== false) {
            setToastMsg(
              t.status === 'Concluída'
                ? `Concluído: ${t.name}`
                : `Erro em ${t.name}: ${t.errorMessage || 'falha no processamento'}`,
            );
            setTimeout(() => setToastMsg(null), 4000);
          }
        }
        prevTaskStatusRef.current.set(t.id, t.status);
      }

      if (anyFinishedNow) {
        void refreshStatus(currentMode);
      }
    },
    [refreshStatus, systemStatus?.config?.general?.notifications],
  );

  useEffect(() => {
    if (!modeReady) return;

    if (runtimeMode === 'browser') {
      return browserTaskRunner.subscribe((nextTasks) => {
        handleTaskUpdates(nextTasks, 'browser');
      });
    }

    void fetch('/api/tasks')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setTasks(list))
      .catch(() => {});

    const es = new EventSource('/api/tasks/stream');
    es.onmessage = (event) => {
      try {
        const nextTasks: TaskItem[] = JSON.parse(event.data);
        handleTaskUpdates(nextTasks, 'server');
      } catch {
        // Ignore malformed SSE frame
      }
    };
    return () => {
      es.close();
    };
  }, [modeReady, runtimeMode, handleTaskUpdates]);

  const activeTasksCount = useMemo(
    () => tasks.filter((t) => t.status === 'Aguardando' || t.status === 'Em processamento').length,
    [tasks],
  );

  const navItems = useMemo(() => {
    const items: Array<{
      id: NavSection;
      label: string;
      icon: typeof LayoutDashboard;
      count?: number;
    }> = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'gif', label: 'GIF Maker', icon: ImagePlus },
      { id: 'converter', label: 'Conversor', icon: FileAudio },
    ];
    if (runtimeMode === 'server') {
      items.push({ id: 'downloader', label: 'YouTube Downloader', icon: Download });
    }
    items.push(
      { id: 'tasks', label: 'Fila de tarefas', icon: ListTodo, count: activeTasksCount },
      { id: 'history', label: 'Histórico', icon: History },
      { id: 'settings', label: 'Configurações', icon: Settings },
    );
    return items;
  }, [runtimeMode, activeTasksCount]);

  const handleNavigate = (section: NavSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const handleDownloadPortable = () => {
    if (runtimeMode === 'server') {
      window.location.assign('/api/portable-package/download');
    } else {
      handleNavigate('settings');
    }
  };

  const handleConfigSaved = (nextConfig: AppConfig) => {
    setSystemStatus((prev) => (prev ? { ...prev, config: nextConfig } : prev));
  };

  const handleToolsDetected = (report: SystemToolsReport) => {
    setSystemStatus((prev) => (prev ? { ...prev, tools: report } : prev));
  };

  const ffmpegTool = systemStatus?.tools.ffmpeg;
  const ytdlpTool = systemStatus?.tools.ytdlp;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0B0D11] text-[#EDF0F7]">
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-white/[0.07] bg-[#0F1218] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-white/[0.07] px-5">
          <span className="font-display text-base font-bold tracking-tight text-[#EDF0F7] whitespace-nowrap">
            Multitool Studio
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded p-1 text-[#8A93A6] hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#4F7CFF]/15 text-white'
                    : 'text-[#949CAE] hover:bg-white/[0.04] hover:text-[#EDF0F7]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 ${isActive ? 'text-[#4F7CFF]' : 'text-[#7D8699]'}`}
                  />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="font-mono text-xs font-semibold text-[#4F7CFF] tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-white/[0.07] px-4 py-3 text-[11px] text-[#6E778A]">
          <PWAInstallButton />
          <div>
            <div>
              {runtimeMode === 'browser' ? 'Edição Web App (Offline)' : 'Edição Portátil Desktop'}
            </div>
            <div className="mt-0.5 font-mono tabular-nums">
              v{systemStatus?.appVersion || '1.0.0'} · PT-BR
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-white/[0.07] bg-[#0F1218] px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#EDF0F7]"
          >
            <Menu className="h-5 w-5" />
            <span>Multitool Studio</span>
          </button>
          <div className="flex items-center gap-3">
            <PWAInstallButton />
            <span className="font-mono text-xs text-[#8A93A6] tabular-nums">
              {activeTasksCount} em fila
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-7">
          <div className="mx-auto max-w-6xl">
            {toastMsg && (
              <div className="mb-5 flex items-center justify-between rounded-lg border border-white/[0.1] bg-[#161A24] px-4 py-2.5 text-xs text-[#EDF0F7]">
                <span>{toastMsg}</span>
                <button
                  type="button"
                  onClick={() => setToastMsg(null)}
                  className="text-[#8A93A6] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {activeSection === 'dashboard' && (
              <DashboardView
                runtimeMode={runtimeMode}
                status={systemStatus}
                tasks={tasks}
                onNavigate={handleNavigate}
                onRefresh={() => void refreshStatus()}
                onDownloadPortable={handleDownloadPortable}
              />
            )}

            {activeSection === 'gif' && (
              <GifMakerView
                runtimeMode={runtimeMode}
                tasks={tasks}
                defaultOutputDir={systemStatus?.config.directories.gifs || 'output/GIFs'}
              />
            )}

            {activeSection === 'converter' && (
              <ConverterView
                runtimeMode={runtimeMode}
                tasks={tasks}
                defaultVideoDir={systemStatus?.config.directories.videos || 'output/Videos'}
                defaultAudioDir={systemStatus?.config.directories.audios || 'output/Audios'}
              />
            )}

            {activeSection === 'downloader' && runtimeMode === 'server' && (
              <DownloaderView
                tasks={tasks}
                defaultDownloadDir={
                  systemStatus?.config.directories.downloads || 'output/Downloads'
                }
                onTaskCreated={() => {}}
              />
            )}

            {activeSection === 'tasks' && (
              <TaskQueueView
                runtimeMode={runtimeMode}
                tasks={tasks}
              />
            )}

            {activeSection === 'history' && <HistoryView runtimeMode={runtimeMode} />}

            {activeSection === 'settings' && (
              <SettingsView
                runtimeMode={runtimeMode}
                initialConfig={systemStatus?.config || null}
                toolsReport={systemStatus?.tools || null}
                onConfigSaved={handleConfigSaved}
                onToolsDetected={handleToolsDetected}
                onDownloadPortable={handleDownloadPortable}
              />
            )}
          </div>
        </main>

        {/* Bottom Status Bar */}
        <footer className="flex h-9 shrink-0 items-center justify-between border-t border-white/[0.07] bg-[#0F1218] px-5 text-[11px] text-[#8A93A6]">
          <div className="flex items-center gap-4 tabular-nums">
            <span>
              Estado:{' '}
              <strong className="font-medium text-[#CBD2E0]">
                {activeTasksCount > 0
                  ? `Processando (${activeTasksCount} na fila)`
                  : 'Pronto'}
              </strong>
            </span>
            <span aria-hidden="true" className="text-white/15">
              |
            </span>
            <button
              type="button"
              onClick={() => handleNavigate('tasks')}
              className="hover:text-white transition-colors"
            >
              Tarefas ativas: <span className="font-mono text-[#EDF0F7]">{activeTasksCount}</span>
            </button>
            <OfflineIndicator />
          </div>

          <div className="flex items-center gap-4 tabular-nums">
            <span className="hidden sm:inline-flex items-center gap-1">
              {ffmpegTool?.available ? (
                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              ) : (
                <XCircle className="h-3 w-3 text-red-400" />
              )}
              <span>FFmpeg {ffmpegTool?.version || 'indisponível'}</span>
            </span>

            {runtimeMode === 'server' && (
              <span className="hidden sm:inline-flex items-center gap-1">
                {ytdlpTool?.available ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                ) : (
                  <XCircle className="h-3 w-3 text-red-400" />
                )}
                <span>yt-dlp {ytdlpTool?.version || 'indisponível'}</span>
              </span>
            )}

            <span className="font-mono text-[#6E778A]">
              v{systemStatus?.appVersion || '1.0.0'}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
