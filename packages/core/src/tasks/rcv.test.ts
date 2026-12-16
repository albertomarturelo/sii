import { describe, it, expect } from 'vitest';
import {
  FakePortalDriver,
  FixedClock,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import type { JsonRequest, Runtime } from '../seams/index.js';
import { NotAuthenticatedError, ValidationError } from '../errors/index.js';
import { initOperateState, setOperatingRut } from '../identity/index.js';
import { writeSession } from '../auth/index.js';
import { rcvSummary, rcvList, rcvListAll } from './rcv.js';

// Synthetic data (no SII, no real PII): persona 20.000.042-0, empresa 77.777.777-7.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';

const RESUMEN_ENV = {
  respEstado: { codRespuesta: 0 },
  totDocRes: 2,
  data: [
    { rsmnTipoDocInteger: 33, dcvNombreTipoDoc: 'Factura', rsmnTotDoc: 2, rsmnMntTotal: 119000 },
  ],
};
const DETALLE_ENV = {
  respEstado: { codRespuesta: 0 },
  data: [{ detNroDoc: 7, detRutDoc: 77777777, detDvDoc: '7', detMntTotal: 59500 }],
};

function makeRuntime(requestJson: (url: string, options?: JsonRequest) => unknown): Runtime {
  return {
    clock: new FixedClock(new Date('2026-06-27T12:00:00Z')),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    portal: new FakePortalDriver({ restoreSession: { requestJson, cookies: { TOKEN: 't' } } }),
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

describe('rcv tasks (fakes, no SII)', () => {
  it('rcvSummary acquires a session, queries as self, returns parsed rows + audits', async () => {
    const rt = makeRuntime(() => RESUMEN_ENV);
    await seed(rt);

    const res = await rcvSummary(rt, { periodo: '2026-06', side: 'COMPRA' });
    expect(res).toMatchObject({
      rut: SELF,
      periodo: '2026-06',
      side: 'COMPRA',
      totalDocumentos: 2,
    });
    expect(res.rows[0]?.codigoTipoDoc).toBe('33');

    const a = entries(rt).at(-1)!;
    expect(a).toMatchObject({
      action: 'rcv_resumen',
      result: 'ok',
      rut: SELF,
      periodo: '202606',
      side: 'COMPRA',
    });
    expect(a.rutAuth).toBeUndefined(); // operating == self → no rutAuth
  });

  it('--rut override queries the represented empresa and records rutAuth = session principal', async () => {
    const rt = makeRuntime(() => RESUMEN_ENV);
    await seed(rt);

    const res = await rcvSummary(rt, { periodo: '202606', side: 'VENTA', rut: EMPRESA });
    expect(res.rut).toBe(EMPRESA);
    expect(entries(rt).at(-1)).toMatchObject({ rut: EMPRESA, rutAuth: SELF });
  });

  it('honors the operate pointer when no --rut is given', async () => {
    const rt = makeRuntime(() => RESUMEN_ENV);
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA);

    const res = await rcvSummary(rt, { periodo: '2026-06', side: 'COMPRA' });
    expect(res.rut).toBe(EMPRESA);
  });

  it('rcvList queries the detalle for a DTE type and parses curated docs', async () => {
    const rt = makeRuntime(() => DETALLE_ENV);
    await seed(rt);

    const res = await rcvList(rt, { periodo: '2026-06', side: 'COMPRA', codigoTipoDoc: '33' });
    expect(res.codigoTipoDoc).toBe('33');
    expect(res.docs[0]).toMatchObject({ folio: 7, rutEmisor: '77777777-7', montoTotal: 59500 });
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'rcv_detalle',
      result: 'ok',
      codigoTipoDoc: '33',
    });
  });

  it('a bad period fails fast with no session opened', async () => {
    const rt = makeRuntime(() => RESUMEN_ENV);
    await seed(rt);
    await expect(rcvSummary(rt, { periodo: 'nope', side: 'COMPRA' })).rejects.toThrow();
    expect(rt.portal.restoreCalls).toBe(0);
  });

  it('no session → NotAuthenticated, with a failed audit receipt', async () => {
    const rt = makeRuntime(() => RESUMEN_ENV); // not seeded
    await expect(rcvSummary(rt, { periodo: '2026-06', side: 'COMPRA' })).rejects.toBeInstanceOf(
      NotAuthenticatedError,
    );
    expect(entries(rt).at(-1)).toMatchObject({ action: 'rcv_resumen', result: 'failed' });
  });
});

