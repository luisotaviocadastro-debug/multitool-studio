# Multitool Studio

Aplicativo multimídia desktop portátil para Windows 11 (64 bits), desenvolvido com foco em privacidade, processamento local e zero dependência de instalações globais.

## Funcionalidades

1. **Dashboard**: Visão geral com contadores reais do histórico SQLite, estado de disponibilidade de FFmpeg, FFprobe e yt-dlp, atalhos para ferramentas e últimos arquivos processados.
2. **GIF Maker**: Importação múltipla (JPG, JPEG, PNG, WEBP, BMP, TIFF), reordenação visual, duração global ou por quadro, presets de resolução (320px a 1080px), enquadramento (ajustar, preencher, esticar), otimização de paleta (Pillow) e preview animado antes da exportação.
3. **Conversor de Áudio e Vídeo**: Inspeção técnica real via `ffprobe`, suporte a MP4, MKV, MOV, AVI, WEBM, WMV, MPEG, M4V, MP3, WAV, FLAC, AAC, M4A, OGG, OPUS e WMA, presets técnicos, conversão em lote e progresso real lido do `ffmpeg`.
4. **YouTube Downloader**: Validação de URL, consulta real de metadados e formatos disponíveis via `yt-dlp` (sem contorno de DRM ou paywalls), download de vídeo ou extração de áudio com FFmpeg.
5. **Fila de Tarefas**: Controle de concorrência (`QThreadPool`), acompanhamento de progresso, cancelamento seguro de subprocessos e limpeza de concluídas.
6. **Histórico Persistente**: Banco SQLite (`runtime/data/history.db`) com filtros por ferramenta, data e status.
7. **Configurações Portáteis**: Diretórios relativos, detecção automática de executáveis em `engine/`, limite de tarefas e limpeza de temporários.

## Estrutura de Pastas

```text
Multitool-Studio/
├── Iniciar.bat
├── README.md
├── ARCHITECTURE.md
├── requirements.txt
├── build_portable.ps1
├── LICENSES/
├── app/
│   ├── main.py
│   ├── bootstrap.py
│   ├── ui/
│   ├── core/
│   ├── services/
│   ├── workers/
│   └── utils/
├── engine/         # ffmpeg.exe, ffprobe.exe, yt-dlp.exe
├── runtime/
│   ├── data/       # config.json, history.db
│   ├── logs/       # app.log
│   └── temp/
└── output/
    ├── GIFs/
    ├── Videos/
    ├── Audios/
    └── Downloads/
```

## Desenvolvimento e Testes

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m unittest discover -s tests -v
python app/main.py
```

## Gerar Versão Portátil (Windows 11)

1. Coloque os binários oficiais `ffmpeg.exe`, `ffprobe.exe` e `yt-dlp.exe` dentro da pasta `engine/`.
2. Execute `powershell -ExecutionPolicy Bypass -File build_portable.ps1`.
3. A pasta `dist/MultitoolStudio/` será totalmente portátil e poderá ser movida para qualquer unidade ou diretório sem instalar Python ou FFmpeg no sistema.
4. Dê duplo clique em `Iniciar.bat` para abrir o aplicativo.

## Solução de Problemas

- **FFmpeg ou yt-dlp ausente**: Verifique se os executáveis estão em `engine/` ou clique em *Detectar ferramentas automaticamente* em Configurações.
- **Erro de rede no Downloader**: Links privados, com DRM ou que exigem autenticação não são contornados pelo aplicativo.

## Licenças

Consulte `LICENSES/THIRD_PARTY_LICENSES.txt` para os termos de PySide6 (LGPLv3), Pillow (HPND), FFmpeg (LGPL/GPL) e yt-dlp (Unlicense).
