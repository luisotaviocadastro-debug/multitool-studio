import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { detectExternalTools } from './configService.ts';

const execFileAsync = promisify(execFile);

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

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parseFrameRate(raw: string | undefined): number {
  if (!raw || raw === '0/0') return 0;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const direct = Number(raw);
  return Number.isFinite(direct) ? Math.round(direct * 100) / 100 : 0;
}

export async function probeMediaFile(filePath: string, originalName?: string): Promise<MediaProbeInfo> {
  if (!fs.existsSync(filePath)) {
    throw new Error('Arquivo de entrada não encontrado para inspeção.');
  }

  const tools = await detectExternalTools();
  if (!tools.ffprobe.available || !tools.ffprobe.path) {
    throw new Error('FFprobe não está disponível no sistema. Verifique as configurações.');
  }

  let stdout: string;
  try {
    const res = await execFileAsync(
      tools.ffprobe.path,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { timeout: 15000, maxBuffer: 5 * 1024 * 1024 },
    );
    stdout = res.stdout;
  } catch (err) {
    throw new Error(`Não foi possível analisar o arquivo com FFprobe: ${err instanceof Error ? err.message : String(err)}`);
  }

  let data: {
    format?: Record<string, string>;
    streams?: Array<Record<string, unknown>>;
  };
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new Error('Resposta inválida do FFprobe ao analisar o arquivo.');
  }

  if (!data.format && (!data.streams || data.streams.length === 0)) {
    throw new Error('Arquivo corrompido ou formato não reconhecido pelo FFprobe.');
  }

  const streams = data.streams || [];
  const videoStream = streams.find((s) => s.codec_type === 'video' && s.codec_name !== 'mjpeg' && s.codec_name !== 'png') ||
    streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const stat = fs.statSync(filePath);
  const durationSec = Number(data.format?.duration || 0);
  const bitRate = Number(data.format?.bit_rate || 0);

  return {
    fileName: originalName || path.basename(filePath),
    formatName: String(data.format?.format_name || 'desconhecido'),
    formatLongName: String(data.format?.format_long_name || data.format?.format_name || 'Desconhecido'),
    durationSec: Number.isFinite(durationSec) ? durationSec : 0,
    durationFormatted: formatDuration(durationSec),
    sizeBytes: Number(data.format?.size || stat.size),
    bitRate: Number.isFinite(bitRate) ? bitRate : 0,
    video: videoStream
      ? {
          codec: String(videoStream.codec_name || 'desconhecido'),
          width: Number(videoStream.width || 0),
          height: Number(videoStream.height || 0),
          fps: parseFrameRate(String(videoStream.avg_frame_rate || videoStream.r_frame_rate || '0')),
          pixFmt: String(videoStream.pix_fmt || 'desconhecido'),
        }
      : null,
    audio: audioStream
      ? {
          codec: String(audioStream.codec_name || 'desconhecido'),
          sampleRate: Number(audioStream.sample_rate || 0),
          channels: Number(audioStream.channels || 0),
          channelLayout: String(audioStream.channel_layout || ''),
          bitRate: Number(audioStream.bit_rate || 0),
        }
      : null,
  };
}
