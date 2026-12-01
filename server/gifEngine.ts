import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detectExternalTools, loadConfig } from './configService.ts';
import { logEvent } from './loggingService.ts';
import { getAppPaths, getFreeDiskSpaceBytes, resolveOutputFilePath, resolveSafeOutputDir } from './paths.ts';

export interface GifSlideInput {
  filePath: string;
  originalName: string;
  durationMs: number;
}

export type GifFramingMode = 'fit' | 'fill' | 'stretch';
export type GifResizeMethod = 'lanczos' | 'bicubic' | 'bilinear' | 'neighbor';

export interface GifBuildOptions {
  slides: GifSlideInput[];
  outputName: string;
  outputDir?: string;
  width: number;
  height: number;
  framingMode: GifFramingMode;
  resizeMethod: GifResizeMethod;
  speedMultiplier: number;
  loopCount: number; // 0 = infinite
  pauseBetweenMs?: number;
  maxColors: number; // 32..256
  dither: 'floyd_steinberg' | 'bayer' | 'none';
}

export interface GifProgressCallback {
  (progressPct: number, statusText: string): void;
}

export interface GifBuildResult {
  outputPath: string;
  fileName: string;
  fileSize: number;
  durationMs: number;
  outputFormat: 'gif';
}

function runFfmpegStep(
  ffmpegPath: string,
  args: string[],
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }

    const child: ChildProcess = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';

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
        const lastLine = stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
        reject(new Error(`FFmpeg retornou código ${code}: ${lastLine || 'erro desconhecido'}`));
      }
    });
  });
}

