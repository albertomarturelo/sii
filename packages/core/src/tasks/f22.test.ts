import { describe, it, expect } from 'vitest';
import {
  FakePortalDriver,
  FixedClock,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import type { Runtime } from '../seams/index.js';
import {
  F22Error,
  NotAuthenticatedError,
  SessionExpiredError,
  ValidationError,
} from '../errors/index.js';
import { initOperateState, setOperatingRut } from '../identity/index.js';
import { writeSession } from '../auth/index.js';
import {
  f22Status,
  f22Overview,
  f22Observaciones,
  f22Historial,
  f22Terceros,
  f22TercerosDetalle,
} from './f22.js';
import type { JsonRequest } from '../seams/index.js';

// Synthetic data (no SII, no real PII): persona 20.000.042-0, empresa 77.777.777-7.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';

const BUSCA_ENV = {
  metaData: { errors: [] },
  data: {
    decls: [{ folio: '12345', vgte: 'S', codConc: 'C1', fecIng: '15/04/2025', nombres: 'PII' }],
    glosas: [{ codConclusion: 'C1', descripcion: 'Vigente' }],
  },
};
const GRID_ENV = {
  metaData: {},
  data: [
    { codigo: '305', valor: '-150000', glosa: 'RESULTADO LIQUIDACIÓN ANUAL' },
    { codigo: '3', valor: '20000042-0', glosa: 'RUT' }, // header PII → excluded
  ],
};
// A rich f22Compacto grid (the `--full` source) covering every group + a non-PII unclassified
// código (→ otros) + identity/bank PII that must be dropped.
const RICH_GRID_ENV = {
  metaData: {},
  data: [
    { codigo: '110', valor: '3000000', glosa: 'Rentas honorarios' }, // ingreso
    { codigo: '494', valor: '900000', glosa: 'Gastos presuntos' }, // deducción
    { codigo: '198', valor: '300000', glosa: 'Retenciones' }, // retención
    { codigo: '158', valor: '380000', glosa: 'SUB TOTAL' }, // cálculo intermedio (#28: NOT resultado)
    { codigo: '305', valor: '-150000', glosa: 'RESULTADO LIQUIDACIÓN ANUAL' }, // resultado
    { codigo: '8865', valor: '1', glosa: 'Código Emisión' }, // non-PII unclassified → otros
    { codigo: '9920', valor: 'CALLE FALSA 123', glosa: 'Dirección Origen' }, // address PII → dropped
  ],
};
const OBS_ENV = {
  data: [
    {
      codigo: 'B102',
      descripcion: 'Control ganancia de capital',
      url: 'http://www.sii.cl/B102.pdf',
    },
    {
      codigo: 'G37',
      descripcion: 'Control de retiros y dividendos',
      url: 'http://www.sii.cl/G37.pdf',
    },
  ],
  respCod: null,
  errorMsg: null,
  metaData: { errors: null },
};

// Two events for the vigente folio, oldest-first (wire order); the task sorts most-recent-first.
const EVENTOS_ENV = {
  data: [
    {
      folio: '12345',
      codEvento: '48',
      nombre: 'Declaración recibida, solicita Devolución por $9.999.',
      fechaEvento: '08/04/2025',
      tipoEvento: '0',
      codCarta: '000483',
      idCarta: null,
      referencia: '000483  ',
      fechaCitacion: '',
      unidadSii: '',
    },
    {
      folio: '12345',
      codEvento: '2',
      nombre: 'Su devolución solicitada fue autorizada.',
      fechaEvento: '16/04/2025',
      tipoEvento: '0',
      codCarta: '000400',
      idCarta: null,
      referencia: '000400',
      fechaCitacion: '',
      unidadSii: '',
    },
  ],
  respCod: 0,
  errorMsg: null,
  metaData: { errors: null },
};

function makeRuntime(): Runtime {
  return {
    clock: new FixedClock(new Date('2026-06-27T12:00:00Z')),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    portal: new FakePortalDriver({
      restoreSession: {
        cookies: { TOKEN: 't' },
        requestJson: (url) => {
          if (url.includes('buscaDeclVgte')) return BUSCA_ENV;
          if (url.includes('f22Compacto')) return GRID_ENV;
          if (url.includes('situacionObservacion')) return OBS_ENV;
          if (url.includes('buscaEventos')) return EVENTOS_ENV;
          return { metaData: {}, data: null };
        },
      },
    }),
  };
}

async function seed(
  runtime: Runtime,
  accountType: 'persona' | 'empresa' = 'persona',
): Promise<void> {
  await writeSession(runtime.store, { rut: SELF, cookies: ['c'], savedAt: '2026-06-27T12:00:00Z' });
  await initOperateState(runtime.store, {
    selfRut: SELF,
    accountType,
    operable: [
      { rut: SELF, razonSocial: 'Juan Pérez', isSelf: true },
      { rut: EMPRESA, razonSocial: 'Mi Empresa SpA', isSelf: false },
    ],
  });
}

const entries = (rt: Runtime) => (rt.audit as RecordingAuditSink).entries;
const slept = (rt: Runtime) => (rt.clock as FixedClock).slept;

describe('f22 tasks (fakes, no SII)', () => {
  it('f22Status composes decls + grid, curates códigos (PII excluded), paces the 2nd POST, audits', async () => {
    const rt = makeRuntime();
    await seed(rt);

    const res = await f22Status(rt, { anio: '2025' });
    expect(res).toMatchObject({
      rut: SELF,
      anio: '2025',
      tieneDeclaracion: true,
      folio: '12345',
      estado: 'Vigente',
    });
    expect(res.codigos.map((c) => c.codigo)).toEqual(['305']); // header código '3' excluded
    expect(res.codigos[0]?.valor).toBe(-150000);
    expect(JSON.stringify(res)).not.toContain('PII'); // decl identity PII never surfaces
    expect(slept(rt)).toEqual([1000]); // one pace before the grid POST
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'f22_estado',
      result: 'ok',
      rut: SELF,
      period: '2025',
    });
  });

  it('full=true groups the f22Compacto grid (ingresos/deducciones/retenciones/resultado/otros), drops PII, paces + audits', async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: (url) => (url.includes('buscaDeclVgte') ? BUSCA_ENV : RICH_GRID_ENV), // f22Compacto → rich grid
        },
      }),
    };
    await seed(rt);

    const res = await f22Status(rt, { anio: '2025', full: true });
    // Same grid as a non-full read (PII dropped); --full ADDS the grouping. Nothing tax-relevant hidden.
    expect(res.codigos.map((c) => c.codigo).sort()).toEqual([
      '110',
      '158',
      '198',
      '305',
      '494',
      '8865',
    ]);
    expect(res.grupos).toBeDefined();
    expect(res.grupos?.ingresos.map((c) => c.codigo)).toEqual(['110']);
    expect(res.grupos?.deducciones.map((c) => c.codigo)).toEqual(['494']);
    expect(res.grupos?.creditos.map((c) => c.codigo)).toEqual(['198']);
    expect(res.grupos?.calculo.map((c) => c.codigo)).toEqual(['158']); // intermediate, split from resultado
    expect(res.grupos?.resultado.map((c) => c.codigo)).toEqual(['305']); // only the final outcome
    expect(res.grupos?.otros.map((c) => c.codigo)).toEqual(['8865']); // non-PII, unmapped → still shown
    expect(JSON.stringify(res)).not.toContain('CALLE FALSA 123'); // address PII never surfaces
    expect(slept(rt)).toEqual([1000]); // one pace before the grid POST
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_estado', result: 'ok', rut: SELF });
  });

  it('without full, the output is unchanged: flat grid, no grupos', async () => {
    const rt = makeRuntime();
    await seed(rt);

    const res = await f22Status(rt, { anio: '2025' });
    expect(res.codigos.map((c) => c.codigo)).toEqual(['305']); // header código '3' excluded
    expect(res.grupos).toBeUndefined();
  });

  it('is session-keyed: ignores the operate pointer (queries SELF even when operating as an empresa)', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA); // pointer = empresa

    const res = await f22Status(rt, { anio: '2025' });
    expect(res.rut).toBe(SELF); // NOT the empresa — F22 authorizes by the session principal
  });

  it('no declaración → tieneDeclaracion false, no grid POST, folio null', async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: () => ({ metaData: {}, data: { decls: null } }),
        },
      }),
    };
    await seed(rt);
    const res = await f22Status(rt, { anio: '2025' });
    expect(res).toMatchObject({ tieneDeclaracion: false, folio: null, estado: null });
    expect(res.codigos).toEqual([]);
    expect(slept(rt)).toEqual([]); // no 2nd POST → no pace
  });

  it('f22Overview lists the last N years (most recent first), paced, one POST per year', async () => {
    const rt = makeRuntime();
    await seed(rt);

    const res = await f22Overview(rt, { years: 3 });
    expect(res.anios.map((a) => a.anio)).toEqual(['2026', '2025', '2024']); // current year from the clock
    expect(res.anios.every((a) => a.tieneDeclaracion)).toBe(true);
    expect(slept(rt)).toEqual([1000, 1000]); // paced between the 3 years (2 gaps)
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_overview', result: 'ok', years: 3 });
  });

  it('no session → NotAuthenticated with a failed audit', async () => {
    const rt = makeRuntime(); // not seeded
    await expect(f22Status(rt, { anio: '2025' })).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_estado', result: 'failed' });
  });

  it('f22Observaciones composes decls + situacionObservacion, session-keyed, paces, audits', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA); // pointer = empresa → ignored (session-keyed)

    const res = await f22Observaciones(rt, { anio: '2025' });
    expect(res).toMatchObject({ rut: SELF, anio: '2025', tieneDeclaracion: true, folio: '12345' });
    expect(res.observaciones.map((o) => o.codigo)).toEqual(['B102', 'G37']);
    expect(slept(rt)).toEqual([1000]); // one pace before the observaciones POST
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'f22_observaciones',
      result: 'ok',
      rut: SELF,
      period: '2025',
    });
  });

  it('f22Observaciones: no declaración → sin observaciones, no 2nd POST', async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: () => ({ metaData: {}, data: { decls: null } }),
        },
      }),
    };
    await seed(rt);
    const res = await f22Observaciones(rt, { anio: '2025' });
    expect(res).toMatchObject({ tieneDeclaracion: false, folio: null });
    expect(res.observaciones).toEqual([]);
    expect(slept(rt)).toEqual([]);
  });

  it('f22Observaciones: a non-numeric --folio fails fast (ValidationError, no session)', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await expect(f22Observaciones(rt, { anio: '2025', folio: 'abc' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    // Thrown before withSession → no observaciones audit receipt, no POST/pace.
    expect(entries(rt).some((e) => e.action === 'f22_observaciones')).toBe(false);
    expect(slept(rt)).toEqual([]);
  });

  it('f22Historial composes decls + buscaEventos, sorts most-recent-first, session-keyed, paces, audits', async () => {
    const rt = makeRuntime();
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA); // pointer = empresa → ignored (session-keyed)

    const res = await f22Historial(rt, { anio: '2025' });
    expect(res).toMatchObject({ rut: SELF, anio: '2025', tieneDeclaracion: true });
    expect(res.folios).toEqual(['12345']);
    // Wire is oldest-first (08/04 then 16/04); the task returns most-recent-first.
    expect(res.eventos.map((e) => e.codigo)).toEqual(['2', '48']);
    expect(res.eventos[0]).toMatchObject({ fecha: '16/04/2025', referencia: '000400' });
    expect(res.foliosConError).toEqual([]); // happy path: no folio errored
    expect(slept(rt)).toEqual([1000]); // one pace before the single buscaEventos POST
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'f22_historial',
      result: 'ok',
      rut: SELF,
      period: '2025',
    });
  });

  it('f22Historial: same-date events come out most-recent-first (reverse wire), not envío→aceptación', async () => {
    // Mirrors live AT 2026: a rectificatoria's two events share a date (28/06); the wire is
    // oldest-first (enviada then aceptada). Most-recent-first must put "aceptada" first.
    const SAME_DAY = {
      data: [
        {
          folio: '12345',
          codEvento: '44',
          nombre: 'Declaración Rectificatoria.',
          fechaEvento: '28/06/2026',
          tipoEvento: '0',
        },
        {
          folio: '12345',
          codEvento: '505',
          nombre: 'Rectificatoria Aceptada.',
          fechaEvento: '28/06/2026',
          tipoEvento: '1',
        },
      ],
      respCod: 0,
      errorMsg: null,
      metaData: { errors: null },
    };
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: (url) => (url.includes('buscaEventos') ? SAME_DAY : BUSCA_ENV),
        },
      }),
    };
    await seed(rt);
    const res = await f22Historial(rt, { anio: '2026' });
    expect(res.eventos.map((e) => e.codigo)).toEqual(['505', '44']); // aceptada (later) before enviada
  });

  it('f22Historial reads EVERY folio of the año (rectificatorias) and merges events most-recent-first', async () => {
    // Two declaraciones (folios 12345 + 67890); buscaEventos returns a distinct event per folio.
    const TWO_DECLS = {
      metaData: { errors: [] },
      data: {
        decls: [
          { folio: '12345', vgte: 'N', codConc: 'C1', fecIng: '15/04/2025' },
          { folio: '67890', vgte: 'S', codConc: 'C1', fecIng: '10/05/2025' },
        ],
        glosas: [{ codConclusion: 'C1', descripcion: 'Vigente' }],
      },
    };
    const eventFor = (folio: string, fecha: string, cod: string) => ({
      data: [
        { folio, codEvento: cod, nombre: `evento ${folio}`, fechaEvento: fecha, tipoEvento: '0' },
      ],
      respCod: 0,
      errorMsg: null,
      metaData: { errors: null },
    });
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: (url, options?: JsonRequest) => {
            if (url.includes('buscaDeclVgte')) return TWO_DECLS;
            if (url.includes('buscaEventos')) {
              const folio = String(
                (options?.body as { data?: { folio?: unknown } } | undefined)?.data?.folio ?? '',
              );
              return folio === '67890'
                ? eventFor('67890', '20/05/2025', 'B')
                : eventFor('12345', '08/04/2025', 'A');
            }
            return { metaData: {}, data: null };
          },
        },
      }),
    };
    await seed(rt);

    const res = await f22Historial(rt, { anio: '2025' });
    expect(res.folios).toEqual(['12345', '67890']); // both folios read
    expect(res.eventos.map((e) => e.codigo)).toEqual(['B', 'A']); // 20/05 before 08/04
    expect(slept(rt)).toEqual([1000, 1000]); // one pace per buscaEventos POST
  });

  it('f22Historial is per-folio resilient: one folio errors → its SII msg recorded, the rest still return', async () => {
    // Mirrors live AT 2026: vigente folio 12345 returns events; superseded folio 67890 hits an
    // SII server-side parse error. The good folio's events must survive.
    const TWO_DECLS = {
      metaData: { errors: [] },
      data: {
        decls: [
          { folio: '12345', vgte: 'S', codConc: 'C1', fecIng: '15/04/2025' },
          // SII sends the folio as a NUMBER (observed 2026-11-17); the anulada carries
          // tipoImpugnado "1" (#288).
          { folio: 67890, vgte: '0', codConc: 'C2', fecIng: '10/05/2025', tipoImpugnado: '1' },
          { folio: 55555, vgte: '0', codConc: 'C1', fecIng: '11/05/2025' },
        ],
        glosas: [
          { codConclusion: 'C1', descripcion: 'Aceptada' },
          { codConclusion: 'C2', descripcion: 'Anulada' },
        ],
      },
    };
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: (url, options?: JsonRequest) => {
            if (url.includes('buscaDeclVgte')) return TWO_DECLS;
            if (url.includes('buscaEventos')) {
              const folio = String(
                (options?.body as { data?: { folio?: unknown } } | undefined)?.data?.folio ?? '',
              );
              if (folio === '55555')
                return {
                  data: null,
                  errorMsg: 'Servicio no disponible',
                  metaData: { errors: null },
                };
              return folio === '67890'
                ? {
                    data: null,
                    // Synthetic stand-in for SII's real parse error (space-padding preserved,
                    // digits synthetic).
                    errorMsg: 'For input string: "    000000"',
                    metaData: { errors: null },
                  }
                : {
                    data: [
                      {
                        folio: '12345',
                        codEvento: '2',
                        nombre: 'Devolución autorizada.',
                        fechaEvento: '16/04/2025',
                        tipoEvento: '0',
                      },
                    ],
                    respCod: 0,
                    errorMsg: null,
                    metaData: { errors: null },
                  };
            }
            return { metaData: {}, data: null };
          },
        },
      }),
    };
    await seed(rt);

    const res = await f22Historial(rt, { anio: '2025' });
    expect(res.folios).toEqual(['12345', '67890', '55555']); // all attempted
    expect(res.eventos.map((e) => e.codigo)).toEqual(['2']); // the good folio's event survives
    expect(res.foliosConError).toEqual([
      {
        folio: '67890',
        // SII's own parse failure: a stable motivo, the message still verbatim (#288)
        motivo: 'sii_no_entrega_historial',
        error: 'For input string: "    000000"',
        vigente: false,
        estado: 'Anulada',
        tipoImpugnado: '1',
      },
      {
        folio: '55555',
        motivo: 'sii_error', // any other SII message
        error: 'Servicio no disponible',
        vigente: false,
        estado: 'Aceptada',
        tipoImpugnado: null,
      },
    ]);
    // A folio error is NOT a task failure — the receipt is still ok.
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_historial', result: 'ok' });
  });

  it('f22Historial: no declaración → sin eventos, no buscaEventos POST', async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: () => ({ metaData: {}, data: { decls: null } }),
        },
      }),
    };
    await seed(rt);
    const res = await f22Historial(rt, { anio: '2025' });
    expect(res).toMatchObject({ tieneDeclaracion: false, folios: [], eventos: [] });
    expect(slept(rt)).toEqual([]); // no folio → no POST → no pace
  });

  it('f22Historial: a --folio scopes to one folio; a non-numeric one fails fast (no session)', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const scoped = await f22Historial(rt, { anio: '2025', folio: '99999' });
    expect(scoped.folios).toEqual(['99999']); // the override, not the decls' folio

    await expect(f22Historial(rt, { anio: '2025', folio: 'abc' })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("f22Historial: a --folio outside the año's declaraciones still reports its error, with no declaración context", async () => {
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('buscaEventos')
              ? {
                  data: null,
                  errorMsg: 'For input string: "    000000"',
                  metaData: { errors: null },
                }
              : { metaData: { errors: [] }, data: { decls: [], glosas: [] } },
        },
      }),
    };
    await seed(rt);
    const res = await f22Historial(rt, { anio: '2025', folio: '99999' });
    expect(res.foliosConError).toEqual([
      {
        folio: '99999',
        motivo: 'sii_no_entrega_historial',
        error: 'For input string: "    000000"',
        vigente: null,
        estado: null,
        tipoImpugnado: null,
      },
    ]);
  });

  // --- Información de terceros (#183) -------------------------------------------------
  // A minimal grid in the observed shape: Folio | Rut Declarante ×3 | Monto.
  const tc = (value: string | null, colspan = 1) => ({
    colspan,
    rowspan: 1,
    value,
    esParteDeSpan: false,
  });
  const tpart = () => ({ ...tc(null), esParteDeSpan: true });
  const trow = (tipoCelda: string, cells: unknown[]) => ({
    fila: Object.fromEntries(cells.map((x, i) => [String(i), x])),
    tipoCelda,
  });
  const detallePage = (registros: number, folios: readonly string[]) => ({
    metaData: { errors: null },
    data: {
      listDetalle: {
        DETALLE: {
          detalle: {
            tabla: Object.fromEntries(
              [
                trow('cabecera', [
                  tc('Folio'),
                  tc('Rut Declarante', 3),
                  tpart(),
                  tpart(),
                  tc('Monto'),
                ]),
                ...folios.map((f) =>
                  trow('dato', [tc(f), tc('77.777.777'), tc('-'), tc('7'), tc('1.000')]),
                ),
              ].map((r, i) => [String(i).padStart(2, '0'), r]),
            ),
            cantRegistros: registros,
          },
        },
      },
    },
  });
  /** A runtime whose getDjDetalle answers `pages(page)`; `posts` records each POST's data. */
  /** `miSii` scripts the Mi SII identity read (the restored-session path, #259): `miSiiReads`
   *  counts it, and `'dead'` answers it as a dead jar. */
  function tercerosRuntime(
    pages: (page: number) => unknown,
    miSii: 'dead' | (() => unknown) = () => ({
      contribuyente: { rut: 20000042, dv: '0', nombres: 'JUAN', apellidoPaterno: 'PÉREZ' },
    }),
  ): { rt: Runtime; posts: unknown[]; miSiiReads: () => number } {
    const posts: unknown[] = [];
    let reads = 0;
    const rt: Runtime = {
      ...makeRuntime(),
      portal: new FakePortalDriver({
        restoreSession: {
          cookies: { TOKEN: 't' },
          datos: () => {
            reads++;
            if (miSii === 'dead') throw new SessionExpiredError();
            return miSii();
          },
          requestJson: (url, options?: JsonRequest) => {
            const data = (options?.body as { data?: Record<string, unknown> } | undefined)?.data;
            posts.push(data);
            if (url.includes('getDjDetalle')) return pages(Number(data?.['page']));
            if (url.includes('getAgenteRetenedor')) {
              return {
                metaData: { errors: null },
                data: [
                  {
                    listAgenteRetenedor: {
                      '1887': {
                        resumen: {
                          tabla: {
                            '00': trow('cabecera', [tc('Cantidad de Informantes'), tc('Nombre')]),
                            '01': trow('dato', [tc('1'), tc('PÉREZ JUAN')]), // own name: dropped
                          },
                          cantRegistros: 0,
                        },
                      },
                    },
                    title: 'Sobre Rentas Del Art 42',
                    formKey: 0,
                  },
                ],
              };
            }
            return { metaData: {}, data: null };
          },
        },
      }),
    };
    return { rt, posts, miSiiReads: () => reads };
  }
  const folios = (from: number, n: number) => Array.from({ length: n }, (_, i) => String(from + i));

  it('f22Terceros: ONE getAgenteRetenedor call, own name dropped by value, audited with the count', async () => {
    const { rt, posts } = tercerosRuntime(() => ({}));
    await seed(rt);

    const res = await f22Terceros(rt, { anio: '2026' });
    expect(posts).toEqual([{ periodo: '202600' }]); // one call, no RUT in the body
    expect(res).toEqual({
      rut: SELF,
      anio: '2026',
      declaraciones: [
        {
          dj: '1887',
          titulo: 'Sobre Rentas Del Art 42',
          filas: [[{ columna: 'Cantidad de Informantes', valor: 1 }]],
        },
      ],
    });
    expect(slept(rt)).toEqual([]);
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'f22_terceros',
      result: 'ok',
      rut: SELF,
      period: '2026',
      count: 1,
    });
  });

  // #259: a session restored without a login has no operate state, so the name comes from Mi SII.
  const restore = (rt: Runtime) =>
    writeSession(rt.store, { rut: SELF, cookies: ['c'], savedAt: '2026-06-27T12:00:00Z' });

  it('f22Terceros: the cached name needs no Mi SII read', async () => {
    const { rt, miSiiReads } = tercerosRuntime(() => ({}));
    await seed(rt);
    await f22Terceros(rt, { anio: '2026' });
    expect(miSiiReads()).toBe(0);
  });

  it('f22Terceros on a restored session (no operate state) reads the name from Mi SII and drops it', async () => {
    const { rt, posts, miSiiReads } = tercerosRuntime(() => ({}));
    await restore(rt);

    const res = await f22Terceros(rt, { anio: '2026' });
    expect(miSiiReads()).toBe(1);
    expect(posts).toEqual([{ periodo: '202600' }]);
    expect(res.declaraciones[0]?.filas).toEqual([
      [{ columna: 'Cantidad de Informantes', valor: 1 }],
    ]); // the same rows a fresh login gets
    expect(slept(rt)).toEqual([1000]); // the F22 call is paced after the Mi SII read
  });

  it('f22Terceros reads Mi SII when the login stored the RUT as the name', async () => {
    const { rt, miSiiReads } = tercerosRuntime(() => ({}));
    await writeSession(rt.store, { rut: SELF, cookies: ['c'], savedAt: '2026-06-27T12:00:00Z' });
    await initOperateState(rt.store, {
      selfRut: SELF,
      accountType: 'persona',
      operable: [{ rut: SELF, razonSocial: SELF, isSelf: true }],
    });
    const res = await f22Terceros(rt, { anio: '2026' });
    expect(miSiiReads()).toBe(1);
    expect(JSON.stringify(res)).not.toContain('PÉREZ');
  });

  it('f22Terceros on a restored session: a dead jar at Mi SII aborts before any F22 call', async () => {
    const { rt, posts } = tercerosRuntime(() => ({}), 'dead');
    await restore(rt);
    await expect(f22Terceros(rt, { anio: '2026' })).rejects.toBeInstanceOf(SessionExpiredError);
    expect(posts).toEqual([]);
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_terceros', result: 'failed' });
  });

  it('f22Terceros on a restored session: Mi SII without DatosCntrNow is an error, never the name kept', async () => {
    const { rt, posts } = tercerosRuntime(
      () => ({}),
      () => null,
    );
    await restore(rt);
    await expect(f22Terceros(rt, { anio: '2026' })).rejects.toThrow(/DatosCntrNow ausente/);
    expect(posts).toEqual([]);
  });

  it('f22Terceros on a restored session refuses when Mi SII answers for another RUT', async () => {
    const { rt, posts } = tercerosRuntime(
      () => ({}),
      () => ({
        contribuyente: { rut: 11111111, dv: '1', nombres: 'OTRA', apellidoPaterno: 'PERSONA' },
      }),
    );
    await restore(rt);
    const err = await f22Terceros(rt, { anio: '2026' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotAuthenticatedError);
    expect(err).not.toBeInstanceOf(SessionExpiredError);
    expect((err as Error).message).not.toContain('11111111'); // the other RUT is never echoed
    expect(posts).toEqual([]);
  });

  it('f22TercerosDetalle on a restored session drops the own name read from Mi SII', async () => {
    const page = {
      metaData: { errors: null },
      data: {
        listDetalle: {
          DETALLE: {
            detalle: {
              tabla: {
                '00': trow('cabecera', [tc('Folio'), tc('Nombre'), tc('Monto')]),
                '01': trow('dato', [tc('1'), tc('PÉREZ JUAN'), tc('1.000')]),
              },
              cantRegistros: 1,
            },
          },
        },
      },
    };
    const { rt, miSiiReads } = tercerosRuntime(() => page);
    await restore(rt);

    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891' });
    expect(miSiiReads()).toBe(1);
    expect(res.filas).toHaveLength(1);
    expect(JSON.stringify(res.filas)).not.toContain('PÉREZ');
    expect(res.filas[0]?.campos).toContainEqual({ columna: 'Monto', valor: 1000 });
    expect(slept(rt)).toEqual([1000]);
  });

  it('f22Terceros refuses a representing pointer up front (session-keyed), no POST', async () => {
    const { rt, posts } = tercerosRuntime(() => ({}));
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA);
    const err = await f22Terceros(rt, { anio: '2026' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(F22Error);
    expect((err as Error).message).toContain('session-keyed');
    expect(posts).toEqual([]);
  });

  it('f22TercerosDetalle reads every page (⌈registros/10⌉), paced, in order', async () => {
    const { rt, posts } = tercerosRuntime((page) =>
      detallePage(23, page === 3 ? folios(21, 3) : folios(page * 10 - 9, 10)),
    );
    await seed(rt);

    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891' });
    expect(res).toMatchObject({
      rut: SELF,
      anio: '2026',
      dj: '1891',
      registros: 23,
      paginas: 3,
      paginasLeidas: [1, 2, 3],
      paginasConError: [],
      incompleto: false,
    });
    expect(res.filas.map((f) => f.folio)).toEqual(folios(1, 23));
    expect(res.filas[0]).toMatchObject({
      declaranteRut: '77777777-7',
      campos: [{ columna: 'Monto', valor: 1000 }],
    });
    expect((posts as { page: number; seccion: string }[]).map((p) => [p.page, p.seccion])).toEqual([
      [1, 'detalle'],
      [2, 'detalle'],
      [3, 'detalle'],
    ]);
    expect(slept(rt)).toEqual([1000, 1000]); // a pace between pages, none before the first
    expect(entries(rt).at(-1)).toMatchObject({
      action: 'f22_terceros_detalle',
      result: 'ok',
      dj: '1891',
      count: 23,
    });
  });

  it('f22TercerosDetalle: one page failing is recorded verbatim; the other pages are kept', async () => {
    const { rt } = tercerosRuntime((page) =>
      page === 2
        ? { data: null, metaData: { errors: [{ id: '1', descripcion: 'Servicio no disponible' }] } }
        : detallePage(25, folios(page * 10 - 9, page === 3 ? 5 : 10)),
    );
    await seed(rt);

    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1894' });
    expect(res.paginasLeidas).toEqual([1, 3]);
    expect(res.paginasConError).toEqual([{ pagina: 2, error: 'Servicio no disponible' }]);
    expect(res.incompleto).toBe(true);
    expect(res.filas).toHaveLength(15);
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_terceros_detalle', result: 'ok' });
  });

  it('f22TercerosDetalle: page 1 failing aborts (it carries the total)', async () => {
    const { rt } = tercerosRuntime(() => ({
      data: null,
      metaData: { errors: [{ id: '0', descripcion: 'Acceso no autorizado!' }] },
    }));
    await seed(rt);
    await expect(f22TercerosDetalle(rt, { anio: '2026', dj: '1887' })).rejects.toThrow(
      'Acceso no autorizado!',
    );
    expect(entries(rt).at(-1)).toMatchObject({ action: 'f22_terceros_detalle', result: 'failed' });
  });

  it('f22TercerosDetalle with `pagina` makes exactly one call', async () => {
    const { rt, posts } = tercerosRuntime(() => detallePage(23, folios(21, 3)));
    await seed(rt);

    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891', pagina: '3' });
    expect(posts).toHaveLength(1);
    expect(res).toMatchObject({ registros: 23, paginas: 3, paginasLeidas: [3], incompleto: false });
    expect(res.filas.map((f) => f.folio)).toEqual(['21', '22', '23']);
  });

  it('f22TercerosDetalle stops at 30 pages and says so (`incompleto`)', async () => {
    const { rt, posts } = tercerosRuntime((page) => detallePage(400, folios(page * 10 - 9, 10)));
    await seed(rt);

    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891' });
    expect(res.paginas).toBe(40);
    expect(res.paginasLeidas).toHaveLength(30);
    expect(posts).toHaveLength(30);
    expect(res.incompleto).toBe(true);
  });

  it('f22TercerosDetalle reads a range on a restored session with ONE Mi SII read (#310)', async () => {
    const { rt, posts, miSiiReads } = tercerosRuntime((page) =>
      detallePage(95, folios(page * 10 - 9, 10)),
    );
    await restore(rt);
    const res = await f22TercerosDetalle(rt, {
      anio: '2026',
      dj: '1891',
      desdePagina: '4',
      hastaPagina: 6,
    });
    expect(miSiiReads()).toBe(1);
    expect((posts as { page: number }[]).map((p) => p.page)).toEqual([4, 5, 6]);
    expect(slept(rt)).toEqual([1000, 1000, 1000]); // after Mi SII, then between pages
    expect(res).toMatchObject({
      registros: 95,
      paginas: 10,
      paginasLeidas: [4, 5, 6],
      incompleto: false, // every page asked for was read; `paginas` says there are more
    });
    expect(res.filas.map((f) => f.folio)).toEqual(folios(31, 30));
  });

  it.each([
    ['only hastaPagina', { hastaPagina: 2 }, [1, 2]],
    ['only desdePagina', { desdePagina: 9 }, [9, 10]],
    ['hastaPagina past the end', { desdePagina: 9, hastaPagina: 99 }, [9, 10]],
    ['a range of one page', { desdePagina: 3, hastaPagina: 3 }, [3]],
  ])('f22TercerosDetalle: %s', async (_, rango, leidas) => {
    const { rt, posts } = tercerosRuntime((page) => detallePage(95, folios(page * 10 - 9, 1)));
    await seed(rt);
    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891', ...rango });
    expect(res.paginasLeidas).toEqual(leidas);
    expect(posts).toHaveLength(leidas.length);
    expect(res.incompleto).toBe(false);
  });

  it('f22TercerosDetalle caps a range at 30 pages from its start (`incompleto`)', async () => {
    const { rt, posts } = tercerosRuntime((page) => detallePage(500, folios(page * 10 - 9, 1)));
    await seed(rt);
    const args = { anio: '2026', dj: '1891', desdePagina: 11 };
    const res = await f22TercerosDetalle(rt, { ...args, hastaPagina: 41 });
    expect(posts).toHaveLength(30);
    expect(res.paginasLeidas.at(-1)).toBe(40);
    expect(res).toMatchObject({ incompleto: true, siguientePagina: 41 });
    const justo = await f22TercerosDetalle(rt, { ...args, hastaPagina: 40 });
    expect(justo).toMatchObject({ incompleto: false, siguientePagina: null });
  });

  it.each([
    ['the last page before the cap', 400, 30, 31],
    ['the last page of the DJ', 100, 10, null],
  ])('f22TercerosDetalle: %s failing is never offered again', async (_, total, mala, siguiente) => {
    const { rt } = tercerosRuntime((page) =>
      page === mala
        ? { data: null, metaData: { errors: [{ id: '1', descripcion: 'Servicio no disponible' }] } }
        : detallePage(total, folios(page * 10 - 9, 1)),
    );
    await seed(rt);
    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891' });
    expect(res.paginasConError.map((p) => p.pagina)).toEqual([mala]);
    expect(res).toMatchObject({ incompleto: true, siguientePagina: siguiente });
  });

  it('f22TercerosDetalle: a range keeps the other pages when one fails', async () => {
    const { rt } = tercerosRuntime((page) =>
      page === 5
        ? { data: null, metaData: { errors: [{ id: '1', descripcion: 'Servicio no disponible' }] } }
        : detallePage(95, folios(page * 10 - 9, 10)),
    );
    await seed(rt);
    const res = await f22TercerosDetalle(rt, {
      anio: '2026',
      dj: '1891',
      desdePagina: 4,
      hastaPagina: 6,
    });
    expect(res.paginasLeidas).toEqual([4, 6]);
    expect(res.paginasConError).toEqual([{ pagina: 5, error: 'Servicio no disponible' }]);
    expect(res.incompleto).toBe(true);
  });

  it('f22TercerosDetalle: a range that starts past the end is empty, one call', async () => {
    const { rt, posts } = tercerosRuntime(() => detallePage(0, []));
    await seed(rt);
    const res = await f22TercerosDetalle(rt, { anio: '2026', dj: '1891', desdePagina: 50 });
    expect(posts).toHaveLength(1);
    expect(res).toMatchObject({ registros: 0, paginas: 0, filas: [], incompleto: false });
  });

  it.each([
    { pagina: 2, desdePagina: 1 },
    { pagina: 2, hastaPagina: 3 },
    { desdePagina: 5, hastaPagina: 4 },
    { desdePagina: 0 },
    { hastaPagina: 'x' },
  ])('f22TercerosDetalle refuses %j before any session', async (rango) => {
    const { rt, posts, miSiiReads } = tercerosRuntime(() => ({}));
    await restore(rt);
    await expect(
      f22TercerosDetalle(rt, { anio: '2026', dj: '1887', ...rango }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect([posts.length, miSiiReads()]).toEqual([0, 0]);
  });

  it('f22TercerosDetalle validates anio / dj / pagina before any session', async () => {
    const { rt, posts } = tercerosRuntime(() => ({}));
    await seed(rt);
    await expect(f22TercerosDetalle(rt, { anio: '2026', dj: 'abc' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      f22TercerosDetalle(rt, { anio: '2026', dj: '1887', pagina: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(f22TercerosDetalle(rt, { anio: '26', dj: '1887' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(posts).toEqual([]);
  });
});
