import { describe, it, expect } from 'vitest';
import { HOSTS, testing, type Runtime } from '@albertomarturelo/sii-core';
import { connect, datos, toolText } from '../test-helpers.js';

// Synthetic Mi SII opc=112 body (no SII, no PII): one invented address, the owner's RUT and a
// representante that must not reach the model.
const BODY = JSON.stringify({
  codigoError: 0,
  contribuyente: { rut: '20000042', dv: '0' },
  direcciones: [
    {
      codigo: '00000012',
      tipoDomicilioCodigo: '1',
      tipoDomicilioDescripcion: 'DOMICILIO',
      calle: 'CALLE FALSA',
      comunaDescripcion: 'COMUNA SINTETICA',
      rutPropietario: '44444444',
      telefono: '22223333',
      fechaModiRegistro: '2026-03-26 00:00:00.0',
    },
  ],
  actEcos: [
    { codigoError: 0, codigo: '999901', descripcion: 'ACTIVIDAD SINTETICA', afectoIva: 'S' },
  ],
  representantes: [{ rut: '22222222', nombres: 'REPRESENTANTE SINTETICO' }],
});

describe('@albertomarturelo/sii-mcp profile tool (in-memory client, fake runtime, no SII)', () => {
  it('profile returns the curated addresses as JSON (read-only, PII declared)', async () => {
    const runtime: Runtime = {
      clock: new testing.FixedClock(new Date('2026-12-10T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          requestForm: (url, options) =>
            url !== HOSTS.miSiiCarta
              ? ''
              : options?.form?.['opc'] === '21'
                ? JSON.stringify({ numRegistros: 0, listHistoricoGiros: null })
                : BODY,
          cookies: { TOKEN: 't' },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({ name: 'profile', arguments: {} });
    const text = toolText(res);
    const parsed = JSON.parse(text) as {
      direcciones: { codigo: string; calle: string; desde: string }[];
      actividades: { vigentes: { codigo: string; afectaIva: boolean }[]; terminadas: unknown[] };
    };
    expect(parsed.actividades.vigentes).toEqual([
      expect.objectContaining({ codigo: '999901', afectaIva: true }),
    ]);
    expect(parsed.actividades.terminadas).toEqual([]);
    expect(parsed.direcciones).toEqual([
      expect.objectContaining({ codigo: '00000012', calle: 'CALLE FALSA', desde: '2026-03-26' }),
    ]);
    for (const leak of ['44444444', '22223333', 'REPRESENTANTE SINTETICO']) {
      expect(text).not.toContain(leak);
    }

    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'profile');
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.description).toMatch(/^Session-keyed/);
    expect(tool?.description).toContain('dato personal');
  });
});
