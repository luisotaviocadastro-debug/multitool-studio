export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[idx]}`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatToolLabel(tool: 'gif' | 'converter' | 'downloader'): string {
  switch (tool) {
    case 'gif':
      return 'GIF Maker';
    case 'converter':
      return 'Conversor';
    case 'downloader':
      return 'Downloader';
  }
}

export function estimateGifSizeBytes(
  frameCount: number,
  width: number,
  height: number,
  maxColors: number,
): number {
  if (frameCount <= 0) return 0;
  const pixelsPerFrame = width * height;
  const colorFactor = Math.max(0.35, Math.min(1, maxColors / 256));
  // Realistic LZW compression heuristic (~0.18–0.32 bytes/pixel depending on palette)
  return Math.round(frameCount * pixelsPerFrame * 0.24 * colorFactor + 2048);
}
