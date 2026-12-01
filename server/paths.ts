import fs from 'node:fs';
import path from 'node:path';

export interface AppPaths {
  rootDir: string;
  runtimeDir: string;
  dataDir: string;
  logsDir: string;
  tempDir: string;
  outputDir: string;
  gifsDir: string;
  videosDir: string;
  audiosDir: string;
  downloadsDir: string;
  configPath: string;
  historyDbPath: string;
  logFilePath: string;
  engineDir: string;
  portableSourceDir: string;
}

export function getAppPaths(): AppPaths {
  const rootDir = process.env.MULTITOOL_HOME
    ? path.resolve(process.env.MULTITOOL_HOME)
    : process.cwd();

  const runtimeDir = path.join(rootDir, 'runtime');
  const dataDir = path.join(runtimeDir, 'data');
  const logsDir = path.join(runtimeDir, 'logs');
  const tempDir = path.join(runtimeDir, 'temp');
  const outputDir = path.join(rootDir, 'output');
  const gifsDir = path.join(outputDir, 'GIFs');
  const videosDir = path.join(outputDir, 'Videos');
  const audiosDir = path.join(outputDir, 'Audios');
  const downloadsDir = path.join(outputDir, 'Downloads');

  return {
    rootDir,
    runtimeDir,
    dataDir,
    logsDir,
    tempDir,
    outputDir,
    gifsDir,
    videosDir,
    audiosDir,
    downloadsDir,
    configPath: path.join(dataDir, 'config.json'),
    historyDbPath: path.join(dataDir, 'history.db'),
    logFilePath: path.join(logsDir, 'app.log'),
    engineDir: path.join(rootDir, 'engine'),
    portableSourceDir: path.join(rootDir, 'Multitool-Studio'),
  };
}

export function ensureAppDirectories(): AppPaths {
  const paths = getAppPaths();
  const dirs = [
    paths.runtimeDir,
    paths.dataDir,
    paths.logsDir,
    paths.tempDir,
    paths.outputDir,
    paths.gifsDir,
    paths.videosDir,
    paths.audiosDir,
    paths.downloadsDir,
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return paths;
}

export function sanitizeFilename(name: string, fallback = 'arquivo'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 140) : fallback;
}

export function resolveSafeOutputDir(customDir: string | undefined, defaultDir: string): string {
  const paths = getAppPaths();
  if (!customDir || !customDir.trim()) {
    fs.mkdirSync(defaultDir, { recursive: true });
    return defaultDir;
  }
  const resolved = path.isAbsolute(customDir)
    ? path.resolve(customDir)
    : path.resolve(paths.rootDir, customDir);

  // Keep outputs inside rootDir for portable isolation
  const rel = path.relative(paths.rootDir, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    fs.mkdirSync(defaultDir, { recursive: true });
    return defaultDir;
  }
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export function resolveOutputFilePath(
  dir: string,
  baseName: string,
  ext: string,
  overwritePolicy: 'rename' | 'overwrite' | 'error' = 'rename',
): string {
  const safeBase = sanitizeFilename(baseName, 'saida');
  const cleanExt = ext.replace(/^\./, '').toLowerCase();
  let candidate = path.join(dir, `${safeBase}.${cleanExt}`);

  if (!fs.existsSync(candidate)) {
    return candidate;
  }

  if (overwritePolicy === 'overwrite') {
    return candidate;
  }

  if (overwritePolicy === 'error') {
    throw new Error(`O arquivo "${safeBase}.${cleanExt}" já existe na pasta de destino.`);
  }

  let counter = 1;
  while (counter < 1000) {
    candidate = path.join(dir, `${safeBase}_${counter}.${cleanExt}`);
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
    counter += 1;
  }
  return path.join(dir, `${safeBase}_${Date.now()}.${cleanExt}`);
}

export function getFreeDiskSpaceBytes(targetPath: string): number | null {
  try {
    const stat = fs.statfsSync(targetPath);
    return Number(stat.bavail) * Number(stat.bsize);
  } catch {
    return null;
  }
}

export function toRelativePortablePath(targetPath: string): string {
  const { rootDir } = getAppPaths();
  const rel = path.relative(rootDir, targetPath);
  if (!rel || rel.startsWith('..')) {
    return targetPath;
  }
  return rel.replace(/\\/g, '/');
}
