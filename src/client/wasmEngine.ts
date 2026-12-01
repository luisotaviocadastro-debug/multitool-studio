import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import type { MediaProbeInfo, TaskItem } from '../types';
import {
  addBrowserHistoryRecord,
  addBrowserLog,
  loadBrowserConfig,
  listBrowserHistoryRecords,
  saveLocalOutputBlob,
} from './localDb';
import { syncMetadataToLinkedFolder, writeBlobToLinkedFolder } from './localFolder';

let ffmpegSingleton: FFmpeg | null = null;
let loadingPromise: Promise<FFmpeg> | null = null;

export async function getWasmFFmpeg(): Promise<FFmpeg> {
  if (ffmpegSingleton && ffmpegSingleton.loaded) {
    return ffmpegSingleton;
  }
  if (loadingPromise) {
    return loadingPromise;
  }

  loadingPromise = (async () => {
    const ffmpeg = new FFmpeg();
    const coreURL = await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript');
    const wasmURL = await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm');
    await ffmpeg.load({ coreURL, wasmURL });
    ffmpegSingleton = ffmpeg;
    loadingPromise = null;
    await addBrowserLog('INFO', 'ffmpeg_wasm', 'Motor FFmpeg WebAssembly carregado localmente.');
    return ffmpeg;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

function resetWasmFFmpeg(): void {
  try {
    ffmpegSingleton?.terminate();
  } catch {
    // Ignore
  }
  ffmpegSingleton = null;
  loadingPromise = null;
}

function sanitizeFileBase(name: string, fallback = 'arquivo'): string {
  const clean = (name || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return clean.slice(0, 120) || fallback;
}

function formatSecDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export async function probeMediaWasm(file: File): Promise<MediaProbeInfo> {
  const ffmpeg = await getWasmFFmpeg();
  const safeName = `probe_${Date.now()}_${sanitizeFileBase(file.name, 'media')}`;
  const outJson = `${safeName}.json`;

  try {
    await ffmpeg.writeFile(safeName, await fetchFile(file));
    const code = await ffmpeg.ffprobe([
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      safeName,
      '-o',
      outJson,
    ]);

    if (code !== 0) {
      throw new Error('FFprobe WebAssembly não conseguiu ler o arquivo.');
    }

    const rawBytes = await ffmpeg.readFile(outJson);
    const jsonText = new TextDecoder().decode(rawBytes as Uint8Array);
    const parsed = JSON.parse(jsonText) as {
      format?: Record<string, string>;
      streams?: Array<Record<string, unknown>>;
    };

    const streams = parsed.streams || [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const aStream = streams.find((s) => s.codec_type === 'audio');
    const dur = Number(parsed.format?.duration || 0);
    const br = Number(parsed.format?.bit_rate || 0);

    let fps = 0;
    const rawFps = String(vStream?.avg_frame_rate || vStream?.r_frame_rate || '0');
    const parts = rawFps.split('/');
    if (parts.length === 2 && Number(parts[1]) > 0) {
      fps = Math.round((Number(parts[0]) / Number(parts[1])) * 100) / 100;
    }

    return {
      fileName: file.name,
      formatName: String(parsed.format?.format_name || file.name.split('.').pop() || 'desconhecido'),
      formatLongName: String(parsed.format?.format_long_name || 'Arquivo local'),
      durationSec: Number.isFinite(dur) ? dur : 0,
      durationFormatted: formatSecDuration(dur),
      sizeBytes: file.size,
      bitRate: Number.isFinite(br) ? br : 0,
      video: vStream
        ? {
            codec: String(vStream.codec_name || 'desconhecido'),
            width: Number(vStream.width || 0),
            height: Number(vStream.height || 0),
            fps,
            pixFmt: String(vStream.pix_fmt || 'desconhecido'),
          }
        : null,
      audio: aStream
        ? {
            codec: String(aStream.codec_name || 'desconhecido'),
            sampleRate: Number(aStream.sample_rate || 0),
            channels: Number(aStream.channels || 0),
            channelLayout: String(aStream.channel_layout || ''),
            bitRate: Number(aStream.bit_rate || 0),
          }
        : null,
    };
  } finally {
    try {
      await ffmpeg.deleteFile(safeName);
    } catch {
      // Ignore
    }
    try {
      await ffmpeg.deleteFile(outJson);
    } catch {
      // Ignore
    }
  }
}

async function renderImageToPngBytes(
  file: File,
  width: number,
  height: number,
  framingMode: 'fit' | 'fill' | 'stretch',
  resizeMethod: 'lanczos' | 'bicubic' | 'bilinear' | 'neighbor',
): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');

  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = resizeMethod !== 'neighbor';
  ctx.imageSmoothingQuality = resizeMethod === 'lanczos' || resizeMethod === 'bicubic' ? 'high' : 'medium';

  const iw = bitmap.width;
  const ih = bitmap.height;
  if (framingMode === 'stretch') {
    ctx.drawImage(bitmap, 0, 0, width, height);
  } else if (framingMode === 'fill') {
    const scale = Math.max(width / iw, height / ih);
    const sw = width / scale;
    const sh = height / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
  } else {
    const scale = Math.min(width / iw, height / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (width - dw) / 2;
    const dy = (height - dh) / 2;
    ctx.drawImage(bitmap, dx, dy, dw, dh);
  }
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao converter quadro PNG.'))), 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

type BrowserTaskListener = (tasks: TaskItem[]) => void;

class BrowserTaskRunner {
  private tasks = new Map<string, TaskItem>();
  private queue: Array<() => Promise<void>> = [];
  private running = false;
  private cancelledIds = new Set<string>();
  private activeTaskId: string | null = null;
  private listeners = new Set<BrowserTaskListener>();

  subscribe(fn: BrowserTaskListener): () => void {
    this.listeners.add(fn);
    fn(this.list());
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snapshot = this.list();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  list(): TaskItem[] {
    return Array.from(this.tasks.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  cancel(id: string): void {
    const t = this.tasks.get(id);
    if (!t) return;
    this.cancelledIds.add(id);
    if (t.status === 'Aguardando') {
      t.status = 'Cancelada';
      t.statusText = 'Cancelada na fila';
      t.finishedAt = new Date().toISOString();
      this.emit();
    } else if (this.activeTaskId === id) {
      resetWasmFFmpeg();
    }
  }

  remove(id: string): void {
    const t = this.tasks.get(id);
    if (!t || t.status === 'Aguardando' || t.status === 'Em processamento') return;
    this.tasks.delete(id);
    this.emit();
  }

  clearFinished(): void {
    for (const [id, t] of this.tasks.entries()) {
      if (t.status === 'Concluída' || t.status === 'Cancelada' || t.status === 'Erro') {
        this.tasks.delete(id);
      }
    }
    this.emit();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift();
        if (job) await job();
      }
    } finally {
      this.running = false;
    }
  }

  enqueueGif(params: {
    files: File[];
    durationsMs: number[];
    outputName: string;
    width: number;
    height: number;
    framingMode: 'fit' | 'fill' | 'stretch';
    resizeMethod: 'lanczos' | 'bicubic' | 'bilinear' | 'neighbor';
    speedMultiplier: number;
    loopCount: number;
    pauseBetweenMs: number;
    maxColors: number;
    dither: 'floyd_steinberg' | 'bayer' | 'none';
  }): TaskItem {
    const id = crypto.randomUUID();
    const safeBase = sanitizeFileBase(params.outputName, 'animacao_studio');
    const fileName = `${safeBase}.gif`;
    const item: TaskItem = {
      id,
      name: fileName,
      tool: 'gif',
      operationType: `GIF Animado (${params.files.length} quadros)`,
      sourceName: `${params.files.length} imagem(ns)`,
      destinationPath: '',
      outputFormat: 'gif',
      progress: 0,
      status: 'Aguardando',
      statusText: 'Na fila de processamento',
      startedAt: null,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: 0,
      fileSize: 0,
      errorMessage: null,
    };

    this.tasks.set(id, item);
    this.emit();

    this.queue.push(async () => {
      if (this.cancelledIds.has(id)) return;
      this.activeTaskId = id;
      const startMs = Date.now();
      item.status = 'Em processamento';
      item.startedAt = new Date(startMs).toISOString();
      item.statusText = 'Carregando motor FFmpeg offline...';
      this.emit();

      const tempNames: string[] = [];
      try {
        const ffmpeg = await getWasmFFmpeg();
        const total = params.files.length;
        const speed = Math.max(0.2, Math.min(5, params.speedMultiplier || 1));

        for (let i = 0; i < total; i += 1) {
          if (this.cancelledIds.has(id)) throw new Error('CANCELLED');
          const frameName = `gframe_${i}.png`;
          const pngBytes = await renderImageToPngBytes(
            params.files[i],
            params.width,
            params.height,
            params.framingMode,
            params.resizeMethod,
          );
          await ffmpeg.writeFile(frameName, pngBytes);
          tempNames.push(frameName);
          item.progress = 10 + Math.round(((i + 1) / total) * 40);
          item.statusText = `Preparando quadro ${i + 1} de ${total}...`;
          item.durationMs = Date.now() - startMs;
          this.emit();
        }

        let pauseFrameName: string | null = null;
        if (params.pauseBetweenMs > 0) {
          pauseFrameName = 'gpause.png';
          const c = document.createElement('canvas');
          c.width = params.width;
          c.height = params.height;
          const b = await new Promise<Blob>((res, rej) =>
            c.toBlob((bl) => (bl ? res(bl) : rej(new Error('Falha'))), 'image/png'),
          );
          await ffmpeg.writeFile(pauseFrameName, new Uint8Array(await b.arrayBuffer()));
          tempNames.push(pauseFrameName);
        }

        const lines: string[] = [];
        for (let i = 0; i < total; i += 1) {
          const ms = Math.max(40, Math.round((params.durationsMs[i] || 500) / speed));
          lines.push(`file '${tempNames[i]}'`);
          lines.push(`duration ${(ms / 1000).toFixed(4)}`);
          if (pauseFrameName && i < total - 1) {
            const pms = Math.max(40, Math.round(params.pauseBetweenMs / speed));
            lines.push(`file '${pauseFrameName}'`);
            lines.push(`duration ${(pms / 1000).toFixed(4)}`);
          }
        }
        lines.push(`file '${tempNames[total - 1]}'`);

        await ffmpeg.writeFile('slides.txt', new TextEncoder().encode(lines.join('\n')));
        tempNames.push('slides.txt', 'palette.png', 'out.gif');

        item.progress = 60;
        item.statusText = 'Gerando paleta de cores otimizada...';
        this.emit();

        const palCode = await ffmpeg.exec([
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'slides.txt',
          '-vf',
          `palettegen=max_colors=${params.maxColors}:stats_mode=diff:reserve_transparent=on`,
          'palette.png',
        ]);
        if (palCode !== 0) throw new Error('Falha ao gerar paleta de cores do GIF.');

        item.progress = 80;
        item.statusText = 'Codificando GIF animado...';
        this.emit();

        const ditherArg =
          params.dither === 'none'
            ? 'none'
            : params.dither === 'bayer'
              ? 'bayer:bayer_scale=3'
              : 'floyd_steinberg';
        const loopArg = params.loopCount === 0 ? '0' : String(Math.max(1, params.loopCount));

        const gifCode = await ffmpeg.exec([
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'slides.txt',
          '-i',
          'palette.png',
          '-lavfi',
          `[0:v][1:v]paletteuse=dither=${ditherArg}:diff_mode=rectangle`,
          '-loop',
          loopArg,
          'out.gif',
        ]);
        if (gifCode !== 0) throw new Error('Falha ao codificar arquivo GIF.');

        const outBytes = (await ffmpeg.readFile('out.gif')) as Uint8Array;
        const blob = new Blob([new Uint8Array(outBytes)], { type: 'image/gif' });
        const idbKey = `idb://${id}/${fileName}`;
        await saveLocalOutputBlob(idbKey, blob);
        const savedToDisk = await writeBlobToLinkedFolder('GIFs', fileName, blob);

        const endMs = Date.now();
        item.status = 'Concluída';
        item.progress = 100;
        item.destinationPath = idbKey;
        item.fileSize = blob.size;
        item.finishedAt = new Date(endMs).toISOString();
        item.durationMs = endMs - startMs;
        item.statusText = savedToDisk
          ? 'Salvo na pasta local do PC e no histórico'
          : 'GIF concluído (disponível para download)';

        await addBrowserHistoryRecord({
          id,
          created_at: item.finishedAt,
          tool: 'gif',
          source_name: item.sourceName,
          output_name: fileName,
          output_format: 'gif',
          output_path: idbKey,
          status: 'Concluída',
          duration_ms: item.durationMs,
          file_size: blob.size,
          error_message: null,
        });

        const [cfg, hist] = await Promise.all([loadBrowserConfig(), listBrowserHistoryRecords()]);
        await syncMetadataToLinkedFolder(cfg, hist);
        await addBrowserLog('INFO', 'gif_wasm', `GIF gerado: ${fileName} (${blob.size} bytes)`);
      } catch (err) {
        const isCancelled =
          this.cancelledIds.has(id) || (err instanceof Error && err.message === 'CANCELLED');
        const msg = err instanceof Error ? err.message : String(err);
        item.status = isCancelled ? 'Cancelada' : 'Erro';
        item.statusText = isCancelled ? 'Cancelada pelo usuário' : msg;
        item.errorMessage = isCancelled ? null : msg;
        item.finishedAt = new Date().toISOString();
        item.durationMs = Date.now() - startMs;

        if (!isCancelled) {
          await addBrowserLog('ERROR', 'gif_wasm', `${fileName}: ${msg}`);
        }
        await addBrowserHistoryRecord({
          id,
          created_at: item.finishedAt,
          tool: 'gif',
          source_name: item.sourceName,
          output_name: fileName,
          output_format: 'gif',
          output_path: '',
          status: isCancelled ? 'Cancelada' : 'Erro',
          duration_ms: item.durationMs,
          file_size: 0,
          error_message: isCancelled ? 'Cancelada pelo usuário' : msg,
        });
      } finally {
        this.activeTaskId = null;
        if (ffmpegSingleton?.loaded) {
          for (const f of tempNames) {
            try {
              await ffmpegSingleton.deleteFile(f);
            } catch {
              // Ignore
            }
          }
        }
        this.emit();
      }
    });

    void this.drain();
    return item;
  }

  enqueueConversion(params: {
    file: File;
    outputName: string;
    outputFormat: string;
    category: 'video' | 'audio';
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
  }): TaskItem {
    const id = crypto.randomUUID();
    const fmt = params.outputFormat.toLowerCase();
    const safeBase = sanitizeFileBase(params.outputName, 'convertido');
    const outFileName = `${safeBase}.${fmt}`;

    const item: TaskItem = {
      id,
      name: outFileName,
      tool: 'converter',
      operationType: `Conversão → ${fmt.toUpperCase()}`,
      sourceName: params.file.name,
      destinationPath: '',
      outputFormat: fmt,
      progress: 0,
      status: 'Aguardando',
      statusText: 'Na fila de processamento',
      startedAt: null,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: 0,
      fileSize: 0,
      errorMessage: null,
    };

    this.tasks.set(id, item);
    this.emit();

    this.queue.push(async () => {
      if (this.cancelledIds.has(id)) return;
      this.activeTaskId = id;
      const startMs = Date.now();
      item.status = 'Em processamento';
      item.startedAt = new Date(startMs).toISOString();
      item.statusText = 'Carregando FFmpeg WebAssembly...';
      this.emit();

      const inName = `in_${Date.now()}_${sanitizeFileBase(params.file.name, 'input')}`;
      const outName = `out_${Date.now()}.${fmt}`;
      let onProg: (({ progress }: { progress: number }) => void) | null = null;

      try {
        const ffmpeg = await getWasmFFmpeg();
        await ffmpeg.writeFile(inName, await fetchFile(params.file));

        onProg = ({ progress }) => {
          if (this.activeTaskId !== id) return;
          const pct = Math.min(99, Math.max(1, Math.round((progress || 0) * 100)));
          item.progress = pct;
          item.durationMs = Date.now() - startMs;
          item.statusText = `Processando (${pct}%)...`;
          this.emit();
        };
        ffmpeg.on('progress', onProg);

        const audioOnly =
          params.category === 'audio' ||
          ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma'].includes(fmt);

        const args: string[] = ['-i', inName];
        if (params.stripMetadata) args.push('-map_metadata', '-1');

        const resolveAudioCodec = () => {
          if (params.audioCodec && params.audioCodec !== 'auto') return params.audioCodec;
          if (fmt === 'mp3') return 'libmp3lame';
          if (fmt === 'wav') return 'pcm_s16le';
          if (fmt === 'flac') return 'flac';
          if (fmt === 'ogg') return 'libvorbis';
          if (fmt === 'opus' || fmt === 'webm') return 'libopus';
          return 'aac';
        };

        if (audioOnly) {
          args.push('-vn');
          const ac = resolveAudioCodec();
          args.push('-c:a', ac);
          const br =
            params.preset === 'mp3_320'
              ? '320k'
              : params.preset === 'mp3_192'
                ? '192k'
                : params.preset === 'mp3_128'
                  ? '128k'
                  : params.preset === 'aac_256'
                    ? '256k'
                    : params.audioBitrate;
          if (br && br !== 'auto' && ac !== 'pcm_s16le' && ac !== 'flac') {
            args.push('-b:a', br);
          }
          if (params.sampleRate !== 'original') args.push('-ar', params.sampleRate);
          if (params.audioChannels !== 'original') args.push('-ac', params.audioChannels);
          if (fmt === 'aac') args.push('-f', 'adts');
        } else {
          const vc =
            params.videoCodec && params.videoCodec !== 'auto'
              ? params.videoCodec
              : fmt === 'webm'
                ? 'libvpx'
                : fmt === 'avi'
                  ? 'mpeg4'
                  : 'libx264';
          args.push('-c:v', vc);
          if (vc !== 'copy') {
            const crf =
              params.preset === 'high_quality'
                ? '18'
                : params.preset === 'compact'
                  ? '28'
                  : '23';
            if (vc === 'libx264' || vc === 'libx265') {
              args.push('-crf', crf, '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
            }
            if (params.videoBitrate !== 'auto') {
              args.push('-b:v', params.videoBitrate);
            }
            const res =
              params.preset === '1080p'
                ? '1920x1080'
                : params.preset === '720p'
                  ? '1280x720'
                  : params.preset === '480p'
                    ? '854x480'
                    : params.resolution;
            if (res && res !== 'original') {
              const [w, h] = res.split('x');
              args.push('-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`);
            } else if (vc === 'libx264' || vc === 'libx265') {
              args.push('-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2');
            }
            if (params.fps !== 'original') args.push('-r', params.fps);
          }

          const ac = resolveAudioCodec();
          args.push('-c:a', ac);
          if (ac !== 'copy' && ac !== 'pcm_s16le' && ac !== 'flac') {
            args.push('-b:a', params.audioBitrate !== 'auto' ? params.audioBitrate : '192k');
          }
          if (fmt === 'mp4' || fmt === 'mov' || fmt === 'm4v') {
            args.push('-movflags', '+faststart');
          }
        }

        args.push(outName);
        const code = await ffmpeg.exec(args);
        if (this.cancelledIds.has(id)) throw new Error('CANCELLED');
        if (code !== 0) {
          throw new Error(`FFmpeg encerrou com erro (código ${code}). Verifique se o formato/codec é compatível.`);
        }

        const outBytes = (await ffmpeg.readFile(outName)) as Uint8Array;
        const mime = audioOnly ? `audio/${fmt}` : `video/${fmt}`;
        const blob = new Blob([new Uint8Array(outBytes)], { type: mime });
        const idbKey = `idb://${id}/${outFileName}`;
        await saveLocalOutputBlob(idbKey, blob);
        const savedToDisk = await writeBlobToLinkedFolder(
          audioOnly ? 'Audios' : 'Videos',
          outFileName,
          blob,
        );

        const endMs = Date.now();
        item.status = 'Concluída';
        item.progress = 100;
        item.destinationPath = idbKey;
        item.fileSize = blob.size;
        item.finishedAt = new Date(endMs).toISOString();
        item.durationMs = endMs - startMs;
        item.statusText = savedToDisk
          ? 'Salvo na pasta local do PC e no histórico'
          : 'Conversão concluída';

        await addBrowserHistoryRecord({
          id,
          created_at: item.finishedAt,
          tool: 'converter',
          source_name: params.file.name,
          output_name: outFileName,
          output_format: fmt,
          output_path: idbKey,
          status: 'Concluída',
          duration_ms: item.durationMs,
          file_size: blob.size,
          error_message: null,
        });

        const [cfg, hist] = await Promise.all([loadBrowserConfig(), listBrowserHistoryRecords()]);
        await syncMetadataToLinkedFolder(cfg, hist);
        await addBrowserLog('INFO', 'ffmpeg_wasm', `Conversão concluída: ${outFileName} (${blob.size} bytes)`);
      } catch (err) {
        const isCancelled =
          this.cancelledIds.has(id) || (err instanceof Error && err.message === 'CANCELLED');
        const msg = err instanceof Error ? err.message : String(err);
        item.status = isCancelled ? 'Cancelada' : 'Erro';
        item.statusText = isCancelled ? 'Cancelada pelo usuário' : msg;
        item.errorMessage = isCancelled ? null : msg;
        item.finishedAt = new Date().toISOString();
        item.durationMs = Date.now() - startMs;

        if (!isCancelled) {
          await addBrowserLog('ERROR', 'ffmpeg_wasm', `${outFileName}: ${msg}`);
        }
        await addBrowserHistoryRecord({
          id,
          created_at: item.finishedAt,
          tool: 'converter',
          source_name: params.file.name,
          output_name: outFileName,
          output_format: fmt,
          output_path: '',
          status: isCancelled ? 'Cancelada' : 'Erro',
          duration_ms: item.durationMs,
          file_size: 0,
          error_message: isCancelled ? 'Cancelada pelo usuário' : msg,
        });
      } finally {
        this.activeTaskId = null;
        if (onProg && ffmpegSingleton) {
          ffmpegSingleton.off('progress', onProg);
        }
        if (ffmpegSingleton?.loaded) {
          try {
            await ffmpegSingleton.deleteFile(inName);
          } catch {
            // Ignore
          }
          try {
            await ffmpegSingleton.deleteFile(outName);
          } catch {
            // Ignore
          }
        }
        this.emit();
      }
    });

    void this.drain();
    return item;
  }
}

export const browserTaskRunner = new BrowserTaskRunner();
