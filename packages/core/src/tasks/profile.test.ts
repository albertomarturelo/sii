import { describe, it, expect } from 'vitest';
import {
  FakePortalDriver,
  FixedClock,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import type { Runtime } from '../seams/index.js';
import {
  AbortedError,
  NetworkError,
  NotAuthenticatedError,
  ProfileError,
  SessionExpiredError,
} from '../errors/index.js';
import type { FormRequest } from '../seams/index.js';
import { initOperateState, setOperatingRut } from '../identity/index.js';
import { writeSession } from '../auth/index.js';
import { profile } from './profile.js';

// Synthetic data (no SII, no real PII): persona 20.000.042-0, empresa 77.777.777-7.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';

const BODY = JSON.stringify({
  codigoError: 0,
  descripcionError: 'OK',
  contribuyente: { rut: '20000042', dv: '0', glosaActividad: 'GLOSA SINTETICA' },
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
  direcciones: [
    {
      codigo: '00000012',
      tipoDomicilioCodigo: '1',
      tipoDomicilioDescripcion: 'DOMICILIO',
      calle: 'CALLE FALSA',
      numero: '123',
      comunaCodigo: '99001',
      comunaDescripcion: 'COMUNA SINTETICA',
      regionCodigo: '99',
      regionDescripcion: 'REGION SINTETICA',
      fechaModiRegistro: '2026-03-26 00:00:00.0',
    },
  ],
});

const HISTORICO = JSON.stringify({
  numRegistros: 1,
  listHistoricoGiros: [
    {
      tacnCodigo: '999903',
      tacnDesc: 'TERMINADA SINTETICA',
      categoriaTributaria: '1',
      afectaIva: 'N',
      fechaInicio: '2018-03-01 00:00:00.0',
      fechaTermino: '2021-12-31 00:00:00.0',
    },
  ],
});

/** Answers by `opc`, as the CGI does; `opc21` overrides the ended-activities answer. */
function makeRuntime(forms: string[] = [], opc21: () => string = () => HISTORICO): Runtime {
  return {
    clock: new FixedClock(new Date(2026, 11, 10, 12)),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    portal: new FakePortalDriver({
      restoreSession: {
        cookies: { TOKEN: 't' },
        requestForm: (url: string, options?: FormRequest) => {
          forms.push(url);
          return options?.form?.['opc'] === '21' ? opc21() : BODY;
        },
      },
    }),
  };
}

async function seed(rt: Runtime): Promise<void> {
  await writeSession(rt.store, { rut: SELF, cookies: ['c'], savedAt: '2026-12-10T12:00:00Z' });
  await initOperateState(rt.store, {
    selfRut: SELF,
    accountType: 'persona',
    operable: [
      { rut: SELF, razonSocial: 'Persona Sintética', isSelf: true },
      { rut: EMPRESA, razonSocial: 'Empresa Sintética SpA', isSelf: false },
    ],
  });
}

const entries = (rt: Runtime) => (rt.audit as RecordingAuditSink).entries;

describe('profile (ADR-038; fakes, synthetic data, no SII)', () => {
  it("returns the session principal's addresses", async () => {
    const rt = makeRuntime();
    await seed(rt);
    const r = await profile(rt);
    expect(r.rut).toBe(SELF);
    expect(r.direcciones).toHaveLength(1);
    expect(r.direcciones[0]).toMatchObject({ calle: 'CALLE FALSA', desde: '2026-03-26' });
    expect(r.actividades).toEqual({
      glosa: 'GLOSA SINTETICA',
      vigentes: [expect.objectContaining({ codigo: '999901', fechaInicio: '2026-04-01' })],
      terminadas: [
        expect.objectContaining({
          codigo: '999903',
          afectaIva: false,
          fechaTermino: '2021-12-31',
        }),
      ],
    });
  });

  it('makes two paced SII calls: opc=112, then opc=21', async () => {
    const forms: string[] = [];
    const rt = makeRuntime(forms);
    await seed(rt);
    await profile(rt);
    expect(forms).toHaveLength(2);
    expect((rt.clock as FixedClock).slept).toHaveLength(1);
    expect((rt.clock as FixedClock).slept[0]).toBeGreaterThan(0);
  });

  it('a failed opc=21 leaves terminadas unknown (null + why), never « none »', async () => {
    for (const fail of [
      () => '<html>caído</html>',
      () => {
        throw new NetworkError('sin red (sintético)', { host: 'h', causa: 'ECONNRESET' });
      },
    ]) {
      const rt = makeRuntime([], fail);
      await seed(rt);
      const r = await profile(rt);
      expect(r.actividades.terminadas).toBeNull();
      expect(r.actividades.errorTerminadas).toBeTruthy();
      expect(r.actividades.vigentes).toHaveLength(1);
      expect(entries(rt)[0]).toMatchObject({ result: 'ok', incompleto: true });
    }
  });

  it('signal: an already-aborted one throws before contacting SII (ADR-031)', async () => {
    const forms: string[] = [];
    const rt = makeRuntime(forms);
    await seed(rt);
    const ac = new AbortController();
    ac.abort(new Error('plazo (sintético)'));
    await expect(profile(rt, { signal: ac.signal })).rejects.toBeInstanceOf(AbortedError);
    expect(forms).toEqual([]);
    expect(entries(rt)).toEqual([
      expect.objectContaining({ action: 'profile', result: 'aborted', llamadas: 0 }),
    ]);
  });

  it('signal: a cut between the two calls throws, never a partial profile', async () => {
    const ac = new AbortController();
    const forms: string[] = [];
    const rt = makeRuntime(forms);
    await seed(rt);
    // Abort while the first call is answered: the pause and opc=21 must not happen.
    const clock = rt.clock as FixedClock;
    const origPush = forms.push.bind(forms);
    forms.push = (...u: string[]) => {
      if (forms.length === 0) ac.abort();
      return origPush(...u);
    };
    await expect(profile(rt, { signal: ac.signal })).rejects.toBeInstanceOf(AbortedError);
    expect(forms).toHaveLength(1);
    expect(clock.slept).toEqual([]);
    expect(entries(rt)[0]).toMatchObject({ result: 'aborted', llamadas: 1 });
  });

  it('a dead session on opc=21 aborts the whole read', async () => {
    const rt = makeRuntime([], () => '{"codigoResp":-2,"glosaRespuesta":"Error: Autenticacion"}');
    await seed(rt);
    await expect(profile(rt)).rejects.toBeInstanceOf(SessionExpiredError);
    expect(entries(rt)).toEqual([expect.objectContaining({ action: 'profile', result: 'failed' })]);
  });

  it('audits the read with counts only — never an address', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await profile(rt);
    const [e] = entries(rt);
    expect(e).toMatchObject({ action: 'profile', result: 'ok', rut: SELF, count: 1 });
    const line = JSON.stringify(e);
    for (const leak of ['CALLE FALSA', '99001', 'COMUNA', '00000012', '999901', 'SINTETICA']) {
      expect(line).not.toContain(leak);
    }
  });

  it('refuses a representing pointer before contacting SII (session-keyed)', async () => {
    const forms: string[] = [];
    const rt = makeRuntime(forms);
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA);
    await expect(profile(rt)).rejects.toBeInstanceOf(ProfileError);
    expect(forms).toEqual([]);
  });

  it('requires a session (NotAuthenticated) and audits the failure', async () => {
    const rt = makeRuntime();
    await expect(profile(rt)).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(entries(rt)).toEqual([expect.objectContaining({ action: 'profile', result: 'failed' })]);
  });
});
