// Opens a saved file in the system's viewer (`erut pdf --open`, ADR-040): `open` on macOS,
// `xdg-open` on Linux. The path travels as an argument, never through a shell. Injectable, so tests
// never launch a viewer; the MCP server has no such thing.
import { spawn } from 'node:child_process';
import { resolve as absolute } from 'node:path';

/** Resolves once the viewer took the file; rejects with a readable reason. */
export type FileOpener = (path: string) => Promise<void>;

/** `xdg-open` may stay alive as long as the viewer does: still running by now means it worked. */
const GRACE_MS = 3000;

const COMMANDS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'open', linux: 'xdg-open' };

export const openInViewer: FileOpener = (path) => {
  const command = COMMANDS[process.platform];
  if (command === undefined) {
    return Promise.reject(new Error(`--open no está disponible en ${process.platform}`));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(command, [absolute(path)], { stdio: 'ignore', detached: true });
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
