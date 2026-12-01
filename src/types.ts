export type NavSection =
  | 'dashboard'
  | 'gif'
  | 'converter'
  | 'downloader'
  | 'tasks'
  | 'history'
  | 'settings';

export interface ToolStatus {
  name: 'ffmpeg' | 'ffprobe' | 'yt-dlp';
  available: boolean;
  path: string;
  version: string | null;
  error?: string;
}

export interface SystemToolsReport {
  ffmpeg: ToolStatus;
  ffprobe: ToolStatus;
  ytdlp: ToolStatus;
  appVersion: string;
  platform: string;
  portableRoot: string;
}

export interface AppConfig {
  general: {
    language: 'pt-BR';
    theme: 'dark';
    notifications: boolean;
    startView: 'dashboard' | 'gif' | 'converter' | 'downloader';
  };
  directories: {
    gifs: string;
    videos: string;
    audios: string;
    downloads: string;
    temp: string;
  };
  tools: {
    ffmpegPath: string;
    ffprobePath: string;
    ytdlpPath: string;
  };
  processing: {
    maxConcurrentTasks: number;
    defaultQuality: 'high' | 'balanced' | 'compact';
    cleanTempAfterJob: boolean;
    overwritePolicy: 'rename' | 'overwrite' | 'error';
  };
}

export interface TaskItem {
  id: string;
  name: string;
  tool: 'gif' | 'converter' | 'downloader';
  operationType: string;
  sourceName: string;
  destinationPath: string;
  outputFormat: string;
  progress: number;
  status: 'Aguardando' | 'Em processamento' | 'Concluída' | 'Cancelada' | 'Erro';
  statusText: string;
  speed?: string;
  etaSec?: number | null;
  startedAt: string | null;
  createdAt: string;
  finishedAt: string | null;
  durationMs: number;
  fileSize: number;
  errorMessage: string | null;
}

export interface HistoryRecord {
  id: string;
  created_at: string;
  tool: 'gif' | 'converter' | 'downloader';
  source_name: string;
  output_name: string;
  output_format: string;
  output_path: string;
  status: 'Concluída' | 'Cancelada' | 'Erro';
  duration_ms: number;
  file_size: number;
  error_message: string | null;
}

export interface SystemStatusResponse {
  appVersion: string;
  tools: SystemToolsReport;
  config: AppConfig;
  stats: {
    completedCount: number;
    errorCount: number;
    activeTasksCount: number;
    totalProcessedBytes: number;
    freeDiskBytes: number | null;
  };
  recentFiles: HistoryRecord[];
}

export interface MediaProbeInfo {
  fileName: string;
  formatName: string;
  formatLongName: string;
  durationSec: number;
  durationFormatted: string;
  sizeBytes: number;
  bitRate: number;
  video: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    pixFmt: string;
  } | null;
  audio: {
    codec: string;
    sampleRate: number;
    channels: number;
    channelLayout: string;
    bitRate: number;
  } | null;
}

export interface YoutubeFormatOption {
  formatId: string;
  ext: string;
  kind: 'video+audio' | 'video' | 'audio';
  resolution: string;
  height: number | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  abr: number | null;
  tbr: number | null;
  filesize: number | null;
  note: string;
}

export interface YoutubeInspectResult {
  id: string;
  url: string;
  title: string;
  channel: string;
  durationSec: number;
  durationFormatted: string;
  thumbnail: string | null;
  extractor: string;
  availableHeights: number[];
  formats: YoutubeFormatOption[];
}

export interface LogEntry {
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  module: string;
  message: string;
}
