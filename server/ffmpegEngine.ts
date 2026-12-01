import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detectExternalTools, loadConfig } from './configService.ts';
import { probeMediaFile } from './ffprobeEngine.ts';
import { logEvent } from './loggingService.ts';
import { getAppPaths, getFreeDiskSpaceBytes, resolveOutputFilePath, resolveSafeOutputDir } from './paths.ts';

export const VIDEO_FORMATS = ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'mpeg', 'm4v'] as const;
export const AUDIO_FORMATS = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma'] as const;

export type VideoFormat = (typeof VIDEO_FORMATS)[number];
export type AudioFormat = (typeof AUDIO_FORMATS)[number];
export type OutputFormat = VideoFormat | AudioFormat;

export interface ConversionOptions {
  inputPath: string;
  originalName: string;
  outputName: string;
  outputFormat: OutputFormat;
  outputDir?: string;
  preset?: string;
  videoCodec?: string;
  audioCodec?: string;
  videoBitrate?: string;
  audioBitrate?: string;
  resolution?: string; // 'original' | '1920x1080' | '1280x720' | '854x480' | custom WxH
  fps?: string;
  sampleRate?: string;
  audioChannels?: string;
  qualityCrf?: number;
  stripMetadata?: boolean;
}

export interface ConversionProgressInfo {
  percent: number;
  elapsedSec: number;
  etaSec: number | null;
  statusText: string;
}

export interface ConversionResult {
  outputPath: string;
  fileName: string;
  fileSize: number;
  outputFormat: OutputFormat;
}

function isAudioOnlyFormat(fmt: string): boolean {
  return (AUDIO_FORMATS as readonly string[]).includes(fmt.toLowerCase());
}

function getDefaultAudioCodec(fmt: OutputFormat): string {
  switch (fmt) {
    case 'mp3':
      return 'libmp3lame';
    case 'wav':
      return 'pcm_s16le';
    case 'flac':
      return 'flac';
    case 'aac':
    case 'm4a':
    case 'mp4':
    case 'mov':
    case 'm4v':
      return 'aac';
    case 'ogg':
      return 'libvorbis';
    case 'opus':
    case 'webm':
      return 'libopus';
    case 'wma':
    case 'wmv':
      return 'wmav2';
    default:
      return 'aac';
  }
}

function getDefaultVideoCodec(fmt: OutputFormat): string {
  switch (fmt) {
    case 'webm':
      return 'libvpx-vp9';
    case 'wmv':
      return 'wmv2';
    case 'mpeg':
      return 'mpeg2video';
    case 'avi':
      return 'mpeg4';
    default:
      return 'libx264';
  }
}

function applyPresetDefaults(options: ConversionOptions): ConversionOptions {
  const next = { ...options };
  switch (options.preset) {
    case 'high_quality':
      next.qualityCrf = next.qualityCrf ?? 18;
      next.audioBitrate = next.audioBitrate || '256k';
      break;
    case 'balanced':
      next.qualityCrf = next.qualityCrf ?? 23;
      next.audioBitrate = next.audioBitrate || '192k';
      break;
    case 'compact':
      next.qualityCrf = next.qualityCrf ?? 28;
      next.audioBitrate = next.audioBitrate || '128k';
      break;
    case 'compatible':
      next.videoCodec = next.videoCodec || 'libx264';
      next.audioCodec = next.audioCodec || 'aac';
      next.qualityCrf = next.qualityCrf ?? 22;
      next.audioBitrate = next.audioBitrate || '192k';
      break;
    case '1080p':
      next.resolution = '1920x1080';
      next.qualityCrf = next.qualityCrf ?? 21;
      break;
    case '720p':
      next.resolution = '1280x720';
      next.qualityCrf = next.qualityCrf ?? 22;
      break;
    case '480p':
      next.resolution = '854x480';
      next.qualityCrf = next.qualityCrf ?? 24;
      break;
    case 'mp3_320':
      next.outputFormat = 'mp3';
      next.audioCodec = 'libmp3lame';
      next.audioBitrate = '320k';
      break;
    case 'mp3_192':
      next.outputFormat = 'mp3';
      next.audioCodec = 'libmp3lame';
      next.audioBitrate = '192k';
      break;
    case 'mp3_128':
      next.outputFormat = 'mp3';
      next.audioCodec = 'libmp3lame';
      next.audioBitrate = '128k';
      break;
    case 'wav_pcm':
      next.outputFormat = 'wav';
      next.audioCodec = 'pcm_s16le';
      break;
    case 'aac_256':
      next.outputFormat = 'aac';
      next.audioCodec = 'aac';
      next.audioBitrate = '256k';
      break;
    case 'flac_lossless':
      next.outputFormat = 'flac';
      next.audioCodec = 'flac';
      break;
    default:
      break;
  }
  return next;
}

