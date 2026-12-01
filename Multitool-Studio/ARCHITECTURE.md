# Arquitetura Técnica — Multitool Studio

## Separação de Camadas

- **`app/bootstrap.py`**: Inicialização portátil, criação de diretórios relativos em `MULTITOOL_HOME` e configuração de logging.
- **`app/utils/`**:
  - `paths.py`: Resolução de caminhos relativos à raiz portátil, sanitização de nomes e proteção contra sobrescrita.
  - `validators.py`: Validação estrita de URLs HTTP/HTTPS, extensões suportadas e verificação de espaço livre em disco.
- **`app/services/`**:
  - `config_service.py`: Persistência JSON (`runtime/data/config.json`) e detecção automática de `ffmpeg`, `ffprobe` e `yt-dlp` priorizando `engine/`.
  - `history_service.py`: Persistência SQLite (`runtime/data/history.db`) thread-safe para histórico de operações.
  - `logging_service.py`: Logs rotativos em `runtime/logs/app.log`.
- **`app/core/`**:
  - `gif_engine.py`: Geração de GIFs via Pillow (`Image.quantize` + otimização de paleta e durações individuais).
  - `ffprobe_engine.py`: Inspeção técnica via `ffprobe -print_format json`.
  - `ffmpeg_engine.py`: Execução de `ffmpeg -progress pipe:1` sem concatenação em shell (`subprocess.Popen` com lista de argumentos e `CREATE_NO_WINDOW` no Windows).
  - `youtube_engine.py`: Consulta `--dump-single-json` e download via `yt-dlp` com `--` antes da URL.
  - `task_engine.py`: Orquestração de fila concorrente respeitando `max_concurrent_tasks`.
- **`app/workers/`**: `QRunnable` / `QObject` com sinais Qt (`progress`, `finished`, `error`, `cancelled`) para nunca bloquear o thread principal da UI.
- **`app/ui/`**: Interface PySide6 em Dark Mode (`#0B0D11` / `#12151C` / `#4F7CFF`).

## Diretrizes de Manutenção

1. Nunca invocar `subprocess` com `shell=True`.
2. Sempre validar caminhos de saída dentro de diretórios autorizados.
3. Cancelamentos devem encerrar o processo filho (`terminate()` seguido de `kill()` após timeout) e remover arquivos parciais temporários.
