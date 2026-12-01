import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { logEvent } from './loggingService.ts';
import { ensureAppDirectories, getAppPaths, toRelativePortablePath } from './paths.ts';

const execFileAsync = promisify(execFile);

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

export const APP_VERSION = '1.0.0';

function getDefaultConfig(): AppConfig {
  const paths = ensureAppDirectories();
  return {
    general: {
      language: 'pt-BR',
      theme: 'dark',
      notifications: true,
      startView: 'dashboard',
    },
    directories: {
      gifs: toRelativePortablePath(paths.gifsDir),
      videos: toRelativePortablePath(paths.videosDir),
      audios: toRelativePortablePath(paths.audiosDir),
      downloads: toRelativePortablePath(paths.downloadsDir),
      temp: toRelativePortablePath(paths.tempDir),
    },
    tools: {
      ffmpegPath: '',
      ffprobePath: '',
      ytdlpPath: '',
    },
    processing: {
      maxConcurrentTasks: 2,
      defaultQuality: 'balanced',
      cleanTempAfterJob: true,
      overwritePolicy: 'rename',
    },
  };
}

export function loadConfig(): AppConfig {
  const { configPath } = ensureAppDirectories();
  const defaults = getDefaultConfig();

  if (!fs.existsSync(configPath)) {
    saveConfig(defaults);
    return defaults;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return {
      general: { ...defaults.general, ...(parsed.general || {}) },
      directories: { ...defaults.directories, ...(parsed.directories || {}) },
      tools: { ...defaults.tools, ...(parsed.tools || {}) },
      processing: { ...defaults.processing, ...(parsed.processing || {}) },
    };
  } catch (err) {
    logEvent('WARN', 'config', `Falha ao ler config.json; restaurando padrões: ${String(err)}`);
    return defaults;
  }
}

export function saveConfig(next: AppConfig): AppConfig {
  const { configPath } = ensureAppDirectories();
  const sanitized: AppConfig = {
    general: {
      language: 'pt-BR',
      theme: 'dark',
      notifications: Boolean(next.general?.notifications),
      startView: next.general?.startView || 'dashboard',
    },
    directories: {
      gifs: next.directories?.gifs || 'output/GIFs',
      videos: next.directories?.videos || 'output/Videos',
      audios: next.directories?.audios || 'output/Audios',
      downloads: next.directories?.downloads || 'output/Downloads',
      temp: next.directories?.temp || 'runtime/temp',
    },
    tools: {
      ffmpegPath: (next.tools?.ffmpegPath || '').trim(),
      ffprobePath: (next.tools?.ffprobePath || '').trim(),
      ytdlpPath: (next.tools?.ytdlpPath || '').trim(),
    },
    processing: {
      maxConcurrentTasks: Math.min(4, Math.max(1, Number(next.processing?.maxConcurrentTasks) || 2)),
      defaultQuality: next.processing?.defaultQuality || 'balanced',
      cleanTempAfterJob: Boolean(next.processing?.cleanTempAfterJob ?? true),
      overwritePolicy: next.processing?.overwritePolicy || 'rename',
    },
  };
  fs.writeFileSync(configPath, JSON.stringify(sanitized, null, 2), 'utf8');
  return sanitized;
}

async function resolveExecutableCandidate(
  configuredPath: string,
  candidates: string[],
  whichName: string,
): Promise<string | null> {
  const { rootDir } = getAppPaths();

  if (configuredPath) {
    const resolved = path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(rootDir, configuredPath);
    if (fs.existsSync(resolved)) {
      return resolved;
    }
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, [whichName], { timeout: 3000 });
    const first = stdout.trim().split(/\r?\n/)[0];
    if (first && fs.existsSync(first)) {
      return first;
    }
  } catch {
    // Not in PATH
  }

  return null;
}

async function probeBinary(
  name: 'ffmpeg' | 'ffprobe' | 'yt-dlp',
  binPath: string | null,
  versionArg: string,
): Promise<ToolStatus> {
  if (!binPath) {
    return {
      name,
      available: false,
      path: '',
      version: null,
      error: `${name} não encontrado no ambiente.`,
    };
  }

  try {
    const { stdout } = await execFileAsync(binPath, [versionArg], { timeout: 5000 });
    const firstLine = stdout.trim().split(/\r?\n/)[0] || '';
    let version = firstLine;
    if (name === 'ffmpeg' || name === 'ffprobe') {
      const m = firstLine.match(/version\s+([^\s]+)/i);
      if (m) version = m[1];
    }
    return {
      name,
      available: true,
      path: binPath,
      version,
    };
  } catch (err) {
    return {
      name,
      available: false,
      path: binPath,
      version: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function detectExternalTools(forceSavePaths = false): Promise<SystemToolsReport> {
  const { rootDir, engineDir } = getAppPaths();
  const config = loadConfig();
  const isWin = process.platform === 'win32';
  const exe = isWin ? '.exe' : '';

  const ffmpegBin = await resolveExecutableCandidate(
    config.tools.ffmpegPath,
    [path.join(engineDir, `ffmpeg${exe}`), `/usr/bin/ffmpeg`],
    'ffmpeg',
  );
  const ffprobeBin = await resolveExecutableCandidate(
    config.tools.ffprobePath,
    [path.join(engineDir, `ffprobe${exe}`), `/usr/bin/ffprobe`],
    'ffprobe',
  );
  const ytdlpBin = await resolveExecutableCandidate(
    config.tools.ytdlpPath,
    [
      path.join(engineDir, `yt-dlp${exe}`),
      path.join(rootDir, 'node_modules', 'youtube-dl-exec', 'bin', `yt-dlp${exe}`),
      path.join(process.cwd(), 'node_modules', 'youtube-dl-exec', 'bin', `yt-dlp${exe}`),
      '/usr/local/bin/yt-dlp',
      '/usr/bin/yt-dlp',
    ],
    'yt-dlp',
  );

  const [ffmpeg, ffprobe, ytdlp] = await Promise.all([
    probeBinary('ffmpeg', ffmpegBin, '-version'),
    probeBinary('ffprobe', ffprobeBin, '-version'),
    probeBinary('yt-dlp', ytdlpBin, '--version'),
  ]);

  if (forceSavePaths) {
    saveConfig({
      ...config,
      tools: {
        ffmpegPath: ffmpeg.available ? ffmpeg.path : config.tools.ffmpegPath,
        ffprobePath: ffprobe.available ? ffprobe.path : config.tools.ffprobePath,
        ytdlpPath: ytdlp.available ? ytdlp.path : config.tools.ytdlpPath,
      },
    });
  }

  return {
    ffmpeg,
    ffprobe,
    ytdlp,
    appVersion: APP_VERSION,
    platform: `${process.platform} (${process.arch})`,
    portableRoot: rootDir,
  };
}
