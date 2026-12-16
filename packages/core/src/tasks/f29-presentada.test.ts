import { describe, expect, it } from 'vitest';
import {
  FakePortalDriver,
  FixedClock,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import { writeSession } from '../auth/index.js';
import {
  F29Error,
  F29RechazoError,
  NotAuthenticatedError,
  SessionExpiredError,
  ValidationError,
} from '../errors/index.js';
import { initOperateState, setOperatingRut } from '../identity/index.js';
import type { F29Estado } from '../portal/f29.js';
import type { F29PresentadaLectura } from '../portal/f29-presentada.js';
import type { Runtime } from '../seams/index.js';
import { type F29PresentadaFuentes, f29PresentadaCon } from './f29.js';

// Synthetic data only: persona 20.000.042-0, empresa 77.777.777-7, made-up folios and montos.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';
const VIGENTE = 9000000002;
const RECHAZADA = 9000000001;

const estado = (rows: { estadoId: number; estado: string; folio: number }[]): F29Estado => ({
  rut: SELF,
  periodo: '2026-01',
  tieneDeclaracion: rows.length > 0,
  declaraciones: rows.map((r) => ({
    ...r,
    fecha: '20/02/2026',
    total: 12345,
    enNegocio: false,
    codigo: 1,
  })),
});
const DOS = estado([
  { estadoId: 70, estado: 'Rechazada por pago inconcluso', folio: RECHAZADA },
  { estadoId: 1, estado: 'Vigente', folio: VIGENTE },
]);
const lectura = (
  folio: number,
  over: Partial<F29PresentadaLectura> = {},
): F29PresentadaLectura => ({
  folio,
  estado: folio === VIGENTE ? 'Vigente' : 'Rechazada por pago inconcluso',
  fechaPresentacion: '20/02/2026',
  corrigeFolio: null,
  total: 12345,
  codigos: [
    { codigo: '538', valor: 31000 },
    { codigo: '537', valor: 7655 },
    { codigo: '77', valor: 300 },
    { codigo: '91', valor: 12345 },
    { codigo: '4242', valor: 1 },
  ],
  ...over,
});

function fuentes(over: Partial<F29PresentadaFuentes> = {}): {
  f: F29PresentadaFuentes;
  leidos: number[];
  pasos: string[];
} {
  const leidos: number[] = [];
  const pasos: string[] = [];
  return {
    leidos,
    pasos,
    f: {
      estado: (...a) => {
        pasos.push('estado');
        return over.estado ? over.estado(...a) : Promise.resolve(DOS);
      },
      leer: (s, folio, p) => {
        pasos.push('leer');
        leidos.push(folio);
        return over.leer ? over.leer(s, folio, p) : Promise.resolve(lectura(folio));
      },
    },
  };
}

function makeRuntime(): Runtime {
  return {
    clock: new FixedClock(new Date('2026-12-16T12:00:00Z')),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    portal: new FakePortalDriver({ restoreSession: { cookies: { TOKEN: 't' } } }),
  };
}
async function seed(rt: Runtime): Promise<void> {
  await writeSession(rt.store, { rut: SELF, cookies: ['c'], savedAt: '2026-12-16T12:00:00Z' });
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

describe('f29Presentada (fakes, no SII)', () => {
  it('reads the vigente folio by default, labeled and grouped, and lists the período folios', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const { f, leidos, pasos } = fuentes();
    const r = await f29PresentadaCon(f)(rt, { periodo: '202601' });
    expect(leidos).toEqual([VIGENTE]);
    expect(pasos).toEqual(['estado', 'leer']);
    expect((rt.clock as FixedClock).slept).toHaveLength(1); // paced between SDI and GWT
    expect(r).toMatchObject({
      rut: SELF,
      periodo: '2026-01',
      fuente: 'presentada',
      tieneDeclaracion: true,
      folio: VIGENTE,
      estado: 'Vigente',
      fechaPresentacion: '20/02/2026',
      corrigeFolio: null,
      total: 12345,
      folios: [
        { folio: RECHAZADA, estado: 'Rechazada por pago inconcluso' },
        { folio: VIGENTE, estado: 'Vigente' },
      ],
    });
    expect(r.grupos.debitos.map((l) => l.codigo)).toEqual(['538']);
    expect(r.grupos.creditos.map((l) => l.codigo)).toEqual(['537']);
    expect(r.grupos.totales.map((l) => l.codigo)).toEqual(['91']);
    expect(r.grupos.otros.map((l) => l.codigo)).toEqual(expect.arrayContaining(['4242']));
    expect(r.grupos.debitos[0]).toMatchObject({ glosa: expect.any(String), valor: 31000 });
  });

  it('reads another folio of the período by its own folio', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const { f, leidos } = fuentes();
    const r = await f29PresentadaCon(f)(rt, { periodo: '2026-01', folio: RECHAZADA });
    expect(leidos).toEqual([RECHAZADA]);
    expect(r.estado).toBe('Rechazada por pago inconcluso');
  });

  it('carries the folio a modificatoria corrects', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const { f } = fuentes({
      leer: (_s, folio) => Promise.resolve(lectura(folio, { corrigeFolio: RECHAZADA })),
    });
    const r = await f29PresentadaCon(f)(rt, { periodo: '2026-01' });
    expect(r.corrigeFolio).toBe(RECHAZADA);
  });

  it('nothing filed is a clean empty result, without the GWT call', async () => {
    const rt = makeRuntime();
    await seed(rt);
    // A saved borrador carries folio 0: it is not a filed declaración.
    const { f, pasos } = fuentes({
      estado: () => Promise.resolve(estado([{ estadoId: 10, estado: 'Guardada', folio: 0 }])),
    });
    const r = await f29PresentadaCon(f)(rt, { periodo: '2026-01' });
    expect(pasos).toEqual(['estado']);
    expect(r).toMatchObject({ tieneDeclaracion: false, folio: null, total: null, folios: [] });
    expect(Object.values(r.grupos).flat()).toEqual([]);
  });

  it('refuses a folio outside the período, and a período with no vigente, before the GWT call', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const ajeno = fuentes();
    await expect(
      f29PresentadaCon(ajeno.f)(rt, { periodo: '2026-01', folio: 123 }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(ajeno.pasos).toEqual(['estado']);

    const soloRechazada = fuentes({
      estado: () =>
        Promise.resolve(
          estado([{ estadoId: 70, estado: 'Rechazada por pago inconcluso', folio: RECHAZADA }]),
        ),
    });
    const err = await f29PresentadaCon(soloRechazada.f)(rt, { periodo: '2026-01' }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as Error).message).toContain(String(RECHAZADA));
    expect(soloRechazada.pasos).toEqual(['estado']);

    const vacio = fuentes({ estado: () => Promise.resolve(estado([])) });
    await expect(
      f29PresentadaCon(vacio.f)(rt, { periodo: '2026-01', folio: VIGENTE }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('validates período and folio locally, before any session', async () => {
    const rt = makeRuntime(); // no session seeded
    const { f, pasos } = fuentes();
    await expect(f29PresentadaCon(f)(rt, { periodo: '2026-13' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    for (const folio of [0, -1, 1.5]) {
      await expect(f29PresentadaCon(f)(rt, { periodo: '2026-01', folio })).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    expect(pasos).toEqual([]);
  });

  it('is session-keyed: a representing pointer is refused up front', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA);
    const { f, pasos } = fuentes();
    await expect(f29PresentadaCon(f)(rt, { periodo: '2026-01' })).rejects.toBeInstanceOf(F29Error);
    expect(pasos).toEqual([]);
  });

  it('needs a session; a dead one and a SII refusal propagate as they are', async () => {
    const sinSesion = makeRuntime();
    await expect(
      f29PresentadaCon(fuentes().f)(sinSesion, { periodo: '2026-01' }),
    ).rejects.toBeInstanceOf(NotAuthenticatedError);

    const rt = makeRuntime();
    await seed(rt);
    const muerta = fuentes({ leer: () => Promise.reject(new SessionExpiredError()) });
    await expect(f29PresentadaCon(muerta.f)(rt, { periodo: '2026-01' })).rejects.toBeInstanceOf(
      SessionExpiredError,
    );
    const rechazo = fuentes({ leer: () => Promise.reject(new F29RechazoError('Mensaje de SII')) });
    await expect(f29PresentadaCon(rechazo.f)(rt, { periodo: '2026-01' })).rejects.toThrow(
      'Mensaje de SII',
    );
  });

  it('audits a receipt with the count only, never a value', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await f29PresentadaCon(fuentes().f)(rt, { periodo: '2026-01' });
    const ok = entries(rt).at(-1)!;
    expect(ok).toMatchObject({
      action: 'f29_presentada',
      result: 'ok',
      period: '202601',
      count: 5,
    });
    const line = JSON.stringify(ok);
    for (const v of ['12345', '31000', String(VIGENTE)]) expect(line).not.toContain(v);

    await f29PresentadaCon(fuentes({ leer: () => Promise.reject(new SessionExpiredError()) }).f)(
      rt,
      { periodo: '2026-01' },
    ).catch(() => undefined);
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f29_presentada', result: 'failed' });
  });
});