// A resumen reporting two DTE types (33 factura, 34 exenta) — the fan-out enumerates these.
const RESUMEN_MULTI = {
  respEstado: { codRespuesta: 0 },
  totDocRes: 3,
  data: [
    { rsmnTipoDocInteger: 33, dcvNombreTipoDoc: 'Factura', rsmnTotDoc: 1 },
    { rsmnTipoDocInteger: 34, dcvNombreTipoDoc: 'Factura exenta', rsmnTotDoc: 2 },
  ],
};

/** Route a fan-out: the resumen POST returns `resumen`; each detalle POST returns
 *  `detalle[codTipoDoc]` (default empty), recording the type into `calls` if provided. */
function script(
  resumen: unknown,
  detalle: Record<string, unknown>,
  calls?: string[],
): (url: string, options?: JsonRequest) => unknown {
  return (url, options) => {
    if (url.includes('getResumen')) return resumen;
    const cod = String(
      (options?.body as { data?: { codTipoDoc?: unknown } })?.data?.codTipoDoc ?? '',
    );
    calls?.push(cod);
    return detalle[cod] ?? { respEstado: { codRespuesta: 0 }, data: [] };
  };
}

const okDoc = (folio: number, total: number): unknown => ({
  respEstado: { codRespuesta: 0 },
  data: [{ detNroDoc: folio, detMntTotal: total }],
});

describe('rcvListAll (fakes, no SII)', () => {
  it('fans out over every resumen type from ONE session, flattening docs with their type', async () => {
    const rt = makeRuntime(
      script(RESUMEN_MULTI, {
        '33': okDoc(1, 100),
        '34': { respEstado: { codRespuesta: 0 }, data: [{ detNroDoc: 2 }, { detNroDoc: 3 }] },
      }),
    );
    await seed(rt);

    const res = await rcvListAll(rt, { periodo: '2026-06', side: 'COMPRA' });

    expect(res).toMatchObject({ rut: SELF, periodo: '2026-06', side: 'COMPRA', incomplete: false });
    expect(res.rejectedTypes).toEqual([]);
    expect(res.docs).toHaveLength(3);
    expect(res.docs.map((d) => d.codigoTipoDoc).sort()).toEqual(['33', '34', '34']);
    expect(res.docs.find((d) => d.folio === 1)?.codigoTipoDoc).toBe('33');
    expect(rt.portal.restoreCalls).toBe(1); // SINGLE session for the whole fan-out
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'rcv_detalle_all',
      result: 'ok',
      rut: SELF,
      periodo: '202606',
      side: 'COMPRA',
      count: 3,
      incomplete: false,
    });
  });

  it("isolates one type's RcvError: incomplete + rejectedTypes, other types still return", async () => {
    const rt = makeRuntime(
      script(RESUMEN_MULTI, {
        '33': okDoc(1, 100),
        // A real rejection (non-zero, non-3 code) → parseEnvelope throws RcvError.
        '34': { respEstado: { codRespuesta: 1, msgeRespuesta: 'Tipo no disponible' } },
      }),
    );
    await seed(rt);

    const res = await rcvListAll(rt, { periodo: '2026-06', side: 'COMPRA' });

    expect(res.incomplete).toBe(true);
    expect(res.rejectedTypes).toEqual(['34']);
    expect(res.docs).toHaveLength(1);
    expect(res.docs[0]?.codigoTipoDoc).toBe('33');
    // The whole read still succeeds (a per-type error is not a session error).
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'rcv_detalle_all',
      result: 'ok',
      incomplete: true,
    });
  });

  it('skips resumen rows with no codigoTipoDoc and never posts a detalle for them', async () => {
    const calls: string[] = [];
    const rt = makeRuntime(
      script(
        { respEstado: { codRespuesta: 0 }, data: [{ dcvNombreTipoDoc: 'sin tipo' }] },
        {},
        calls,
      ),
    );
    await seed(rt);

    const res = await rcvListAll(rt, { periodo: '2026-06', side: 'COMPRA' });

    expect(res.docs).toEqual([]);
    expect(res.incomplete).toBe(false);
    expect(calls).toEqual([]); // no detalle POST for a null-type row
  });

  it('an empty resumen yields no docs, no detalle POST, incomplete=false', async () => {
    const calls: string[] = [];
    const rt = makeRuntime(script({ respEstado: { codRespuesta: 0 }, data: [] }, {}, calls));
    await seed(rt);

    const res = await rcvListAll(rt, { periodo: '2026-06', side: 'COMPRA' });

    expect(res.docs).toEqual([]);
    expect(res.incomplete).toBe(false);
    expect(res.rejectedTypes).toEqual([]);
    expect(calls).toEqual([]); // no types → no detalle fan-out
    expect(entries(rt).at(-1)).toMatchObject({ action: 'rcv_detalle_all', result: 'ok', count: 0 });
  });

  it('--rut reaches the represented empresa (body-RUT) and records rutAuth = principal', async () => {
    const rt = makeRuntime(script(RESUMEN_MULTI, { '33': okDoc(1, 100), '34': okDoc(2, 200) }));
    await seed(rt);

    const res = await rcvListAll(rt, { periodo: '202606', side: 'VENTA', rut: EMPRESA });

    expect(res.rut).toBe(EMPRESA);
    expect(res.docs).toHaveLength(2);
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'rcv_detalle_all',
      rut: EMPRESA,
      rutAuth: SELF,
    });
  });

  it('no session → NotAuthenticated, with a failed audit receipt', async () => {
    const rt = makeRuntime(script(RESUMEN_MULTI, {})); // not seeded
    await expect(rcvListAll(rt, { periodo: '2026-06', side: 'COMPRA' })).rejects.toBeInstanceOf(
      NotAuthenticatedError,
    );
    expect(entries(rt).at(-1)).toMatchObject({ action: 'rcv_detalle_all', result: 'failed' });
  });
});

