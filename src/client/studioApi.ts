import type {
  AppConfig,
  HistoryRecord,
  LogEntry,
  MediaProbeInfo,
  SystemStatusResponse,
  TaskItem,
} from '../types';
import {
  clearBrowserHistory,
  clearBrowserLogs,
  deleteBrowserHistoryRecord,
  getLocalOutputBlob,
  listBrowserHistoryRecords,
  listBrowserLogs,
  loadBrowserConfig,
  saveBrowserConfig,
} from './localDb';
import { syncMetadataToLinkedFolder } from './localFolder';
import { browserTaskRunner, probeMediaWasm } from './wasmEngine';

export type RuntimeMode = 'server' | 'browser';

export async function detectRuntimeMode(): Promise<{
  mode: RuntimeMode;
  initialStatus: SystemStatusResponse;
}> {
  try {
    const res = await fetch('/api/system/status', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as SystemStatusResponse;
      return { mode: 'server', initialStatus: data };
    }
  } catch {
    // Offline or static hosting (Vercel)
  }

  const initialStatus = await buildBrowserSystemStatus();
  return { mode: 'browser', initialStatus };
}

export async function buildBrowserSystemStatus(): Promise<SystemStatusResponse> {
  const [config, allHistory] = await Promise.all([
    loadBrowserConfig(),
    listBrowserHistoryRecords(),
  ]);
  const completed = allHistory.filter((r) => r.status === 'Concluída');
  const errors = allHistory.filter((r) => r.status === 'Erro');
  const totalBytes = completed.reduce((acc, r) => acc + (r.file_size || 0), 0);
  const tasks = browserTaskRunner.list();
  const activeCount = tasks.filter(
    (t) => t.status === 'Aguardando' || t.status === 'Em processamento',
  ).length;

  let freeBytes: number | null = null;
  if (navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (est.quota && est.usage !== undefined) {
        freeBytes = Math.max(0, est.quota - est.usage);
      }
    } catch {
      // Ignore
    }
  }

  return {
    appVersion: '1.0.0',
    tools: {
      ffmpeg: {
        name: 'ffmpeg',
        available: true,
        path: 'WebAssembly (/ffmpeg/ffmpeg-core.wasm)',
        version: 'WASM 5.1 (Offline)',
      },
      ffprobe: {
        name: 'ffprobe',
        available: true,
        path: 'WebAssembly (/ffmpeg/ffmpeg-core.wasm)',
        version: 'WASM 5.1 (Offline)',
      },
      ytdlp: {
        name: 'yt-dlp',
        available: false,
        path: 'Não disponível no modo estático/Vercel',
        version: null,
      },
      appVersion: '1.0.0',
      platform: 'PWA / Navegador Local',
      portableRoot: 'IndexedDB + Pasta Local',
    },
    config,
    stats: {
      completedCount: completed.length,
      errorCount: errors.length,
      activeTasksCount: activeCount,
      totalProcessedBytes: totalBytes,
      freeDiskBytes: freeBytes,
    },
    recentFiles: allHistory.slice(0, 8),
  };
}

export async function fetchSystemStatusClient(mode: RuntimeMode): Promise<SystemStatusResponse | null> {
  if (mode === 'browser') {
    return buildBrowserSystemStatus();
  }
  try {
    const res = await fetch('/api/system/status');
    if (res.ok) return (await res.json()) as SystemStatusResponse;
  } catch {
    // Ignore
  }
  return null;
}

export async function probeMediaClient(mode: RuntimeMode, file: File): Promise<MediaProbeInfo> {
  if (mode === 'browser') {
    return probeMediaWasm(file);
  }
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/probe', { method: 'POST', body: fd });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Falha ao analisar mídia com FFprobe.');
  return data as MediaProbeInfo;
}

export async function createGifJobClient(
  mode: RuntimeMode,
  params: {
    files: File[];
    durationsMs: number[];
    outputName: string;
    outputDir: string;
    width: number;
    height: number;
    framingMode: 'fit' | 'fill' | 'stretch';
    resizeMethod: 'lanczos' | 'bicubic' | 'bilinear' | 'neighbor';
    speedMultiplier: number;
    loopCount: number;
    pauseBetweenMs: number;
    maxColors: number;
    dither: 'floyd_steinberg' | 'bayer' | 'none';
  },
): Promise<TaskItem> {
  if (mode === 'browser') {
    return browserTaskRunner.enqueueGif(params);
  }

  const formData = new FormData();
  params.files.forEach((f) => formData.append('images', f));
  formData.append(
    'metadata',
    JSON.stringify({
      outputName: params.outputName,
      outputDir: params.outputDir,
      width: params.width,
      height: params.height,
      framingMode: params.framingMode,
      resizeMethod: params.resizeMethod,
      speedMultiplier: params.speedMultiplier,
      loopCount: params.loopCount,
      pauseBetweenMs: params.pauseBetweenMs,
      maxColors: params.maxColors,
      dither: params.dither,
      slides: params.durationsMs.map((durationMs, index) => ({ index, durationMs })),
    }),
  );

  const res = await fetch('/api/gif/create', { method: 'POST', body: formData });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erro ao enviar imagens para geração de GIF.');
  return data as TaskItem;
}

