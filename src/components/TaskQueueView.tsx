import {
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  cancelTaskClient,
  clearFinishedTasksClient,
  downloadOutputFileClient,
  removeTaskClient,
  type RuntimeMode,
} from '../client/studioApi';
import type { TaskItem } from '../types';
import { formatBytes, formatDateTime, formatDurationMs, formatToolLabel } from '../utils/format';

interface TaskQueueViewProps {
  runtimeMode: RuntimeMode;
  tasks: TaskItem[];
}

export function TaskQueueView({ runtimeMode, tasks }: TaskQueueViewProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return tasks;
    return tasks.filter((t) => t.status === statusFilter);
  }, [tasks, statusFilter]);

  const finishedCount = tasks.filter(
    (t) => t.status === 'Concluída' || t.status === 'Cancelada' || t.status === 'Erro',
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7]">
            Fila de Tarefas
          </h1>
          <p className="mt-1 text-sm text-[#949CAE]">
            Acompanhamento em tempo real de todas as operações com controle de concorrência.
          </p>
        </div>

        <button
          type="button"
          disabled={finishedCount === 0}
          onClick={() => void clearFinishedTasksClient(runtimeMode)}
          className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#12151C] px-3.5 py-2 text-xs font-medium text-[#CBD2E0] hover:bg-[#181C26] hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Limpar concluídas ({finishedCount})
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#12151C] p-1 w-fit border border-white/[0.07]">
        {(['all', 'Em processamento', 'Aguardando', 'Concluída', 'Erro', 'Cancelada'] as const).map(
          (tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === tab
                  ? 'bg-[#1D2330] text-white'
                  : 'text-[#8A93A6] hover:text-white'
              }`}
            >
              {tab === 'all' ? 'Todas' : tab}
            </button>
          ),
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] px-6 py-16 text-center">
          <p className="text-sm text-[#949CAE]">Nenhuma tarefa nesta visualização.</p>
          <p className="mt-1 text-xs text-[#6E778A]">
            Operações iniciadas no GIF Maker e Conversor são gerenciadas aqui.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-white/[0.07] bg-[#12151C] divide-y divide-white/[0.06]">
          {filtered.map((task) => (
            <div key={task.id} className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="truncate text-sm font-medium text-[#EDF0F7]">
                      {task.name}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#7D8699] tabular-nums">
                    <span>{formatToolLabel(task.tool)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{task.operationType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-xs">{task.sourceName}</span>
                    <span aria-hidden="true">·</span>
                    <span>Início: {formatDateTime(task.startedAt || task.createdAt)}</span>
                    {task.durationMs > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Duração: {formatDurationMs(task.durationMs)}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                      task.status === 'Concluída'
                        ? 'text-emerald-400'
                        : task.status === 'Erro'
                          ? 'text-red-400'
                          : task.status === 'Cancelada'
                            ? 'text-amber-400'
                            : task.status === 'Em processamento'
                              ? 'text-[#4F7CFF]'
                              : 'text-[#949CAE]'
                    }`}
                  >
                    {task.status === 'Em processamento' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {task.status === 'Aguardando' && <Clock className="h-3.5 w-3.5" />}
                    {task.status === 'Concluída' && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {(task.status === 'Erro' || task.status === 'Cancelada') && (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    {task.status}
                  </span>

                  <span className="font-mono text-xs text-[#CBD2E0] tabular-nums w-10 text-right">
                    {task.progress}%
                  </span>

                  {(task.status === 'Aguardando' || task.status === 'Em processamento') && (
                    <button
                      type="button"
                      onClick={() => void cancelTaskClient(runtimeMode, task.id)}
                      className="rounded-md border border-white/[0.1] bg-[#181C26] px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/15"
                    >
                      Cancelar
                    </button>
                  )}

                  {task.status === 'Concluída' && task.destinationPath && (
                    <button
                      type="button"
                      onClick={() =>
                        void downloadOutputFileClient(task.destinationPath, task.name)
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      <Download className="h-3 w-3" />
                      {formatBytes(task.fileSize)}
                    </button>
                  )}

                  {task.status !== 'Aguardando' && task.status !== 'Em processamento' && (
                    <button
                      type="button"
                      onClick={() => void removeTaskClient(runtimeMode, task.id)}
                      title="Remover da fila"
                      className="rounded p-1 text-[#7D8699] hover:bg-white/[0.06] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full transition-all duration-200 ${
                    task.status === 'Erro'
                      ? 'bg-red-500'
                      : task.status === 'Concluída'
                        ? 'bg-emerald-500'
                        : task.status === 'Cancelada'
                          ? 'bg-amber-500'
                          : 'bg-[#4F7CFF]'
                  }`}
                  style={{ width: `${task.progress}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#7D8699]">
                <span className="truncate">{task.errorMessage || task.statusText}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