function buildScaleFilter(width: number, height: number, framing: GifFramingMode, method: GifResizeMethod): string {
  const swsFlags = method === 'neighbor' ? 'neighbor' : method;
  if (framing === 'stretch') {
    return `scale=${width}:${height}:flags=${swsFlags},setsar=1,format=rgba`;
  }
  if (framing === 'fill') {
    return `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=${swsFlags},crop=${width}:${height},setsar=1,format=rgba`;
  }
  // fit (pad with dark transparent/black margin)
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=${swsFlags},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black@0,setsar=1,format=rgba`;
}

export async function buildGifWithFfmpeg(
  options: GifBuildOptions,
  signal: AbortSignal,
  onProgress: GifProgressCallback,
): Promise<GifBuildResult> {
  if (!options.slides || options.slides.length === 0) {
    throw new Error('Nenhuma imagem fornecida para criação do GIF.');
  }

  const tools = await detectExternalTools();
  if (!tools.ffmpeg.available || !tools.ffmpeg.path) {
    throw new Error('FFmpeg não encontrado para processar o GIF.');
  }

  const paths = getAppPaths();
  const config = loadConfig();
  const targetDir = resolveSafeOutputDir(options.outputDir || config.directories.gifs, paths.gifsDir);

  const freeBytes = getFreeDiskSpaceBytes(targetDir);
  if (freeBytes !== null && freeBytes < 20 * 1024 * 1024) {
    throw new Error('Espaço em disco insuficiente para exportar o GIF.');
  }

  const outputPath = resolveOutputFilePath(
    targetDir,
    options.outputName || 'animacao',
    'gif',
    config.processing.overwritePolicy,
  );

  const width = Math.max(32, Math.min(2160, Math.round(options.width || 640)));
  const height = Math.max(32, Math.min(2160, Math.round(options.height || 480)));
  const speed = Math.max(0.2, Math.min(5, Number(options.speedMultiplier) || 1));
  const maxColors = Math.max(16, Math.min(256, Math.round(options.maxColors || 256)));
  const pauseBetweenMs = Math.max(0, Math.min(5000, Number(options.pauseBetweenMs) || 0));

  const jobTempDir = path.join(paths.tempDir, `gif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(jobTempDir, { recursive: true });

  const normalizedFrames: string[] = [];
  const scaleFilter = buildScaleFilter(width, height, options.framingMode, options.resizeMethod);

  try {
    onProgress(5, 'Normalizando quadros de imagem...');
    const totalSlides = options.slides.length;

    for (let i = 0; i < totalSlides; i += 1) {
      if (signal.aborted) throw new Error('CANCELLED');
      const slide = options.slides[i];
      if (!fs.existsSync(slide.filePath)) {
        throw new Error(`Imagem não encontrada: ${slide.originalName}`);
      }

      const frameOut = path.join(jobTempDir, `frame_${String(i).padStart(4, '0')}.png`);
      await runFfmpegStep(
        tools.ffmpeg.path,
        ['-y', '-i', slide.filePath, '-vf', scaleFilter, '-frames:v', '1', frameOut],
        signal,
      );
      normalizedFrames.push(frameOut);

      const pct = 5 + Math.round(((i + 1) / totalSlides) * 45);
      onProgress(pct, `Normalizando imagem ${i + 1} de ${totalSlides}...`);
    }

    let pauseFramePath: string | null = null;
    if (pauseBetweenMs > 0) {
      pauseFramePath = path.join(jobTempDir, 'pause_frame.png');
      await runFfmpegStep(
        tools.ffmpeg.path,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `color=c=black:s=${width}x${height}:d=0.1`,
          '-frames:v',
          '1',
          pauseFramePath,
        ],
        signal,
      );
    }

    onProgress(55, 'Montando linha do tempo da animação...');
    const concatPath = path.join(jobTempDir, 'slides.txt');
    const lines: string[] = [];
    let totalDurationMs = 0;

    for (let i = 0; i < totalSlides; i += 1) {
      const effectiveMs = Math.max(30, Math.round(options.slides[i].durationMs / speed));
      totalDurationMs += effectiveMs;
      const durSec = (effectiveMs / 1000).toFixed(4);
      const escaped = normalizedFrames[i].replace(/\\/g, '/').replace(/'/g, "'\\''");
      lines.push(`file '${escaped}'`);
      lines.push(`duration ${durSec}`);

      if (pauseFramePath && pauseBetweenMs > 0 && i < totalSlides - 1) {
        const pauseEffectiveMs = Math.max(30, Math.round(pauseBetweenMs / speed));
        totalDurationMs += pauseEffectiveMs;
        const pauseSec = (pauseEffectiveMs / 1000).toFixed(4);
        const pauseEscaped = pauseFramePath.replace(/\\/g, '/').replace(/'/g, "'\\''");
        lines.push(`file '${pauseEscaped}'`);
        lines.push(`duration ${pauseSec}`);
      }
    }

    // FFmpeg concat demuxer requires repeating the last frame without duration
    const lastEscaped = normalizedFrames[normalizedFrames.length - 1].replace(/\\/g, '/').replace(/'/g, "'\\''");
    lines.push(`file '${lastEscaped}'`);
    fs.writeFileSync(concatPath, lines.join('\n'), 'utf8');

    const palettePath = path.join(jobTempDir, 'palette.png');
    onProgress(70, 'Gerando paleta de cores otimizada...');

    await runFfmpegStep(
      tools.ffmpeg.path,
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatPath,
        '-vf',
        `palettegen=max_colors=${maxColors}:stats_mode=diff:reserve_transparent=on`,
        palettePath,
      ],
      signal,
    );

    onProgress(85, 'Codificando GIF animado...');
    const loopValue = options.loopCount === 0 ? '0' : String(Math.max(1, options.loopCount));
    const ditherMode = options.dither === 'none' ? 'none' : options.dither === 'bayer' ? 'bayer:bayer_scale=3' : 'floyd_steinberg';

    await runFfmpegStep(
      tools.ffmpeg.path,
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatPath,
        '-i',
        palettePath,
        '-lavfi',
        `[0:v][1:v]paletteuse=dither=${ditherMode}:diff_mode=rectangle`,
        '-loop',
        loopValue,
        outputPath,
      ],
      signal,
    );

    if (!fs.existsSync(outputPath)) {
      throw new Error('Falha ao gravar o arquivo GIF final.');
    }

    const stat = fs.statSync(outputPath);
    onProgress(100, 'GIF exportado com sucesso.');
    logEvent('INFO', 'gif_engine', `GIF gerado: ${path.basename(outputPath)} (${stat.size} bytes)`);

    return {
      outputPath,
      fileName: path.basename(outputPath),
      fileSize: stat.size,
      durationMs: totalDurationMs,
      outputFormat: 'gif',
    };
  } finally {
    if (config.processing.cleanTempAfterJob) {
      fs.rmSync(jobTempDir, { recursive: true, force: true });
    }
  }
}
