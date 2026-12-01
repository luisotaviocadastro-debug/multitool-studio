from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional
import threading
import uuid


@dataclass
class TaskRecord:
    name: str
    tool: str
    operation_type: str
    source_name: str
    output_format: str
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    status: str = "Aguardando"
    progress: int = 0
    destination: str = ""
    started_at: str = field(default_factory=lambda: datetime.now().isoformat(timespec="seconds"))
    duration_ms: int = 0
    error_message: Optional[str] = None
    cancel_event: threading.Event = field(default_factory=threading.Event, repr=False)


class TaskEngine:
    def __init__(self) -> None:
        self._tasks: dict[str, TaskRecord] = {}
        self._lock = threading.Lock()

    def register(self, task: TaskRecord) -> TaskRecord:
        with self._lock:
            self._tasks[task.id] = task
        return task

    def cancel(self, task_id: str) -> bool:
        with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return False
            task.cancel_event.set()
            if task.status == "Aguardando":
                task.status = "Cancelada"
            return True

    def list_tasks(self) -> list[TaskRecord]:
        with self._lock:
            return list(self._tasks.values())

    def clear_finished(self) -> int:
        with self._lock:
            to_delete = [
                tid for tid, t in self._tasks.items()
                if t.status in {"Concluída", "Cancelada", "Erro"}
            ]
            for tid in to_delete:
                del self._tasks[tid]
            return len(to_delete)
