import {
  CheckCircle2,
  Download,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  clearHistoryClient,
  deleteHistoryClient,
  downloadOutputFileClient,
  fetchHistoryClient,
  type RuntimeMode,
} from '../client/studioApi';
import type { HistoryRecord } from '../types';
import { formatBytes, formatDateTime, formatDurationMs, formatToolLabel } from '../utils/format';

interface HistoryViewProps {
  runtimeMode: RuntimeMode;
}

export function HistoryView({ runtimeMode }: HistoryViewProps) {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [toolFilter, setToolFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchHistoryClient(runtimeMode, {
        tool: toolFilter,
        status: statusFilter,
        search,
        dateFrom,
      });
      setRecords(list);
    } finally {
      setLoading(false);
    }
  }, [runtimeMode, toolFilter, statusFilter, search, dateFrom]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleDelete = async (id: string) => {
    await deleteHistoryClient(runtimeMode, id);
    void loadHistory();
  };

  const handleClearAll = async () => {
    await clearHistoryClient(runtimeMode);
    void loadHistory();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#EDF0F7]">
            Histórico de Operações
          </h1>
          <p className="mt-1 text-sm text-[#949CAE]">
            {runtimeMode === 'browser'
              ? 'Registros persistentes armazenados localmente no IndexedDB (e pasta vinculada).'
              : 'Registros persistentes armazenados localmente em SQLite.'}
          </p>
        </div>

        <button
          type="button"
          disabled={records.length === 0}
          onClick={handleClearAll}
          className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#12151C] px-3.5 py-2 text-xs font-medium text-[#CBD2E0] hover:bg-[#181C26] hover:text-red-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Limpar histórico
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/[0.07] bg-[#12151C] p-4 sm:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E778A]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar arquivo..."
            className="w-full rounded-lg border border-white/[0.08] bg-[#0B0D11] py-2 pl-8 pr-3 text-xs text-[#EDF0F7] placeholder:text-[#5E677A] focus:border-[#4F7CFF] focus:outline-none"
          />
        </div>

        <select
          value={toolFilter}
          onChange={(e) => setToolFilter(e.target.value)}
          className="rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
        >
          <option value="all">Todas as ferramentas</option>
          <option value="gif">GIF Maker</option>
          <option value="converter">Conversor</option>
          {runtimeMode === 'server' && <option value="downloader">YouTube Downloader</option>}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
        >
          <option value="all">Todos os status</option>
          <option value="Concluída">Concluída</option>
          <option value="Cancelada">Cancelada</option>
          <option value="Erro">Erro</option>
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border border-white/[0.08] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#EDF0F7] focus:border-[#4F7CFF] focus:outline-none"
        />
      </div>

      {/* Table */}
      <div className="rounded-xl border border-white/[0.07] bg-[#12151C] overflow-hidden">
        {loading ? (
          <div className="px-6 py-12 text-center text-xs text-[#7D8699]">Carregando histórico...</div>
        ) : records.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm text-[#949CAE]">Nenhum registro encontrado.</p>
            <p className="mt-1 text-xs text-[#6E778A]">
              Ajuste os filtros ou conclua uma operação para visualizá-la aqui.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.06] bg-[#0F1218] text-[#8A93A6]">
                <tr>
                  <th className="px-4 py-3 font-medium">Data</th>
                  <th className="px-4 py-3 font-medium">Ferramenta</th>
                  <th className="px-4 py-3 font-medium">Arquivo</th>
                  <th className="px-4 py-3 font-medium">Formato</th>
                  <th className="px-4 py-3 text-right font-medium">Tamanho</th>
                  <th className="px-4 py-3 text-right font-medium">Duração</th>
                  <th className="px-4 py-3 font-medium">Resultado</th>
                  <th className="px-4 py-3 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-mono text-[#949CAE] tabular-nums whitespace-nowrap">
                      {formatDateTime(rec.created_at)}
                    </td>
                    <td className="px-4 py-3 text-[#CBD2E0] whitespace-nowrap">
                      {formatToolLabel(rec.tool)}
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="truncate font-medium text-[#EDF0F7]">{rec.output_name}</div>
                      <div className="truncate text-[11px] text-[#6E778A]">{rec.source_name}</div>
                    </td>
                    <td className="px-4 py-3 font-mono uppercase text-[#CBD2E0]">
                      {rec.output_format}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#949CAE] tabular-nums whitespace-nowrap">
                      {rec.file_size > 0 ? formatBytes(rec.file_size) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#949CAE] tabular-nums whitespace-nowrap">
                      {formatDurationMs(rec.duration_ms)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          rec.status === 'Concluída'
                            ? 'text-emerald-400'
                            : rec.status === 'Erro'
                              ? 'text-red-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {rec.status === 'Concluída' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {rec.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {rec.status === 'Concluída' && rec.output_path && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadOutputFileClient(rec.output_path, rec.output_name)
                            }
                            className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-[#181C26] px-2 py-1 text-[11px] text-[#CBD2E0] hover:text-white"
                          >
                            <Download className="h-3 w-3" />
                            Baixar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(rec.id)}
                          title="Excluir registro"
                          className="rounded p-1 text-[#7D8699] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