describe('rcv tasks — Registro de Compras sections (#337)', () => {
  it('rcvSummary defaults to REGISTRO and says so in the result and the receipt', async () => {
    const rt = makeRuntime(() => RESUMEN_ENV);
    await seed(rt);
    const res = await rcvSummary(rt, { periodo: '2026-06', side: 'COMPRA' });
    expect(res.seccion).toBe('REGISTRO');
    expect(entries(rt).at(-1)).toMatchObject({ action: 'rcv_resumen', seccion: 'REGISTRO' });
  });

  it('rcvList reads the chosen section', async () => {
    const bodies: unknown[] = [];
    const rt = makeRuntime((_url, options) => {
      bodies.push((options?.body as { data: unknown }).data);
      return DETALLE_ENV;
    });
    await seed(rt);
    const res = await rcvList(rt, {
      periodo: '2026-06',
      side: 'COMPRA',
      codigoTipoDoc: '33',
      seccion: 'NO_INCLUIR',
    });
    expect(res.seccion).toBe('NO_INCLUIR');
    expect(bodies[0]).toMatchObject({ estadoContab: 'NO_INCLUIR' });
  });

  it('rcvListAll sends the section on the resumen and on every detalle', async () => {
    const estados: unknown[] = [];
    const rt = makeRuntime((url, options) => {
      estados.push((options?.body as { data: { estadoContab: unknown } }).data.estadoContab);
      return url.includes('getResumen') ? RESUMEN_ENV : DETALLE_ENV;
    });
    await seed(rt);
    const res = await rcvListAll(rt, { periodo: '2026-06', side: 'COMPRA', seccion: 'PENDIENTE' });
    expect(res.seccion).toBe('PENDIENTE');
    expect(estados).toEqual(['PENDIENTE', 'PENDIENTE']);
  });

  it('a section with VENTA is refused before any session (no restore, no request)', async () => {
    let calls = 0;
    const rt = makeRuntime(() => {
      calls += 1;
      return RESUMEN_ENV;
    });
    // No seed: reaching withSession would raise NotAuthenticated instead.
    await expect(
      rcvSummary(rt, { periodo: '2026-06', side: 'VENTA', seccion: 'RECLAMADO' }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toBe(0);
  });
});
