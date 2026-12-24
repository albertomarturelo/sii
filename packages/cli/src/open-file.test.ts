import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GRACE_MS, viewerOpener, type SpawnViewer } from './open-file.js';

// No viewer is ever launched: the child process is an emitter the test drives.
function fakeViewer() {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  const launch = vi.fn<SpawnViewer>(() => child);
  return { child, launch };
}

afterEach(() => vi.useRealTimers());

describe('viewerOpener (ADR-040)', () => {
  it.each([
    ['darwin', 'open'],
    ['linux', 'xdg-open'],
  ] as const)('%s runs %s with the path as one argument, no shell', async (platform, command) => {
    const { child, launch } = fakeViewer();
    const opened = viewerOpener(platform, launch)('/tmp/a b; $(x).pdf');
    child.emit('exit', 0);
    await expect(opened).resolves.toBeUndefined();
    expect(launch).toHaveBeenCalledTimes(1);
    const [cmd, args, options] = launch.mock.calls[0]!;
    expect([cmd, args]).toEqual([command, ['/tmp/a b; $(x).pdf']]);
    expect(options.shell).toBeUndefined();
  });

  it('rejects when the viewer exits with an error', async () => {
    const { child, launch } = fakeViewer();
    const opened = viewerOpener('linux', launch)('/tmp/x.pdf');
    child.emit('exit', 4);
    await expect(opened).rejects.toThrow('xdg-open terminó con código 4');
  });

  it('rejects when the command does not exist', async () => {
    const { child, launch } = fakeViewer();
    const opened = viewerOpener('linux', launch)('/tmp/x.pdf');
    child.emit('error', new Error('ENOENT'));
    await expect(opened).rejects.toThrow('no se pudo ejecutar xdg-open');
  });

  it('refuses an unsupported platform without launching anything', async () => {
    const { launch } = fakeViewer();
    await expect(viewerOpener('win32', launch)('/tmp/x.pdf')).rejects.toThrow('win32');
    expect(launch).not.toHaveBeenCalled();
  });

  it('a viewer still running after the grace period counts as open, and is let go', async () => {
    vi.useFakeTimers();
    const { child, launch } = fakeViewer();
    const opened = viewerOpener('linux', launch)('/tmp/x.pdf');
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    await expect(opened).resolves.toBeUndefined();
    expect(child.unref).toHaveBeenCalledTimes(1);
  });
});
