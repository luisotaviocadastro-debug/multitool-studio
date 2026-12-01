import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { getAppPaths } from './paths.ts';

function addDirectoryToZip(zip: JSZip, dirPath: string, zipPrefix: string): void {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relZipPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name === '__pycache__' || entry.name === 'dist' || entry.name === 'build') {
        continue;
      }
      addDirectoryToZip(zip, fullPath, relZipPath);
    } else if (entry.isFile()) {
      zip.file(relZipPath, fs.readFileSync(fullPath));
    }
  }
}

export async function createPortableSourceZip(): Promise<Buffer> {
  const { portableSourceDir } = getAppPaths();
  if (!fs.existsSync(portableSourceDir)) {
    throw new Error('Diretório Multitool-Studio não encontrado no workspace.');
  }

  const zip = new JSZip();
  addDirectoryToZip(zip, portableSourceDir, 'Multitool-Studio');
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
