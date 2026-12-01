import type { AppConfig, HistoryRecord, LogEntry } from '../types';

const DB_NAME = 'multitool_studio_db';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
      if (!db.objectStoreNames.contains('history')) {
        db.createObjectStore('history', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files');
      }
      if (!db.objectStoreNames.contains('logs')) {
        db.createObjectStore('logs', { autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function getDefaultBrowserConfig(): AppConfig {
  return {
    general: {
      language: 'pt-BR',
      theme: 'dark',
      notifications: true,
      startView: 'dashboard',
    },
    directories: {
      gifs: 'output/GIFs',
      videos: 'output/Videos',
      audios: 'output/Audios',
      downloads: 'output/Downloads',
      temp: 'runtime/temp',
    },
    tools: {
      ffmpegPath: 'WebAssembly (@ffmpeg/core offline)',
      ffprobePath: 'WebAssembly (@ffmpeg/core offline)',
      ytdlpPath: 'Indisponível no modo navegador',
    },
    processing: {
      maxConcurrentTasks: 1,
      defaultQuality: 'balanced',
      cleanTempAfterJob: true,
      overwritePolicy: 'rename',
    },
  };
}

export async function loadBrowserConfig(): Promise<AppConfig> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get('config');
    req.onsuccess = () => {
      const defaults = getDefaultBrowserConfig();
      const stored = req.result as Partial<AppConfig> | undefined;
      if (!stored) {
        resolve(defaults);
        return;
      }
      resolve({
        general: { ...defaults.general, ...(stored.general || {}) },
        directories: { ...defaults.directories, ...(stored.directories || {}) },
        tools: { ...defaults.tools, ...(stored.tools || {}) },
        processing: { ...defaults.processing, ...(stored.processing || {}) },
      });
    };
    req.onerror = () => resolve(getDefaultBrowserConfig());
  });
}

export async function saveBrowserConfig(cfg: AppConfig): Promise<AppConfig> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(cfg, 'config');
    tx.oncomplete = () => resolve(cfg);
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveDirHandleToDb(handle: FileSystemDirectoryHandle | null): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    if (handle) {
      tx.objectStore('kv').put(handle, 'local_folder_handle');
    } else {
      tx.objectStore('kv').delete('local_folder_handle');
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadDirHandleFromDb(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get('local_folder_handle');
    req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
    req.onerror = () => resolve(null);
  });
}

export async function saveLocalOutputBlob(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalOutputBlob(key: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('files', 'readonly');
    const req = tx.objectStore('files').get(key);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => resolve(null);
  });
}

export async function deleteLocalOutputBlob(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function addBrowserHistoryRecord(record: HistoryRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('history', 'readwrite');
    tx.objectStore('history').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listBrowserHistoryRecords(filter?: {
  tool?: string;
  status?: string;
  search?: string;
  dateFrom?: string;
}): Promise<HistoryRecord[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('history', 'readonly');
    const req = tx.objectStore('history').getAll();
    req.onsuccess = () => {
      let rows = ((req.result as HistoryRecord[]) || []).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
      if (filter?.tool && filter.tool !== 'all') {
        rows = rows.filter((r) => r.tool === filter.tool);
      }
      if (filter?.status && filter.status !== 'all') {
        rows = rows.filter((r) => r.status === filter.status);
      }
      if (filter?.search?.trim()) {
        const q = filter.search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            r.output_name.toLowerCase().includes(q) ||
            r.source_name.toLowerCase().includes(q),
        );
      }
      if (filter?.dateFrom) {
        rows = rows.filter((r) => r.created_at >= filter.dateFrom!);
      }
      resolve(rows);
    };
    req.onerror = () => resolve([]);
  });
}

export async function deleteBrowserHistoryRecord(id: string): Promise<void> {
  const db = await openDb();
  const rows = await listBrowserHistoryRecords();
  const target = rows.find((r) => r.id === id);
  if (target?.output_path?.startsWith('idb://')) {
    await deleteLocalOutputBlob(target.output_path);
  }
  return new Promise((resolve) => {
    const tx = db.transaction('history', 'readwrite');
    tx.objectStore('history').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function clearBrowserHistory(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction(['history', 'files'], 'readwrite');
    tx.objectStore('history').clear();
    tx.objectStore('files').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function addBrowserLog(level: LogEntry['level'], module: string, message: string): Promise<void> {
  const db = await openDb();
  const entry: LogEntry = { timestamp: new Date().toISOString(), level, module, message };
  return new Promise((resolve) => {
    const tx = db.transaction('logs', 'readwrite');
    tx.objectStore('logs').add(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function listBrowserLogs(limit = 60): Promise<LogEntry[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('logs', 'readonly');
    const req = tx.objectStore('logs').getAll();
    req.onsuccess = () => {
      const items = ((req.result as LogEntry[]) || []).reverse().slice(0, limit);
      resolve(items);
    };
    req.onerror = () => resolve([]);
  });
}

export async function clearBrowserLogs(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('logs', 'readwrite');
    tx.objectStore('logs').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
