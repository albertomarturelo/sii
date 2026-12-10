import { describe, it, expect } from 'vitest';
import { HOSTS, NotAuthenticatedError, testing, type Runtime } from '@albertomarturelo/sii-core';
import { datos, run, runJson, seed } from '../test-helpers.js';

// Synthetic Mi SII opc=112 body (no SII, no PII): one invented address and a third party that
// must not reach the output.
const BODY = JSON.stringify({
  codigoError: 0,
  descripcionError: 'OK',
  contribuyente: { rut: '20000042', dv: '0' },
  direcciones: [
    {
      codigo: '00000012',
      tipoDomicilioCodigo: '1',
      tipoDomicilioDescripcion: 'DOMICILIO',
      calle: 'CALLE FALSA',
      numero: '123',
      departamento: '45',
      comunaCodigo: '99001',
      comunaDescripcion: 'COMUNA SINTETICA',
      regionCodigo: '99',
      regionDescripcion: 'REGION SINTETICA',
      rutPropietario: '44444444',
      fechaModiRegistro: '2026-03-26 00:00:00.0',
    },
  ],
  socios: [{ rut: '33333333', nombres: 'SOCIO SINTETICO' }],
});

describe('sii profile command (fake runtime, no SII)', () => {
  function makeRuntime(body = BODY): Runtime {
    return {
      clock: new testing.FixedClock(new Date('2026-12-10T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          requestForm: (url) => (url === HOSTS.miSiiCarta ? body : ''),
          cookies: { TOKEN: 't' },
        },
      }),
    };
  }

  it('profile emits JSON by default (pipeable), curated', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const json = await runJson(rt, 'profile');
    expect(json.direcciones).toHaveLength(1);
    expect(json.direcciones[0].tipo).toEqual({ codigo: '1', descripcion: 'DOMICILIO' });
    expect(json.direcciones[0].desde).toBe('2026-03-26');
    const text = JSON.stringify(json);
    expect(text).not.toContain('44444444');
    expect(text).not.toContain('SOCIO SINTETICO');
  });

  it('profile --human prints each address on one line', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const out = await run(rt, 'profile', '--human');
    expect(out).toContain(
      '#00000012  DOMICILIO  CALLE FALSA, #123, Depto. 45, COMUNA SINTETICA, REGION SINTETICA' +
        '  desde 2026-03-26',
    );
  });

  it('profile --human says « No registra información » with no address', async () => {
    const rt = makeRuntime(JSON.stringify({ codigoError: 0, contribuyente: {}, direcciones: [] }));
    await seed(rt);
    expect(await run(rt, 'profile', '--human')).toContain('No registra información.');
  });

  it('requires a session (NotAuthenticated)', async () => {
    await expect(run(makeRuntime(), 'profile')).rejects.toBeInstanceOf(NotAuthenticatedError);
  });
});
