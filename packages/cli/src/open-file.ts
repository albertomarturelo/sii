// Opens a saved file in the system's viewer (`erut pdf --open`, ADR-040): `open` on macOS,
// `xdg-open` on Linux. The path travels as an argument, never through a shell. Injectable, so tests
// never launch a viewer; the MCP server has no such thing.
import { spawn, type SpawnOptions } from 'node:child_process';
import { resolve as absolute } from 'node:path';

/** Resolves once the viewer took the file; rejects with a readable reason. */
export type FileOpener = (path: string) => Promise<void>;

/** What the opener uses of a child process. */
export interface ViewerProcess {
  once(event: 'error', listener: () => void): unknown;
  once(event: 'exit', listener: (code: number | null) => void): unknown;
  unref(): void;
}
export type SpawnViewer = (command: string, args: string[], options: SpawnOptions) => ViewerProcess;

/** `xdg-open` may stay alive as long as the viewer does: still running by now means it worked. */
export const GRACE_MS = 3000;

const COMMANDS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'open', linux: 'xdg-open' };

export function viewerOpener(
  platform: NodeJS.Platform = process.platform,
  launch: SpawnViewer = spawn,
): FileOpener {
  return (path) => {
    const command = COMMANDS[platform];
    if (command === undefined) {
      return Promise.reject(new Error(`--open no está disponible en ${platform}`));
    }
    return new Promise((resolve, reject) => {
      const child = launch(command, [absolute(path)], { stdio: 'ignore', detached: true });
      const timer = setTimeout(() => {
        child.unref();
        resolve();
      }, GRACE_MS);
      child.once('error', () => {
        clearTimeout(timer);
        reject(new Error(`no se pudo ejecutar ${command}`));
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`${command} terminó con código ${code ?? 'desconocido'}`));
      });
    });
  };
}

export const openInViewer: FileOpener = viewerOpener();
