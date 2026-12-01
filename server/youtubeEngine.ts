import { ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { detectExternalTools, loadConfig } from './configService.ts';
import { formatDuration } from './ffprobeEngine.ts';
import { logEvent } from './loggingService.ts';
import { getAppPaths, getFreeDiskSpaceBytes, resolveSafeOutputDir, sanitizeFilename } from './paths.ts';

const execFileAsync = promisify(execFile);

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

export interface YoutubeDownloadOptions {
  url: string;
  mode: 'video' | 'audio';
  outputFormat: 'mp4' | 'mkv' | 'webm' | 'mp3' | 'm4a' | 'wav';
  qualityHeight?: number | 'best';
  customName?: string;
  createSubfolder?: boolean;
  outputDir?: string;
  titleHint?: string;
  channelHint?: string;
}

export interface YoutubeProgressInfo {
  percent: number;
  speed: string;
  downloaded: string;
  eta: string;
  statusText: string;
}

export interface YoutubeDownloadResult {
  outputPath: string;
  fileName: string;
  fileSize: number;
  outputFormat: string;
}

export function validateMediaUrl(rawUrl: string): URL {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Informe uma URL válida para consultar.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Formato de URL inválido. Utilize um link começando com http:// ou https://.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Protocolo não suportado. Utilize apenas URLs HTTP ou HTTPS.');
  }
  if (trimmed.startsWith('-')) {
    throw new Error('URL inválida.');
  }
  return parsed;
}

export async function inspectMediaUrl(rawUrl: string): Promise<YoutubeInspectResult> {
  const parsed = validateMediaUrl(rawUrl);
  const tools = await detectExternalTools();
  if (!tools.ytdlp.available || !tools.ytdlp.path) {
    throw new Error('yt-dlp não está disponível no ambiente. Verifique as configurações.');
  }

  let stdout: string;
  try {
    const res = await execFileAsync(
      tools.ytdlp.path,
      ['--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download', '--', parsed.toString()],
      { timeout: 30000, maxBuffer: 15 * 1024 * 1024 },
    );
    stdout = res.stdout;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEvent('ERROR', 'youtube_engine', `Erro ao consultar URL (${parsed.hostname}): ${msg}`);
    if (msg.includes('Sign in to confirm') || msg.includes('bot')) {
      throw new Error('O provedor solicitou verificação de sessão para este vídeo no IP do servidor. Tente outro link público ou execute localmente com cookies autorizados.');
    }
    if (msg.includes('DRM') || msg.includes('Private') || msg.includes('unavailable')) {
      throw new Error('Conteúdo indisponível, privado ou protegido por controle de acesso/DRM.');
    }
    throw new Error(`Não foi possível consultar a URL com yt-dlp: ${msg.split('\n').slice(-2).join(' ')}`);
  }

  let info: Record<string, unknown>;
  try {
    info = JSON.parse(stdout) as Record<string, unknown>;
  } catch {
    throw new Error('Resposta JSON inválida recebida do yt-dlp.');
  }

  const rawFormats = Array.isArray(info.formats) ? (info.formats as Array<Record<string, unknown>>) : [];
  const parsedFormats: YoutubeFormatOption[] = [];
  const heightSet = new Set<number>();

  for (const f of rawFormats) {
    const vcodec = f.vcodec && f.vcodec !== 'none' ? String(f.vcodec) : null;
    const acodec = f.acodec && f.acodec !== 'none' ? String(f.acodec) : null;
    if (!vcodec && !acodec) continue;

    const kind: YoutubeFormatOption['kind'] = vcodec && acodec ? 'video+audio' : vcodec ? 'video' : 'audio';
    const height = typeof f.height === 'number' && f.height > 0 ? f.height : null;
    if (height && vcodec) heightSet.add(height);

    const width = typeof f.width === 'number' && f.width > 0 ? f.width : null;
    const resolution = width && height ? `${width}x${height}` : height ? `${height}p` : kind === 'audio' ? 'Somente áudio' : 'Desconhecido';
    const filesize = typeof f.filesize === 'number' ? f.filesize : typeof f.filesize_approx === 'number' ? f.filesize_approx : null;

    parsedFormats.push({
      formatId: String(f.format_id || ''),
      ext: String(f.ext || ''),
      kind,
      resolution,
      height,
      fps: typeof f.fps === 'number' ? f.fps : null,
      vcodec,
      acodec,
      abr: typeof f.abr === 'number' ? Math.round(f.abr) : null,
      tbr: typeof f.tbr === 'number' ? Math.round(f.tbr) : null,
      filesize,
      note: String(f.format_note || ''),
    });
  }

  const durationSec = typeof info.duration === 'number' ? info.duration : 0;

  return {
    id: String(info.id || ''),
    url: String(info.webpage_url || parsed.toString()),
    title: String(info.title || 'Mídia sem título'),
    channel: String(info.channel || info.uploader || 'Canal desconhecido'),
    durationSec,
    durationFormatted: formatDuration(durationSec),
    thumbnail: typeof info.thumbnail === 'string' ? info.thumbnail : null,
    extractor: String(info.extractor_key || info.extractor || 'yt-dlp'),
    availableHeights: Array.from(heightSet).sort((a, b) => b - a),
    formats: parsedFormats,
  };
}