export async function startConversionJobsClient(
  mode: RuntimeMode,
  params: {
    entries: Array<{ file: File; customOutName: string }>;
    category: 'video' | 'audio';
    outputFormat: string;
    outputDir: string;
    preset: string;
    videoCodec: string;
    audioCodec: string;
    videoBitrate: string;
    audioBitrate: string;
    resolution: string;
    fps: string;
    sampleRate: string;
    audioChannels: string;
    stripMetadata: boolean;
  },
): Promise<TaskItem[]> {
  if (mode === 'browser') {
    return params.entries.map((entry) =>
      browserTaskRunner.enqueueConversion({
        file: entry.file,
        outputName: entry.customOutName,
        outputFormat: params.outputFormat,
        category: params.category,
        preset: params.preset,
        videoCodec: params.videoCodec,
        audioCodec: params.audioCodec,
        videoBitrate: params.videoBitrate,
        audioBitrate: params.audioBitrate,
        resolution: params.resolution,
        fps: params.fps,
        sampleRate: params.sampleRate,
        audioChannels: params.audioChannels,
        stripMetadata: params.stripMetadata,
      }),
    );
  }

  const fd = new FormData();
  params.entries.forEach((e) => fd.append('files', e.file));
  fd.append(
    'settings',
    JSON.stringify({
      outputFormat: params.outputFormat,
      outputDir: params.outputDir,
      preset: params.preset,
      videoCodec: params.category === 'audio' ? 'none' : params.videoCodec,
      audioCodec: params.audioCodec,
      videoBitrate: params.videoBitrate,
      audioBitrate: params.audioBitrate,
      resolution: params.resolution,
      fps: params.fps,
      sampleRate: params.sampleRate,
      audioChannels: params.audioChannels,
      stripMetadata: params.stripMetadata,
      customNames: params.entries.map((e) => e.customOutName),
    }),
  );

  const res = await fetch('/api/converter/start', { method: 'POST', body: fd });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erro ao iniciar conversão.');
  return (data.tasks || []) as TaskItem[];
}

export async function cancelTaskClient(mode: RuntimeMode, id: string): Promise<void> {
  if (mode === 'browser') {
    browserTaskRunner.cancel(id);
    return;
  }
  await fetch(`/api/tasks/${id}/cancel`, { method: 'POST' });
}

export async function removeTaskClient(mode: RuntimeMode, id: string): Promise<void> {
  if (mode === 'browser') {
    browserTaskRunner.remove(id);
    return;
  }
  await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
}

export async function clearFinishedTasksClient(mode: RuntimeMode): Promise<void> {
  if (mode === 'browser') {
    browserTaskRunner.clearFinished();
    return;
  }
  await fetch('/api/tasks', { method: 'DELETE' });
}

export async function fetchHistoryClient(
  mode: RuntimeMode,
  filter: { tool?: string; status?: string; search?: string; dateFrom?: string },
): Promise<HistoryRecord[]> {
  if (mode === 'browser') {
    return listBrowserHistoryRecords(filter);
  }
  const params = new URLSearchParams();
  if (filter.tool && filter.tool !== 'all') params.set('tool', filter.tool);
  if (filter.status && filter.status !== 'all') params.set('status', filter.status);
  if (filter.search?.trim()) params.set('search', filter.search.trim());
  if (filter.dateFrom) params.set('dateFrom', filter.dateFrom);

  const res = await fetch(`/api/history?${params.toString()}`);
  if (!res.ok) return [];
  return (await res.json()) as HistoryRecord[];
}

export async function deleteHistoryClient(mode: RuntimeMode, id: string): Promise<void> {
  if (mode === 'browser') {
    await deleteBrowserHistoryRecord(id);
    return;
  }
  await fetch(`/api/history/${id}`, { method: 'DELETE' });
}

export async function clearHistoryClient(mode: RuntimeMode): Promise<void> {
  if (mode === 'browser') {
    await clearBrowserHistory();
    return;
  }
  await fetch('/api/history', { method: 'DELETE' });
}

export async function saveConfigClient(mode: RuntimeMode, cfg: AppConfig): Promise<AppConfig> {
  if (mode === 'browser') {
    const saved = await saveBrowserConfig(cfg);
    const hist = await listBrowserHistoryRecords();
    await syncMetadataToLinkedFolder(saved, hist);
    return saved;
  }
  const res = await fetch('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cfg),
  });
  return (await res.json()) as AppConfig;
}

export async function fetchLogsClient(mode: RuntimeMode): Promise<LogEntry[]> {
  if (mode === 'browser') {
    return listBrowserLogs(60);
  }
  const res = await fetch('/api/logs?limit=60');
  return res.ok ? ((await res.json()) as LogEntry[]) : [];
}

export async function clearLogsClient(mode: RuntimeMode): Promise<void> {
  if (mode === 'browser') {
    await clearBrowserLogs();
    return;
  }
  await fetch('/api/logs', { method: 'DELETE' });
}

export async function downloadOutputFileClient(filePath: string, fileName: string): Promise<void> {
  if (filePath.startsWith('idb://')) {
    const blob = await getLocalOutputBlob(filePath);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return;
  }
  window.location.assign(`/api/files/download?path=${encodeURIComponent(filePath)}`);
}

export async function resolveOutputPreviewUrl(filePath: string): Promise<string | null> {
  if (!filePath) return null;
  if (filePath.startsWith('idb://')) {
    const blob = await getLocalOutputBlob(filePath);
    return blob ? URL.createObjectURL(blob) : null;
  }
  return `/api/files/preview?path=${encodeURIComponent(filePath)}`;
}
