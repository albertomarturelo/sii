import { describe, it, expect } from 'vitest';
import { HOSTS, testing, type Runtime } from '@albertomarturelo/sii-core';
import { MATERIAS_OK, PETICIONES_OK, connect, datos, toolText } from '../test-helpers.js';

describe('@albertomarturelo/sii-mcp peticiones tools (in-memory client, fake runtime, no SII)', () => {
  it('peticiones_list and peticiones_materias return curated JSON (read-only)', async () => {
    const runtime: Runtime = {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          requestText: (url) => (url.endsWith('/peticion') ? PETICIONES_OK : MATERIAS_OK),
          cookies: { TOKEN: 't' },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({ name: 'peticiones_list', arguments: {} });
    const parsed = JSON.parse(toolText(res)) as {
      peticiones: {
        numero: number;
        folio: string | null;
        estadoActual: string;
        timeline: { mensaje: string | null }[];
      }[];
    };
    expect(parsed.peticiones).toHaveLength(1);
    expect(parsed.peticiones[0]?.numero).toBe(900123);
    expect(parsed.peticiones[0]?.folio).toBe('77312345678');
    expect(parsed.peticiones[0]?.estadoActual).toBe('Peticion en espera de Antecedentes');
    expect(parsed.peticiones[0]?.timeline[0]?.mensaje).toBe('Falta adjuntar documento sintético.');

    const materias = await client.callTool({ name: 'peticiones_materias', arguments: {} });
    expect(JSON.parse(toolText(materias))).toEqual({
      materias: [
        { codigo: 901, glosa: 'Materia sintética A' },
        { codigo: 902, glosa: 'Materia sintética B: con detalle' },
      ],
    });

    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === 'peticiones_materias')?.annotations?.readOnlyHint).toBe(
      true,
    );
    expect(tools.find((t) => t.name === 'peticiones_list')?.annotations?.readOnlyHint).toBe(true);
  });
});
