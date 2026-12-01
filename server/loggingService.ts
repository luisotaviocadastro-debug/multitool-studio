import fs from 'node:fs';
import { ensureAppDirectories } from './paths.ts';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  module: string;
  message: string;
}

const MAX_MEMORY_LOGS = 250;
const recentLogs: LogEntry[] = [];

export function logEvent(level: LogLevel, module: string, message: string): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    module,
    message,
  };

  recentLogs.unshift(entry);
  if (recentLogs.length > MAX_MEMORY_LOGS) {
    recentLogs.length = MAX_MEMORY_LOGS;
  }

  try {
    const { logFilePath } = ensureAppDirectories();
    const line = `[${entry.timestamp}] [${entry.level}] [${entry.module}] ${entry.message}\n`;
    fs.appendFileSync(logFilePath, line, 'utf8');
  } catch {
    // Ignore file logging failure to prevent cascading crashes
  }
}

export function getRecentLogs(limit = 100): LogEntry[] {
  if (recentLogs.length === 0) {
    try {
      const { logFilePath } = ensureAppDirectories();
      if (fs.existsSync(logFilePath)) {
        const raw = fs.readFileSync(logFilePath, 'utf8');
        const lines = raw.trim().split('\n').slice(-limit).reverse();
        for (const line of lines) {
          const match = line.match(/^\[(.*?)\] \[(INFO|WARN|ERROR)\] \[(.*?)\] (.*)$/);
          if (match) {
            recentLogs.push({
              timestamp: match[1],
              level: match[2] as LogLevel,
              module: match[3],
              message: match[4],
            });
          }
        }
      }
    } catch {
      // Ignore read errors
    }
  }
  return recentLogs.slice(0, limit);
}

export function clearLogs(): void {
  recentLogs.length = 0;
  try {
    const { logFilePath } = ensureAppDirectories();
    fs.writeFileSync(logFilePath, '', 'utf8');
  } catch {
    // Ignore
  }
}
