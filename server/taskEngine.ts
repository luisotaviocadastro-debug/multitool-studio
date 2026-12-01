import type { Response } from 'express';
import { loadConfig } from './configService.ts';
import { addHistoryRecord, type HistoryTool } from './historyService.ts';
import { logEvent } from './loggingService.ts';
import { toRelativePortablePath } from './paths.ts';

export type TaskStatus = 'Aguardando' | 'Em processamento' | 'Concluída' | 'Cancelada' | 'Erro';

export interface TaskItem {
  id: string;
  name: string;
  tool: HistoryTool;
  operationType: string;
  sourceName: string;
  destinationPath: string;
  outputFormat: string;
  progress: number;
  status: TaskStatus;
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

export interface TaskJobPayload {
  id: string;
  name: string;
  tool: HistoryTool;
  operationType: string;
  sourceName: string;
  outputFormat: string;
  runner: (
    signal: AbortSignal,
    update: (patch: Partial<Pick<TaskItem, 'progress' | 'statusText' | 'speed' | 'etaSec'>>) => void,
  ) => Promise<{
    outputPath: string;
    fileName: string;
    fileSize: number;
    outputFormat: string;
  }>;
  cleanup?: () => void;
}

const tasks = new Map<string, TaskItem>();
const pendingQueue: TaskJobPayload[] = [];
const activeControllers = new Map<string, AbortController>();
const sseClients = new Set<Response>();

function serializeTasks(): TaskItem[] {
  return Array.from(tasks.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function broadcastTasks(): void {
  const payload = `data: ${JSON.stringify(serializeTasks())}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

export function subscribeTaskStream(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  sseClients.add(res);
  res.write(`data: ${JSON.stringify(serializeTasks())}\n\n`);

  res.on('close', () => {
    sseClients.delete(res);
  });
}

function processNextInQueue(): void {
  const config = loadConfig();
  const maxConcurrent = Math.max(1, Math.min(4, config.processing.maxConcurrentTasks || 2));

  while (activeControllers.size < maxConcurrent && pendingQueue.length > 0) {
    const job = pendingQueue.shift();
    if (!job) break;
    const item = tasks.get(job.id);
    if (!item || item.status === 'Cancelada') {
      job.cleanup?.();
      continue;
    }
    void runTask(job);
  }
}

async function runTask(job: TaskJobPayload): Promise<void> {
  const item = tasks.get(job.id);
  if (!item) return;

  const controller = new AbortController();
  activeControllers.set(job.id, controller);

  const startMs = Date.now();
  item.status = 'Em processamento';
  item.startedAt = new Date(startMs).toISOString();
  item.statusText = 'Preparando execução...';
  broadcastTasks();

  try {
    const result = await job.runner(controller.signal, (patch) => {
      const current = tasks.get(job.id);
      if (!current || current.status !== 'Em processamento') return;
      Object.assign(current, patch);
      current.durationMs = Date.now() - startMs;
      broadcastTasks();
    });

    const endMs = Date.now();
    item.status = 'Concluída';
    item.progress = 100;
    item.statusText = 'Concluída com sucesso';
    item.destinationPath = toRelativePortablePath(result.outputPath);
    item.outputFormat = result.outputFormat;
    item.fileSize = result.fileSize;
    item.finishedAt = new Date(endMs).toISOString();
    item.durationMs = endMs - startMs;
    item.etaSec = 0;

    addHistoryRecord({
      id: item.id,
      created_at: item.finishedAt,
      tool: item.tool,
      source_name: item.sourceName,
      output_name: result.fileName,
      output_format: result.outputFormat,
      output_path: item.destinationPath,
      status: 'Concluída',
      duration_ms: item.durationMs,
      file_size: result.fileSize,
      error_message: null,
    });
  } catch (err) {
    const endMs = Date.now();
    const message = err instanceof Error ? err.message : String(err);
    const isCancelled = message === 'CANCELLED' || controller.signal.aborted;

    item.status = isCancelled ? 'Cancelada' : 'Erro';
    item.statusText = isCancelled ? 'Cancelada pelo usuário' : message;
    item.errorMessage = isCancelled ? null : message;
    item.finishedAt = new Date(endMs).toISOString();
    item.durationMs = endMs - startMs;

    if (!isCancelled) {
      logEvent('ERROR', `task:${job.tool}`, `${item.name} falhou: ${message}`);
    }

    addHistoryRecord({
      id: item.id,
      created_at: item.finishedAt,
      tool: item.tool,
      source_name: item.sourceName,
      output_name: item.name,
      output_format: item.outputFormat,
      output_path: '',
      status: isCancelled ? 'Cancelada' : 'Erro',
      duration_ms: item.durationMs,
      file_size: 0,
      error_message: isCancelled ? 'Cancelada pelo usuário' : message,
    });
  } finally {
    activeControllers.delete(job.id);
    job.cleanup?.();
    broadcastTasks();
    processNextInQueue();
  }
}

export function enqueueTask(job: TaskJobPayload): TaskItem {
  const item: TaskItem = {
    id: job.id,
    name: job.name,
    tool: job.tool,
    operationType: job.operationType,
    sourceName: job.sourceName,
    destinationPath: '',
    outputFormat: job.outputFormat,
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

  tasks.set(job.id, item);
  pendingQueue.push(job);
  broadcastTasks();
  processNextInQueue();
  return item;
}

export function listTasks(): TaskItem[] {
  return serializeTasks();
}

export function cancelTask(taskId: string): boolean {
  const item = tasks.get(taskId);
  if (!item) return false;

  if (item.status === 'Aguardando') {
    item.status = 'Cancelada';
    item.statusText = 'Cancelada na fila';
    item.finishedAt = new Date().toISOString();
    const idx = pendingQueue.findIndex((j) => j.id === taskId);
    if (idx !== -1) {
      const [removed] = pendingQueue.splice(idx, 1);
      removed.cleanup?.();
    }
    broadcastTasks();
    return true;
  }

  const controller = activeControllers.get(taskId);
  if (controller) {
    controller.abort();
    return true;
  }

  return false;
}

export function removeTask(taskId: string): boolean {
  const item = tasks.get(taskId);
  if (!item) return false;
  if (item.status === 'Em processamento' || item.status === 'Aguardando') {
    return false;
  }
  tasks.delete(taskId);
  broadcastTasks();
  return true;
}

export function clearFinishedTasks(): number {
  let removed = 0;
  for (const [id, item] of tasks.entries()) {
    if (item.status === 'Concluída' || item.status === 'Cancelada' || item.status === 'Erro') {
      tasks.delete(id);
      removed += 1;
    }
  }
  broadcastTasks();
  return removed;
}
