import { describe, it, expect } from 'vitest';
import {
  FakePortalDriver,
  FixedClock,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import type { Runtime } from '../seams/index.js';
import { NotAuthenticatedError, ProfileError } from '../errors/index.js';
import { initOperateState, setOperatingRut } from '../identity/index.js';
import { writeSession } from '../auth/index.js';
import { profile } from './profile.js';

// Synthetic data (no SII, no real PII): persona 20.000.042-0, empresa 77.777.777-7.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';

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
      comunaCodigo: '99001',
      comunaDescripcion: 'COMUNA SINTETICA',
      regionCodigo: '99',
      regionDescripcion: 'REGION SINTETICA',
      fechaModiRegistro: '2026-03-26 00:00:00.0',
    },
  ],
});

function makeRuntime(forms: string[] = []): Runtime {
  return {
    clock: new FixedClock(new Date(2026, 11, 10, 12)),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    portal: new FakePortalDriver({
      restoreSession: {
        cookies: { TOKEN: 't' },
        requestForm: (url) => {
          forms.push(url);
          return BODY;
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
  });

  it('audits the read with counts only — never an address', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await profile(rt);
    const [e] = entries(rt);
    expect(e).toMatchObject({ action: 'profile', result: 'ok', rut: SELF, count: 1 });
    const line = JSON.stringify(e);
    for (const leak of ['CALLE FALSA', '99001', 'COMUNA', '00000012']) {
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