export async function downloadMediaWithYtdlp(
  options: YoutubeDownloadOptions,
  signal: AbortSignal,
  onProgress: (info: YoutubeProgressInfo) => void,
): Promise<YoutubeDownloadResult> {
  const parsed = validateMediaUrl(options.url);
  const tools = await detectExternalTools();
  if (!tools.ytdlp.available || !tools.ytdlp.path) {
    throw new Error('yt-dlp não está disponível no ambiente.');
  }

  const paths = getAppPaths();
  const config = loadConfig();
  let targetDir = resolveSafeOutputDir(options.outputDir || config.directories.downloads, paths.downloadsDir);

  if (options.createSubfolder && options.channelHint) {
    const subDir = path.join(targetDir, sanitizeFilename(options.channelHint, 'Canal'));
    fs.mkdirSync(subDir, { recursive: true });
    targetDir = subDir;
  }

  const freeBytes = getFreeDiskSpaceBytes(targetDir);
  if (freeBytes !== null && freeBytes < 50 * 1024 * 1024) {
    throw new Error('Espaço em disco insuficiente para realizar o download.');
  }

  const baseName = options.customName?.trim()
    ? sanitizeFilename(options.customName, 'download')
    : '%(title)s';

  let outputTemplate = path.join(targetDir, `${baseName}.%(ext)s`);
  if (options.customName?.trim() && config.processing.overwritePolicy !== 'overwrite') {
    const candidate = path.join(targetDir, `${baseName}.${options.outputFormat}`);
    if (fs.existsSync(candidate)) {
      if (config.processing.overwritePolicy === 'error') {
        throw new Error(`O arquivo "${baseName}.${options.outputFormat}" já existe na pasta de destino.`);
      }
      outputTemplate = path.join(targetDir, `${baseName}_${Date.now()}.%(ext)s`);
    }
  }

  const args: string[] = [
    '--newline',
    '--progress',
    '--no-playlist',
    '--no-warnings',
    '--restrict-filenames',
    '--print',
    'after_move:MULTITOOL_FINAL_PATH:%(filepath)s',
  ];

  if (tools.ffmpeg.available && tools.ffmpeg.path) {
    args.push('--ffmpeg-location', path.dirname(tools.ffmpeg.path));
  }

  if (options.mode === 'audio') {
    args.push('-x', '--audio-format', options.outputFormat, '--audio-quality', '0');
  } else {
    const heightFilter = options.qualityHeight && options.qualityHeight !== 'best'
      ? `bestvideo[height<=${options.qualityHeight}]+bestaudio/best[height<=${options.qualityHeight}]`
      : 'bestvideo+bestaudio/best';
    args.push('-f', heightFilter, '--merge-output-format', options.outputFormat);
  }

  if (config.processing.overwritePolicy === 'overwrite') {
    args.push('--force-overwrites');
  } else {
    args.push('--no-overwrites');
  }

  args.push('-o', outputTemplate, '--', parsed.toString());

  onProgress({
    percent: 0,
    speed: '—',
    downloaded: '0 B',
    eta: '—',
    statusText: 'Iniciando conexão com yt-dlp...',
  });

  let finalFilePath = '';

  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }

    const child: ChildProcess = spawn(tools.ytdlp.path, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdoutBuf = '';

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) child.kill('SIGKILL');
        }, 1200);
      } catch {
        // Ignore
      }
      reject(new Error('CANCELLED'));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk) => {
      stdoutBuf += chunk.toString();
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('MULTITOOL_FINAL_PATH:')) {
          finalFilePath = line.slice('MULTITOOL_FINAL_PATH:'.length).trim();
          continue;
        }
        const dlMatch = line.match(
          /\[download\]\s+([\d.]+)%\s+of\s+~?\s*([^\s]+)\s+at\s+([^\s]+)\s+ETA\s+([^\s]+)/i,
        );
        if (dlMatch) {
          const pct = Math.min(99, Math.max(0, Math.round(Number(dlMatch[1]))));
          onProgress({
            percent: pct,
            downloaded: dlMatch[2],
            speed: dlMatch[3],
            eta: dlMatch[4],
            statusText: `Baixando (${pct}%) · ${dlMatch[3]}`,
          });
          continue;
        }
        if (line.includes('[ExtractAudio]') || line.includes('[Merger]')) {
          onProgress({
            percent: 96,
            speed: '—',
            downloaded: 'Finalizando',
            eta: '—',
            statusText: 'Convertendo / unindo faixas com FFmpeg...',
          });
        }
      }
    });

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });

    child.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) {
        reject(new Error('CANCELLED'));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        const tail = stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
        if (tail.includes('Sign in to confirm') || tail.includes('bot')) {
          reject(new Error('O servidor de origem bloqueou o download automatizado (verificação anti-bot).'));
          return;
        }
        reject(new Error(`Falha no download yt-dlp (código ${code}): ${tail || 'erro desconhecido'}`));
      }
    });
  });

  if (!finalFilePath || !fs.existsSync(finalFilePath)) {
    // Fallback check in targetDir for newest matching file
    const candidates = fs
      .readdirSync(targetDir)
      .map((name) => ({ name, full: path.join(targetDir, name), mtime: fs.statSync(path.join(targetDir, name)).mtimeMs }))
      .filter((item) => item.name.toLowerCase().endsWith(`.${options.outputFormat}`))
      .sort((a, b) => b.mtime - a.mtime);
    if (candidates.length > 0) {
      finalFilePath = candidates[0].full;
    }
  }

  if (!finalFilePath || !fs.existsSync(finalFilePath)) {
    throw new Error('Download concluído, mas o arquivo final não foi localizado no diretório de destino.');
  }

  const stat = fs.statSync(finalFilePath);
  onProgress({
    percent: 100,
    speed: '—',
    downloaded: `${(stat.size / (1024 * 1024)).toFixed(2)} MB`,
    eta: '00:00',
    statusText: 'Download concluído.',
  });
  logEvent('INFO', 'youtube_engine', `Download concluído: ${path.basename(finalFilePath)}`);

  return {
    outputPath: finalFilePath,
    fileName: path.basename(finalFilePath),
    fileSize: stat.size,
    outputFormat: options.outputFormat,
  };
}
