import sqlite3
import threading
from typing import Optional

from app.utils.paths import ensure_portable_directories


class HistoryService:
    def __init__(self) -> None:
        dirs = ensure_portable_directories()
        self.db_path = dirs["data"] / "history.db"
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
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
                )
                """
            )
            conn.commit()

    def add_record(
        self,
        record_id: str,
        created_at: str,
        tool: str,
        source_name: str,
        output_name: str,
        output_format: str,
        output_path: str,
        status: str,
        duration_ms: int,
        file_size: int,
        error_message: Optional[str] = None,
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO history (
                    id, created_at, tool, source_name, output_name, output_format,
                    output_path, status, duration_ms, file_size, error_message
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record_id,
                    created_at,
                    tool,
                    source_name,
                    output_name,
                    output_format,
                    output_path,
                    status,
                    duration_ms,
                    file_size,
                    error_message,
                ),
            )
            conn.commit()

    def list_records(self, tool: str = "all", status: str = "all", limit: int = 100) -> list[dict]:
        where = []
        params: list[object] = []
        if tool != "all":
            where.append("tool = ?")
            params.append(tool)
        if status != "all":
            where.append("status = ?")
            params.append(status)
        where_sql = f"WHERE {' AND '.join(where)}" if where else ""
        params.append(limit)
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                f"SELECT * FROM history {where_sql} ORDER BY created_at DESC LIMIT ?",
                params,
            ).fetchall()
        return [dict(r) for r in rows]

    def clear(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM history")
            conn.commit()