export async function convertMediaWithFfmpeg(
  rawOptions: ConversionOptions,
  signal: AbortSignal,
  onProgress: (info: ConversionProgressInfo) => void,
): Promise<ConversionResult> {
  if (!fs.existsSync(rawOptions.inputPath)) {
    throw new Error(`Arquivo de origem não encontrado: ${rawOptions.originalName}`);
  }

  const tools = await detectExternalTools();
  if (!tools.ffmpeg.available || !tools.ffmpeg.path) {
    throw new Error('FFmpeg não está disponível no ambiente. Verifique as configurações.');
  }

  const options = applyPresetDefaults(rawOptions);
  const paths = getAppPaths();
  const config = loadConfig();
  const audioOnly = isAudioOnlyFormat(options.outputFormat);
  const defaultDir = audioOnly ? paths.audiosDir : paths.videosDir;
  const configuredDir = audioOnly ? config.directories.audios : config.directories.videos;
  const targetDir = resolveSafeOutputDir(options.outputDir || configuredDir, defaultDir);

  const freeBytes = getFreeDiskSpaceBytes(targetDir);
  if (freeBytes !== null && freeBytes < 30 * 1024 * 1024) {
    throw new Error('Espaço em disco insuficiente para concluir a conversão.');
  }

  // Probe input duration for real percentage calculation
  const probe = await probeMediaFile(options.inputPath, options.originalName);
  const totalDurationSec = probe.durationSec > 0 ? probe.durationSec : 0;

  if (audioOnly && !probe.audio) {
    throw new Error('O arquivo de origem não possui faixa de áudio para extração.');
  }

  const baseName = options.outputName?.trim() || path.parse(options.originalName).name;
  const outputPath = resolveOutputFilePath(
    targetDir,
    baseName,
    options.outputFormat,
    config.processing.overwritePolicy,
  );

  const args: string[] = ['-y', '-i', options.inputPath, '-progress', 'pipe:1', '-nostats'];

  if (options.stripMetadata) {
    args.push('-map_metadata', '-1');
  }

  if (audioOnly) {
    args.push('-vn');
    const aCodec = options.audioCodec && options.audioCodec !== 'auto'
      ? options.audioCodec
      : getDefaultAudioCodec(options.outputFormat);
    args.push('-c:a', aCodec);

    if (options.audioBitrate && options.audioBitrate !== 'auto' && aCodec !== 'pcm_s16le' && aCodec !== 'flac') {
      args.push('-b:a', options.audioBitrate);
    }
    if (options.sampleRate && options.sampleRate !== 'original') {
      args.push('-ar', String(options.sampleRate));
    }
    if (options.audioChannels && options.audioChannels !== 'original') {
      args.push('-ac', String(options.audioChannels));
    }
    if (options.outputFormat === 'aac') {
      args.push('-f', 'adts');
    }
  } else {
    const vCodec = options.videoCodec && options.videoCodec !== 'auto'
      ? options.videoCodec
      : getDefaultVideoCodec(options.outputFormat);

    if (vCodec === 'none') {
      args.push('-vn');
    } else {
      args.push('-c:v', vCodec);

      if (vCodec !== 'copy') {
        if (options.videoBitrate && options.videoBitrate !== 'auto') {
          args.push('-b:v', options.videoBitrate);
        } else if ((vCodec === 'libx264' || vCodec === 'libx265' || vCodec === 'libvpx-vp9') && options.qualityCrf !== undefined) {
          args.push('-crf', String(options.qualityCrf));
        }

        if (vCodec === 'libx264') {
          args.push('-pix_fmt', 'yuv420p', '-preset', 'medium');
        } else if (vCodec === 'libx265') {
          args.push('-pix_fmt', 'yuv420p', '-preset', 'medium');
        } else if (vCodec === 'libvpx-vp9') {
          args.push('-b:v', options.videoBitrate && options.videoBitrate !== 'auto' ? options.videoBitrate : '0', '-deadline', 'good');
        }

        if (options.resolution && options.resolution !== 'original') {
          const match = options.resolution.match(/^(\d{2,4})x(\d{2,4})$/);
          if (match) {
            const w = Number(match[1]);
            const h = Number(match[2]);
            args.push('-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`);
          }
        } else if (vCodec === 'libx264' || vCodec === 'libx265') {
          args.push('-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2');
        }

        if (options.fps && options.fps !== 'original') {
          args.push('-r', String(options.fps));
        }
      }
    }

    if (probe.audio) {
      const aCodec = options.audioCodec && options.audioCodec !== 'auto'
        ? options.audioCodec
        : getDefaultAudioCodec(options.outputFormat);
      args.push('-c:a', aCodec);

      if (aCodec !== 'copy' && aCodec !== 'pcm_s16le' && aCodec !== 'flac') {
        if (options.audioBitrate && options.audioBitrate !== 'auto') {
          args.push('-b:a', options.audioBitrate);
        } else {
          args.push('-b:a', '192k');
        }
      }
      if (aCodec !== 'copy') {
        if (options.sampleRate && options.sampleRate !== 'original') {
          args.push('-ar', String(options.sampleRate));
        }
        if (options.audioChannels && options.audioChannels !== 'original') {
          args.push('-ac', String(options.audioChannels));
        }
      }
    }

    if (options.outputFormat === 'mp4' || options.outputFormat === 'm4v' || options.outputFormat === 'mov') {
      args.push('-movflags', '+faststart');
    }
  }

  args.push(outputPath);

  const startedAt = Date.now();
  onProgress({ percent: 0, elapsedSec: 0, etaSec: null, statusText: 'Iniciando conversão com FFmpeg...' });

  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }

    const child: ChildProcess = spawn(tools.ffmpeg.path, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdoutBuffer = '';

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) child.kill('SIGKILL');
        }, 1200);
      } catch {
        // Ignore
      }
      if (fs.existsSync(outputPath)) {
        try {
          fs.unlinkSync(outputPath);
        } catch {
          // Ignore
        }
      }
      reject(new Error('CANCELLED'));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const outUs = Number(line.slice('out_time_us='.length));
          if (Number.isFinite(outUs) && outUs >= 0) {
            const processedSec = outUs / 1_000_000;
            const elapsedSec = (Date.now() - startedAt) / 1000;
            let percent = 0;
            let etaSec: number | null = null;
            if (totalDurationSec > 0) {
              percent = Math.min(99, Math.max(1, Math.round((processedSec / totalDurationSec) * 100)));
              if (percent > 2 && processedSec > 0.2) {
                const speedRatio = processedSec / Math.max(0.1, elapsedSec);
                const remainingMedia = Math.max(0, totalDurationSec - processedSec);
                etaSec = Math.round(remainingMedia / Math.max(0.05, speedRatio));
              }
            }
            onProgress({
              percent,
              elapsedSec: Math.round(elapsedSec),
              etaSec,
              statusText: `Processando ${Math.round(processedSec)}s${totalDurationSec > 0 ? ` de ${Math.round(totalDurationSec)}s` : ''}...`,
            });
          }
        } else if (line === 'progress=end') {
          onProgress({
            percent: 100,
            elapsedSec: Math.round((Date.now() - startedAt) / 1000),
            etaSec: 0,
            statusText: 'Conversão finalizada.',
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
        if (fs.existsSync(outputPath)) {
          try {
            fs.unlinkSync(outputPath);
          } catch {
            // Ignore
          }
        }
        const tail = stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
        reject(new Error(`Falha na conversão FFmpeg (código ${code}): ${tail || 'formato ou codec incompatível'}`));
      }
    });
  });

  if (!fs.existsSync(outputPath)) {
    throw new Error('O arquivo convertido não foi gravado no destino.');
  }

  const stat = fs.statSync(outputPath);
  logEvent('INFO', 'ffmpeg_engine', `Conversão concluída: ${path.basename(outputPath)} (${stat.size} bytes)`);

  return {
    outputPath,
    fileName: path.basename(outputPath),
    fileSize: stat.size,
    outputFormat: options.outputFormat,
  };
}
