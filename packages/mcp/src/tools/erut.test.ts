import { describe, expect, it } from 'vitest';
import { SessionExpiredError, testing, type Runtime } from '@albertomarturelo/sii-core';
import { connect, toolText } from '../test-helpers.js';

const runtime = (): Runtime => ({
  clock: new testing.FixedClock(new Date('2026-12-24T12:00:00Z')),
  audit: new testing.RecordingAuditSink(),
  store: new testing.InMemoryKeyValueStore(),
  files: new testing.InMemoryFileSink(),
  portal: new testing.FakePortalDriver({
    restoreSession: {
      requestText: () => {
        throw new SessionExpiredError();
      },
    },
  }),
});

describe('erut tools (in-memory client, fake runtime, no SII)', () => {
  it('declare the personal data, and offer neither a RUT nor a way to open the file', async () => {
    const client = await connect(runtime());
    const tools = (await client.listTools()).tools.filter((t) => t.name.startsWith('erut_'));
    expect(tools.map((t) => t.name).sort()).toEqual(['erut_list', 'erut_pdf']);
    expect(tools.find((t) => t.name === 'erut_list')!.description).toContain('datos personales');
    const pdf = tools.find((t) => t.name === 'erut_pdf')!;
    expect(pdf.description).toContain('nunca su contenido');
    expect(Object.keys(pdf.inputSchema.properties ?? {}).sort()).toEqual(['directorio', 'serie']);
  });

  it.each(['erut_list', 'erut_pdf'])('%s reports a dead session by its kind', async (name) => {
    const rt = runtime();
    const client = await connect(rt);
    await testing.seedSession(rt);
    const res = await client.callTool({ name, arguments: {} });
    expect(JSON.parse(toolText(res))).toMatchObject({ type: 'session_expired' });
  });
});
