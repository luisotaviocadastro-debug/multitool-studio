import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { ensureAppDirectories, toRelativePortablePath } from './paths.ts';

export type HistoryTool = 'gif' | 'converter' | 'downloader';
export type HistoryStatus = 'Concluída' | 'Cancelada' | 'Erro';

export interface HistoryRecord {
  id: string;
  created_at: string;
  tool: HistoryTool;
  source_name: string;
  output_name: string;
  output_format: string;
  output_path: string;
  status: HistoryStatus;
  duration_ms: number;
  file_size: number;
  error_message: string | null;
}

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const { historyDbPath } = ensureAppDirectories();
  const db = new DatabaseSync(historyDbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      tool TEXT NOT NULL,
      source_name TEXT NOT NULL,
      output_name TEXT NOT NULL,
      output_format TEXT NOT NULL,
      output_path TEXT NOT NULL,
      status TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      file_size INTEGER NOT NULL DEFAULT 0,
      error_message TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_history_created_at ON history(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_history_tool ON history(tool);
    CREATE INDEX IF NOT EXISTS idx_history_status ON history(status);
  `);
  dbInstance = db;
  return db;
}

export function addHistoryRecord(record: HistoryRecord): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO history (
      id, created_at, tool, source_name, output_name, output_format,
      output_path, status, duration_ms, file_size, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    record.id,
    record.created_at,
    record.tool,
    record.source_name,
    record.output_name,
    record.output_format,
    toRelativePortablePath(record.output_path),
    record.status,
    record.duration_ms,
    record.file_size,
    record.error_message,
  );
}

export interface HistoryFilter {
  tool?: string;
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}

export function listHistoryRecords(filter: HistoryFilter = {}): HistoryRecord[] {
  const db = getDb();
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (filter.tool && filter.tool !== 'all') {
    where.push('tool = ?');
    params.push(filter.tool);
  }
  if (filter.status && filter.status !== 'all') {
    where.push('status = ?');
    params.push(filter.status);
  }
  if (filter.search && filter.search.trim()) {
    where.push('(LOWER(source_name) LIKE ? OR LOWER(output_name) LIKE ?)');
    const q = `%${filter.search.trim().toLowerCase()}%`;
    params.push(q, q);
  }
  if (filter.dateFrom) {
    where.push('created_at >= ?');
    params.push(filter.dateFrom);
  }
  if (filter.dateTo) {
    where.push('created_at <= ?');
    params.push(`${filter.dateTo}T23:59:59.999Z`);
  }

  const limit = Math.min(200, Math.max(1, filter.limit || 100));
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `SELECT * FROM history ${whereSql} ORDER BY created_at DESC LIMIT ?`;
  params.push(limit);

  const rows = db.prepare(sql).all(...params) as unknown as HistoryRecord[];
  return rows.map((row) => ({
    ...row,
    file_size: row.output_path && fs.existsSync(row.output_path)
      ? fs.statSync(row.output_path).size
      : row.file_size,
  }));
}

export function getHistoryStats(): {
  completedCount: number;
  errorCount: number;
  totalProcessedBytes: number;
  recentFiles: HistoryRecord[];
} {
  const db = getDb();
  const completedRow = db
    .prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(file_size), 0) as bytes FROM history WHERE status = 'Concluída'`)
    .get() as { cnt: number; bytes: number };
  const errorRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM history WHERE status = 'Erro'`)
    .get() as { cnt: number };
  const recentFiles = listHistoryRecords({ limit: 8 });

  return {
    completedCount: Number(completedRow?.cnt || 0),
    errorCount: Number(errorRow?.cnt || 0),
    totalProcessedBytes: Number(completedRow?.bytes || 0),
    recentFiles,
  };
}

export function deleteHistoryRecord(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM history WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function clearHistoryRecords(): void {
  const db = getDb();
  db.prepare('DELETE FROM history').run();
}
