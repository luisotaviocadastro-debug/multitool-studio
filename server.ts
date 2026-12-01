import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  APP_VERSION,
  detectExternalTools,
  loadConfig,
  saveConfig,
  type AppConfig,
} from './server/configService.ts';
import { convertMediaWithFfmpeg, type OutputFormat } from './server/ffmpegEngine.ts';
import { probeMediaFile } from './server/ffprobeEngine.ts';
import { buildGifWithFfmpeg, type GifFramingMode, type GifResizeMethod } from './server/gifEngine.ts';
import {
  clearHistoryRecords,
  deleteHistoryRecord,
  getHistoryStats,
  listHistoryRecords,
} from './server/historyService.ts';
import { clearLogs, getRecentLogs, logEvent } from './server/loggingService.ts';
import { ensureAppDirectories, getAppPaths, getFreeDiskSpaceBytes } from './server/paths.ts';
import { createPortableSourceZip } from './server/portableBundle.ts';
import {
  cancelTask,
  clearFinishedTasks,
  enqueueTask,
  listTasks,
  removeTask,
  subscribeTaskStream,
} from './server/taskEngine.ts';
import { downloadMediaWithYtdlp, inspectMediaUrl } from './server/youtubeEngine.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const paths = ensureAppDirectories();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(paths.tempDir, { recursive: true });
    cb(null, paths.tempDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '';
    const unique = `${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 1024 * 1024 * 1024, // 1 GB
    files: 120,
  },
});

function cleanupUploadedFiles(files: Express.Multer.File[] | undefined): void {
  if (!files) return;
  for (const f of files) {
    try {
      if (f.path && fs.existsSync(f.path)) {
        fs.unlinkSync(f.path);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

function resolveSafeOutputDownload(relOrAbsPath: string): string | null {
  if (!relOrAbsPath) return null;
  const resolved = path.isAbsolute(relOrAbsPath)
    ? path.resolve(relOrAbsPath)
    : path.resolve(paths.rootDir, relOrAbsPath);
  const relToOutput = path.relative(paths.outputDir, resolved);
  if (relToOutput.startsWith('..') || path.isAbsolute(relToOutput)) {
    return null;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  return resolved;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // System & Dashboard Summary
  app.get('/api/system/status', async (_req: Request, res: Response) => {
    const [tools, historyStats] = await Promise.all([
      detectExternalTools(false),
      Promise.resolve(getHistoryStats()),
    ]);
    const tasks = listTasks();
    const activeTasksCount = tasks.filter(
      (t) => t.status === 'Aguardando' || t.status === 'Em processamento',
    ).length;

    res.json({
      appVersion: APP_VERSION,
      tools,
      config: loadConfig(),
      stats: {
        completedCount: historyStats.completedCount,
        errorCount: historyStats.errorCount,
        activeTasksCount,
        totalProcessedBytes: historyStats.totalProcessedBytes,
        freeDiskBytes: getFreeDiskSpaceBytes(paths.outputDir),
      },
      recentFiles: historyStats.recentFiles,
    });
  });

  // Config endpoints
  app.get('/api/config', (_req: Request, res: Response) => {
    res.json(loadConfig());
  });

  app.put('/api/config', (req: Request, res: Response) => {
    const saved = saveConfig(req.body as AppConfig);
    logEvent('INFO', 'config', 'Configurações atualizadas pelo usuário.');
    res.json(saved);
  });

  app.post('/api/tools/detect', async (_req: Request, res: Response) => {
    const report = await detectExternalTools(true);
    res.json(report);
  });

  // Logs endpoints
  app.get('/api/logs', (req: Request, res: Response) => {
    const limit = Number(req.query.limit || 100);
    res.json(getRecentLogs(limit));
  });

  app.delete('/api/logs', (_req: Request, res: Response) => {
    clearLogs();
    res.json({ ok: true });
  });

  // FFprobe Inspection
  app.post('/api/probe', upload.single('file'), async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Nenhum arquivo enviado para análise.' });
      return;
    }

    try {
      const info = await probeMediaFile(file.path, file.originalname);
      res.json(info);
    } catch (err) {
      res.status(422).json({
        error: err instanceof Error ? err.message : 'Falha ao analisar arquivo de mídia.',
      });
    } finally {
      cleanupUploadedFiles([file]);
    }
  });

  // GIF Maker
  app.post('/api/gif/create', upload.array('images', 100), (req: Request, res: Response) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Selecione ao menos uma imagem para gerar o GIF.' });
      return;
    }

    try {
      const rawMeta = req.body.metadata ? JSON.parse(String(req.body.metadata)) : {};
      const slideMeta: Array<{ index: number; durationMs: number }> = Array.isArray(rawMeta.slides)
        ? rawMeta.slides
        : [];

      const orderedSlides = files.map((file, idx) => {
        const meta = slideMeta.find((m) => m.index === idx);
        return {
          filePath: file.path,
          originalName: file.originalname,
          durationMs: Math.max(40, Math.min(30000, Number(meta?.durationMs) || 500)),
        };
      });

      const outputName = String(rawMeta.outputName || `gif_${Date.now()}`);
      const taskId = crypto.randomUUID();

      const task = enqueueTask({
        id: taskId,
        name: `${outputName}.gif`,
        tool: 'gif',
        operationType: `GIF Animado (${orderedSlides.length} quadros)`,
        sourceName: `${orderedSlides.length} imagem(ns)`,
        outputFormat: 'gif',
        runner: (signal, update) =>
          buildGifWithFfmpeg(
            {
              slides: orderedSlides,
              outputName,
              outputDir: rawMeta.outputDir,
              width: Number(rawMeta.width) || 640,
              height: Number(rawMeta.height) || 480,
              framingMode: (rawMeta.framingMode || 'fit') as GifFramingMode,
              resizeMethod: (rawMeta.resizeMethod || 'lanczos') as GifResizeMethod,
              speedMultiplier: Number(rawMeta.speedMultiplier) || 1,
              loopCount: Number(rawMeta.loopCount ?? 0),
              pauseBetweenMs: Number(rawMeta.pauseBetweenMs) || 0,
              maxColors: Number(rawMeta.maxColors) || 256,
              dither: rawMeta.dither || 'floyd_steinberg',
            },
            signal,
            (pct, statusText) => {
              update({ progress: pct, statusText });
            },
          ),
        cleanup: () => cleanupUploadedFiles(files),
      });

      res.status(202).json(task);
    } catch (err) {
      cleanupUploadedFiles(files);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Parâmetros inválidos para criação de GIF.',
      });
    }
  });

  // File Converter (Single or Batch)
  app.post('/api/converter/start', upload.array('files', 30), (req: Request, res: Response) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Nenhum arquivo selecionado para conversão.' });
      return;
    }

    try {
      const settings = req.body.settings ? JSON.parse(String(req.body.settings)) : {};
      const customNames: string[] = Array.isArray(settings.customNames) ? settings.customNames : [];
      const outputFormat = String(settings.outputFormat || 'mp4').toLowerCase() as OutputFormat;

      const createdTasks = files.map((file, idx) => {
        const taskId = crypto.randomUUID();
        const baseOutName = (customNames[idx] || '').trim() || path.parse(file.originalname).name;

        return enqueueTask({
          id: taskId,
          name: `${baseOutName}.${outputFormat}`,
          tool: 'converter',
          operationType: `Conversão → ${outputFormat.toUpperCase()}`,
          sourceName: file.originalname,
          outputFormat,
          runner: (signal, update) =>
            convertMediaWithFfmpeg(
              {
                inputPath: file.path,
                originalName: file.originalname,
                outputName: baseOutName,
                outputFormat,
                outputDir: settings.outputDir,
                preset: settings.preset,
                videoCodec: settings.videoCodec,
                audioCodec: settings.audioCodec,
                videoBitrate: settings.videoBitrate,
                audioBitrate: settings.audioBitrate,
                resolution: settings.resolution,
                fps: settings.fps,
                sampleRate: settings.sampleRate,
                audioChannels: settings.audioChannels,
                qualityCrf: settings.qualityCrf !== undefined ? Number(settings.qualityCrf) : undefined,
                stripMetadata: Boolean(settings.stripMetadata),
              },
              signal,
              (info) => {
                update({
                  progress: info.percent,
                  statusText: info.statusText,
                  etaSec: info.etaSec,
                });
              },
            ),
          cleanup: () => cleanupUploadedFiles([file]),
        });
      });

      res.status(202).json({ tasks: createdTasks });
    } catch (err) {
      cleanupUploadedFiles(files);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao enfileirar conversão.',
      });
    }
  });

  // YouTube / Media Downloader
  app.post('/api/downloader/inspect', async (req: Request, res: Response) => {
    try {
      const url = String(req.body?.url || '');
      const result = await inspectMediaUrl(url);
      res.json(result);
    } catch (err) {
      res.status(422).json({
        error: err instanceof Error ? err.message : 'Erro ao consultar URL.',
      });
    }
  });

  app.post('/api/downloader/start', (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const url = String(body.url || '').trim();
      const mode = body.mode === 'audio' ? 'audio' : 'video';
      const outputFormat = String(body.outputFormat || (mode === 'audio' ? 'mp3' : 'mp4')).toLowerCase() as
        | 'mp4'
        | 'mkv'
        | 'webm'
        | 'mp3'
        | 'm4a'
        | 'wav';

      const taskId = crypto.randomUUID();
      const displayName = (body.customName || body.titleHint || 'Download de mídia').trim();

      const task = enqueueTask({
        id: taskId,
        name: `${displayName}.${outputFormat}`,
        tool: 'downloader',
        operationType: mode === 'audio' ? `Download Áudio (${outputFormat.toUpperCase()})` : `Download Vídeo (${outputFormat.toUpperCase()})`,
        sourceName: url,
        outputFormat,
        runner: (signal, update) =>
          downloadMediaWithYtdlp(
            {
              url,
              mode,
              outputFormat,
              qualityHeight: body.qualityHeight === 'best' ? 'best' : Number(body.qualityHeight) || 'best',
              customName: body.customName,
              createSubfolder: Boolean(body.createSubfolder),
              outputDir: body.outputDir,
              titleHint: body.titleHint,
              channelHint: body.channelHint,
            },
            signal,
            (info) => {
              update({
                progress: info.percent,
                statusText: info.statusText,
                speed: info.speed,
              });
            },
          ),
      });

      res.status(202).json(task);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao iniciar download.',
      });
    }
  });

  // Task Queue endpoints
  app.get('/api/tasks', (_req: Request, res: Response) => {
    res.json(listTasks());
  });

  app.get('/api/tasks/stream', (req: Request, res: Response) => {
    subscribeTaskStream(res);
  });

  app.post('/api/tasks/:id/cancel', (req: Request, res: Response) => {
    const ok = cancelTask(String(req.params.id));
    res.json({ ok });
  });

  app.delete('/api/tasks/:id', (req: Request, res: Response) => {
    const ok = removeTask(String(req.params.id));
    res.json({ ok });
  });

  app.delete('/api/tasks', (_req: Request, res: Response) => {
    const removed = clearFinishedTasks();
    res.json({ removed });
  });

  // History endpoints
  app.get('/api/history', (req: Request, res: Response) => {
    const records = listHistoryRecords({
      tool: typeof req.query.tool === 'string' ? req.query.tool : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    });
    res.json(records);
  });

  app.delete('/api/history/:id', (req: Request, res: Response) => {
    const ok = deleteHistoryRecord(String(req.params.id));
    res.json({ ok });
  });

  app.delete('/api/history', (_req: Request, res: Response) => {
    clearHistoryRecords();
    res.json({ ok: true });
  });

  // Output files download / preview
  app.get('/api/files/download', (req: Request, res: Response) => {
    const target = resolveSafeOutputDownload(String(req.query.path || ''));
    if (!target) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    res.download(target, path.basename(target));
  });

  app.get('/api/files/preview', (req: Request, res: Response) => {
    const target = resolveSafeOutputDownload(String(req.query.path || ''));
    if (!target) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    res.sendFile(target);
  });

  // Download Windows 11 Portable Source Package
  app.get('/api/portable-package/download', async (_req: Request, res: Response) => {
    try {
      const zipBuf = await createPortableSourceZip();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="Multitool-Studio-Windows11-Portable.zip"');
      res.send(zipBuf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Não foi possível empacotar o projeto portátil.',
      });
    }
  });

  // Error middleware for multer / unexpected API errors
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logEvent('ERROR', 'express', err.message);
    res.status(500).json({ error: err.message || 'Erro interno no servidor.' });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(paths.rootDir, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    logEvent('INFO', 'server', `Multitool Studio inicializado na porta ${PORT}`);
    console.log(`Multitool Studio rodando em http://localhost:${PORT}`);
  });
}

void startServer();
