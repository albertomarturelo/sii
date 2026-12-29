import { describe, it, expect } from 'vitest';
import {
  FakePortalDriver,
  FixedClock,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import type { Runtime } from '../seams/index.js';
import {
  NotAuthenticatedError,
  SessionExpiredError,
  ValidationError,
  classifyError,
} from '../errors/index.js';
import { initOperateState } from '../identity/index.js';
import { writeSession } from '../auth/index.js';
import { peticionesList, peticionesMaterias } from './peticiones.js';
import { encodeMateriasOk, encodeOk } from '../portal/__fixtures__/gwt-encode.js';

// Synthetic data (no SII, no real PII): persona 20.000.042-0, empresa 77.777.777-7.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';

const OK = encodeOk([
  {
    numero: 42,
    materiaGlosa: 'Materia sintética',
    estados: [
      {
        glosa: 'Peticion en espera de Antecedentes',
        fechaMs: new Date('2026-02-01T12:00:00Z').getTime(),
        nota: 'Falta un documento sintético.',
      },
    ],
  },
]);

// SISPAD's answer to a dead jar (observed 2026-11-18 on /peticion, 2026-12-28 on /materia): 200 +
// //EX naming the login page.
const WALL =
  '//EX[2,1,["cl.sii.sdi.core.web.aa.gwt.shared.SdiSerializableServiceException/1234567890",' +
  '"302|https://zeus.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html?https://www3.sii.cl:443/sispadinternet/index.html"],0,5]';

const MATERIAS = encodeMateriasOk([
  { codigo: 901, glosa: 'Materia sintética A' },
  { codigo: 902, glosa: 'Materia sintética B' },
]);

function makeRuntime(): Runtime {
  return {
    clock: new FixedClock(new Date('2026-06-27T12:00:00Z')),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    portal: new FakePortalDriver({
      restoreSession: {
        requestText: (url) =>
          url.endsWith('/peticion') ? OK : url.endsWith('/materia') ? MATERIAS : '',
        cookies: { TOKEN: 't' },
      },
    }),
  };
}

async function seed(runtime: Runtime): Promise<void> {
  await writeSession(runtime.store, { rut: SELF, cookies: ['c'], savedAt: '2026-06-27T12:00:00Z' });
  await initOperateState(runtime.store, {
    selfRut: SELF,
    accountType: 'persona',
    operable: [
      { rut: SELF, razonSocial: 'Juan Pérez', isSelf: true },
      { rut: EMPRESA, razonSocial: 'Mi Empresa SpA', isSelf: false },
    ],
  });
}

const entries = (rt: Runtime) => (rt.audit as RecordingAuditSink).entries;

describe('peticiones task (fakes, no SII)', () => {
  it('acquires a session, reads as self, returns curated petitions', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const res = await peticionesList(rt);
    expect(res.rut).toBe(SELF);
    expect(res.peticiones).toHaveLength(1);
    expect(res.peticiones[0]!.estadoActual).toBe('Peticion en espera de Antecedentes');
  });

  it('audits the read with rut + count ONLY — never petition contents (PII)', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await peticionesList(rt);
    const e = entries(rt).find((x) => x.action === 'peticiones_list' && x.result === 'ok')!;
    expect(e).toMatchObject({ rut: SELF, count: 1 });
    // no materia / estado / mensaje / razonSocial anywhere in the audit line
    const blob = JSON.stringify(e);
    expect(blob).not.toContain('Materia sintética');
    expect(blob).not.toContain('espera de Antecedentes');
    expect(blob).not.toContain('documento');
  });

  it('is body-RUT: --rut reaches a represented empresa and records rutAuth', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const res = await peticionesList(rt, { rut: EMPRESA });
    expect(res.rut).toBe(EMPRESA);
    const e = entries(rt).find((x) => x.result === 'ok')!;
    expect(e).toMatchObject({ rut: EMPRESA, rutAuth: SELF });
  });

  it('rejects a --rut outside the operable set (ValidationError)', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await expect(peticionesList(rt, { rut: '11111111-1' })).rejects.toThrow(ValidationError);
  });

  it('raises NotAuthenticated when there is no session', async () => {
    const rt = makeRuntime();
    await expect(peticionesList(rt)).rejects.toThrow(NotAuthenticatedError);
  });

  it('reports a session SISPAD refuses in-band as session_expired, not a SII error (#287)', async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          requestText: (url) => (url.endsWith('/peticion') ? WALL : ''),
          cookies: { TOKEN: 't' },
        },
      }),
    };
    await seed(rt);
    const err = await peticionesList(rt).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SessionExpiredError);
    // the message every dead-session detector shares (SessionExpiredError's default)
    expect((err as Error).message).toBe('La sesión expiró. Ejecuta `sii auth login`.');
    expect(classifyError(err)).toMatchObject({ type: 'session_expired' });
    expect(entries(rt).at(-1)).toMatchObject({ action: 'peticiones_list', result: 'failed' });
  });
});

describe('peticionesMaterias task (fakes, no SII)', () => {
  it('returns the catalog and audits rut + count, under its own action', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const res = await peticionesMaterias(rt);
    expect(res.materias.map((m) => m.codigo)).toEqual([901, 902]);
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'peticiones_materias',
      result: 'ok',
      rut: SELF,
      count: 2,
    });
  });

  it('raises NotAuthenticated when there is no session', async () => {
    await expect(peticionesMaterias(makeRuntime())).rejects.toThrow(NotAuthenticatedError);
  });

  it('reports the in-band login wall as session_expired, and audits the failure', async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: { requestText: () => WALL, cookies: { TOKEN: 't' } },
      }),
    };
    await seed(rt);
    const err = await peticionesMaterias(rt).catch((e: unknown) => e);
    expect(classifyError(err)).toMatchObject({ type: 'session_expired' });
    expect(entries(rt).at(-1)).toMatchObject({ action: 'peticiones_materias', result: 'failed' });
  });
});
