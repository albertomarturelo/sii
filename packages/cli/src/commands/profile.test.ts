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
  actEcos: [
    {
      codigoError: 0,
      codigo: '999901',
      descripcion: 'ACTIVIDAD SINTETICA',
      categoriaTributaria: '1',
      afectoIva: 'S',
      fechaInicio: '01-04-2026',
    },
  ],
  socios: [{ rut: '33333333', nombres: 'SOCIO SINTETICO' }],
});
// `opc=21`: renderer shape (`call_giros_out`), invented values.
const HISTORICO = JSON.stringify({
  numRegistros: 1,
  listHistoricoGiros: [
    {
      tacnCodigo: '999903',
      tacnDesc: 'TERMINADA SINTETICA',
      categoriaTributaria: '2',
      afectaIva: 'N',
      fechaInicio: '2018-03-01 00:00:00.0',
      fechaTermino: '2021-12-31 00:00:00.0',
    },
  ],
});

describe('sii profile command (fake runtime, no SII)', () => {
  function makeRuntime(body = BODY, historico = HISTORICO): Runtime {
    return {
      clock: new testing.FixedClock(new Date('2026-12-10T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          requestForm: (url, options) =>
            url !== HOSTS.miSiiCarta ? '' : options?.form?.['opc'] === '21' ? historico : body,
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
    expect(json.actividades.vigentes[0].codigo).toBe('999901');
    expect(json.actividades.terminadas[0].fechaTermino).toBe('2021-12-31');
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
    expect(out).toContain('999901  ACTIVIDAD SINTETICA  categoría 1  IVA sí  desde 2026-04-01');
    expect(out).toContain(
      '999903  TERMINADA SINTETICA  categoría 2  IVA no  desde 2018-03-01 hasta 2021-12-31',
    );
  });

  it('profile --human says when the ended activities could not be read', async () => {
    const rt = makeRuntime(BODY, '<html>caído</html>');
    await seed(rt);
    const out = await run(rt, 'profile', '--human');
    expect(out).toContain('Actividades terminadas');
    expect(out).toContain('No se pudieron leer: Scraper roto');
  });

  it('profile --human says « No registra información » with no address', async () => {
    const rt = makeRuntime(
      JSON.stringify({ codigoError: 0, contribuyente: {}, direcciones: [] }),
      JSON.stringify({ numRegistros: 0, listHistoricoGiros: [] }),
    );
    await seed(rt);
    expect(await run(rt, 'profile', '--human')).toContain('No registra información.');
  });

  it('requires a session (NotAuthenticated)', async () => {
    await expect(run(makeRuntime(), 'profile')).rejects.toBeInstanceOf(NotAuthenticatedError);
  });
});
