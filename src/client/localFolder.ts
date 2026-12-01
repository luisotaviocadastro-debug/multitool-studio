import type { AppConfig, HistoryRecord } from '../types';
import { loadDirHandleFromDb, saveDirHandleToDb } from './localDb';

export interface LocalFolderStatus {
  supported: boolean;
  connected: boolean;
  permissionGranted: boolean;
  folderName: string | null;
}

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

async function queryReadWritePermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded = false,
): Promise<boolean> {
  try {
    const h = handle as FileSystemDirectoryHandle & {
      queryPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
      requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
    };
    if (h.queryPermission) {
      const state = await h.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return true;
      if (requestIfNeeded && h.requestPermission) {
        const next = await h.requestPermission({ mode: 'readwrite' });
        return next === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function getLocalFolderStatus(): Promise<LocalFolderStatus> {
  if (!isFileSystemAccessSupported()) {
    return { supported: false, connected: false, permissionGranted: false, folderName: null };
  }
  const handle = await loadDirHandleFromDb();
  if (!handle) {
    return { supported: true, connected: false, permissionGranted: false, folderName: null };
  }
  const granted = await queryReadWritePermission(handle, false);
  return {
    supported: true,
    connected: true,
    permissionGranted: granted,
    folderName: handle.name,
  };
}

export async function pickLocalFolder(): Promise<LocalFolderStatus> {
  if (!isFileSystemAccessSupported()) {
    throw new Error('Este navegador não suporta acesso direto a pastas locais.');
  }
  const picker = window as unknown as {
    showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  };
  const handle = await picker.showDirectoryPicker({ mode: 'readwrite' });
  await handle.getDirectoryHandle('GIFs', { create: true });
  await handle.getDirectoryHandle('Videos', { create: true });
  await handle.getDirectoryHandle('Audios', { create: true });
  await handle.getDirectoryHandle('data', { create: true });
  await saveDirHandleToDb(handle);
  return {
    supported: true,
    connected: true,
    permissionGranted: true,
    folderName: handle.name,
  };
}

export async function reconnectLocalFolder(): Promise<LocalFolderStatus> {
  const handle = await loadDirHandleFromDb();
  if (!handle) {
    return pickLocalFolder();
  }
  const granted = await queryReadWritePermission(handle, true);
  return {
    supported: true,
    connected: true,
    permissionGranted: granted,
    folderName: handle.name,
  };
}

export async function disconnectLocalFolder(): Promise<void> {
  await saveDirHandleToDb(null);
}

export async function writeBlobToLinkedFolder(
  subfolder: 'GIFs' | 'Videos' | 'Audios',
  fileName: string,
  blob: Blob,
): Promise<boolean> {
  try {
    const handle = await loadDirHandleFromDb();
    if (!handle) return false;
    const granted = await queryReadWritePermission(handle, false);
    if (!granted) return false;

    const sub = await handle.getDirectoryHandle(subfolder, { create: true });
    const fileHandle = await sub.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function syncMetadataToLinkedFolder(
  config: AppConfig,
  history: HistoryRecord[],
): Promise<void> {
  try {
    const handle = await loadDirHandleFromDb();
    if (!handle) return;
    const granted = await queryReadWritePermission(handle, false);
    if (!granted) return;

    const dataDir = await handle.getDirectoryHandle('data', { create: true });

    const cfgHandle = await dataDir.getFileHandle('config.json', { create: true });
    const cfgWrite = await cfgHandle.createWritable();
    await cfgWrite.write(JSON.stringify(config, null, 2));
    await cfgWrite.close();

    const histHandle = await dataDir.getFileHandle('history.json', { create: true });
    const histWrite = await histHandle.createWritable();
    await histWrite.write(JSON.stringify(history, null, 2));
    await histWrite.close();
  } catch {
    // Ignore sync errors silently
  }
}
