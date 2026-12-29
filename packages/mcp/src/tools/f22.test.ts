import { describe, it, expect } from 'vitest';
import { HOSTS, testing, type Runtime } from '@albertomarturelo/sii-core';
import { connect, datos, isError, makeRuntime, toolText } from '../test-helpers.js';

describe('@albertomarturelo/sii-mcp f22 tools (in-memory client, fake runtime, no SII)', () => {
  it('f22_status returns the curated F22 estado as JSON (session-keyed, no PII códigos)', async () => {
    const busca = {
      metaData: { errors: [] },
      data: {
        decls: [{ folio: '999', vgte: 'S', codConc: 'C1', fecIng: '15/04/2025' }],
        glosas: [{ codConclusion: 'C1', descripcion: 'Vigente' }],
      },
    };
    const grid = {
      metaData: {},
      data: [
        { codigo: '305', valor: '-100', glosa: 'Resultado' },
        { codigo: '3', valor: 'PII-MARKER-XYZ', glosa: 'RUT' }, // header PII → excluded
      ],
    };
    const runtime: Runtime = {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('buscaDeclVgte')
              ? busca
              : url.includes('f22Compacto')
                ? grid
                : { metaData: {}, data: null },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({ name: 'f22_status', arguments: { anio: '2025' } });
    const parsed = JSON.parse(toolText(res)) as {
      anio: string;
      estado: string;
      codigos: { codigo: string }[];
    };
    expect(parsed).toMatchObject({ anio: '2025', estado: 'Vigente' });
    expect(parsed.codigos.map((c) => c.codigo)).toEqual(['305']); // header código excluded
    expect(toolText(res)).not.toContain('PII-MARKER-XYZ'); // the PII código value never surfaces
  });

  it('f22_status with folio but no anio is rejected (folio requires anio)', async () => {
    const client = await connect(makeRuntime());
    const res = await client.callTool({ name: 'f22_status', arguments: { folio: '123' } });
    expect(isError(res)).toBe(true);
    expect(toolText(res)).toContain('folio'); // verbatim validation message, not a silent drop
  });

  it('f22_formulario returns the complete form grouped (ingresos/deducciones/retenciones/resultado/otros, no PII)', async () => {
    const busca = {
      metaData: { errors: [] },
      data: {
        decls: [{ folio: '999', vgte: 'S', codConc: 'C1', fecIng: '15/04/2025' }],
        glosas: [{ codConclusion: 'C1', descripcion: 'Vigente' }],
      },
    };
    const grid = {
      metaData: {},
      data: [
        { codigo: '110', valor: '3000000', glosa: 'Rentas honorarios' }, // ingreso
        { codigo: '494', valor: '900000', glosa: 'Gastos presuntos' }, // deducción
        { codigo: '198', valor: '300000', glosa: 'Retenciones' }, // retención
        { codigo: '158', valor: '380000', glosa: 'SUB TOTAL' }, // cálculo intermedio (#28)
        { codigo: '305', valor: '-100', glosa: 'Resultado' }, // resultado
        { codigo: '8865', valor: '1', glosa: 'Código Emisión' }, // non-PII unclassified → otros
        { codigo: '9920', valor: 'PII-ADDR-XYZ', glosa: 'Dirección Origen' }, // PII → excluded
      ],
    };
    const runtime: Runtime = {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('buscaDeclVgte')
              ? busca
              : url.includes('f22Compacto')
                ? grid
                : { metaData: {}, data: null },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({
      name: 'f22_formulario',
      arguments: { anio: '2025' },
    });
    const parsed = JSON.parse(toolText(res)) as {
      grupos: {
        ingresos: { codigo: string }[];
        deducciones: { codigo: string }[];
        creditos: { codigo: string }[];
        calculo: { codigo: string }[];
        resultado: { codigo: string }[];
        otros: { codigo: string }[];
      };
    };
    expect(parsed.grupos.ingresos.map((c) => c.codigo)).toEqual(['110']);
    expect(parsed.grupos.deducciones.map((c) => c.codigo)).toEqual(['494']);
    expect(parsed.grupos.creditos.map((c) => c.codigo)).toEqual(['198']);
    expect(parsed.grupos.calculo.map((c) => c.codigo)).toEqual(['158']); // intermediate, not resultado
    expect(parsed.grupos.resultado.map((c) => c.codigo)).toEqual(['305']);
    expect(parsed.grupos.otros.map((c) => c.codigo)).toEqual(['8865']); // non-PII, unmapped → shown
    expect(toolText(res)).not.toContain('PII-ADDR-XYZ'); // address PII never surfaces
  });

  it('f22_observaciones returns the observación list as JSON (código + glosa + url)', async () => {
    const busca = {
      metaData: { errors: [] },
      data: {
        decls: [{ folio: '999', vgte: 'S', codConc: 'C1', fecIng: '15/04/2025' }],
        glosas: [{ codConclusion: 'C1', descripcion: 'Vigente' }],
      },
    };
    const obs = {
      data: [
        {
          codigo: 'B102',
          descripcion: 'Control ganancia de capital',
          url: 'http://www.sii.cl/B102.pdf',
        },
      ],
      respCod: null,
      errorMsg: null,
      metaData: { errors: null },
    };
    const runtime: Runtime = {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('buscaDeclVgte')
              ? busca
              : url.includes('situacionObservacion')
                ? obs
                : { metaData: {}, data: null },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({ name: 'f22_observaciones', arguments: { anio: '2025' } });
    const parsed = JSON.parse(toolText(res)) as {
      anio: string;
      observaciones: { codigo: string }[];
    };
    expect(parsed).toMatchObject({ anio: '2025' });
    expect(parsed.observaciones.map((o) => o.codigo)).toEqual(['B102']);
  });

  it('f22_historial returns the event timeline as JSON (most-recent-first)', async () => {
    const busca = {
      metaData: { errors: [] },
      data: {
        decls: [{ folio: '999', vgte: 'S', codConc: 'C1', fecIng: '15/04/2025' }],
        glosas: [{ codConclusion: 'C1', descripcion: 'Vigente' }],
      },
    };
    const eventos = {
      data: [
        {
          folio: '999',
          codEvento: '48',
          nombre: 'Declaración recibida.',
          fechaEvento: '08/04/2025',
          tipoEvento: '0',
        },
        {
          folio: '999',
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
    const runtime: Runtime = {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('buscaDeclVgte')
              ? busca
              : url.includes('buscaEventos')
                ? eventos
                : { metaData: {}, data: null },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({ name: 'f22_historial', arguments: { anio: '2025' } });
    const parsed = JSON.parse(toolText(res)) as {
      anio: string;
      folios: string[];
      eventos: { codigo: string; fecha: string | null }[];
    };
    expect(parsed).toMatchObject({ anio: '2025', folios: ['999'] });
    expect(parsed.eventos.map((e) => e.codigo)).toEqual(['2', '48']); // most-recent-first
  });

  // Información de terceros (#183): synthetic grids in the observed shape. The session RUT is
  // 11.111.111-1 (seedSession); the declarante 77.777.777-7.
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
  const tabla = (rows: unknown[]) =>
    Object.fromEntries(rows.map((r, i) => [String(i).padStart(2, '0'), r]));
  const RESUMEN = {
    metaData: { errors: null },
    data: [
      {
        listAgenteRetenedor: {
          '1887': {
            resumen: {
              tabla: tabla([
                trow('cabecera', [tc('Cantidad de Informantes'), tc('Renta Total')]),
                trow('dato', [tc('1'), tc('9.999.999')]),
              ]),
              cantRegistros: 0,
            },
          },
        },
        title: 'Sobre Rentas Del Art 42',
        formKey: 0,
      },
    ],
  };
  const DETALLE = {
    metaData: { errors: null },
    data: {
      listDetalle: {
        DETALLE: {
          detalle: {
            tabla: tabla([
              trow('cabecera', [
                tc('Folio'),
                tc('Rut Declarante', 3),
                tpart(),
                tpart(),
                tc('Nombre o Razón Social Declarante'),
                tc('Rut Partícipe', 3),
                tpart(),
                tpart(),
                tc('Monto'),
                tc('Estado'),
              ]),
              trow('dato', [
                tc('555'),
                tc('77.777.777'),
                tc('-'),
                tc('7'),
                tc('EMPLEADOR SINTETICO SPA'),
                tc('11.111.111'), // own RUT: must not surface
                tc('-'),
                tc('1'),
                tc('1.500.000'),
                tc('No Observada'),
              ]),
            ]),
            cantRegistros: 1,
          },
        },
      },
    },
  };

  function tercerosRuntime(): Runtime {
    return {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('getAgenteRetenedor')
              ? RESUMEN
              : url.includes('getDjDetalle')
                ? DETALLE
                : { metaData: {}, data: null },
        },
      }),
    };
  }

  it('f22_terceros without dj returns the resumen; with dj the rows (own RUT never surfaces)', async () => {
    const runtime = tercerosRuntime();
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({ name: 'f22_terceros', arguments: { anio: '2026' } });
    expect(JSON.parse(toolText(res))).toMatchObject({
      anio: '2026',
      declaraciones: [{ dj: '1887', titulo: 'Sobre Rentas Del Art 42' }],
    });

    const det = await client.callTool({
      name: 'f22_terceros',
      arguments: { anio: '2026', dj: '1887' },
    });
    expect(JSON.parse(toolText(det))).toMatchObject({
      dj: '1887',
      filas: [{ declaranteRut: '77777777-7', estado: 'No Observada' }],
    });
    const filas = (JSON.parse(toolText(det)) as { filas: unknown[] }).filas;
    expect(JSON.stringify(filas)).not.toContain('11111111'); // the root `rut` is the principal
  });

  it('f22_terceros passes the page range to the task', async () => {
    const runtime = tercerosRuntime();
    const client = await connect(runtime);
    await testing.seedSession(runtime);
    const call = (args: Record<string, unknown>) =>
      client.callTool({ name: 'f22_terceros', arguments: { anio: '2026', dj: '1887', ...args } });
    expect(JSON.parse(toolText(await call({ desdePagina: 3, hastaPagina: 4 })))).toMatchObject({
      paginasLeidas: [3],
    });
    const mal = await call({ desdePagina: 4, hastaPagina: 3 });
    expect(isError(mal)).toBe(true);
    expect(toolText(mal)).toContain('Rango de páginas inválido: 4 a 3');
  });

  it('f22_terceros: a page or a range without dj is rejected', async () => {
    const client = await connect(makeRuntime());
    for (const rango of [{ desdePagina: 2 }, { hastaPagina: 2 }]) {
      const r = await client.callTool({
        name: 'f22_terceros',
        arguments: { anio: '2026', ...rango },
      });
      expect(isError(r)).toBe(true);
      expect(toolText(r)).toContain('requieren `dj`');
    }
    const res = await client.callTool({
      name: 'f22_terceros',
      arguments: { anio: '2026', pagina: 2 },
    });
    expect(isError(res)).toBe(true);
    expect(toolText(res)).toContain('`pagina` requiere `dj`');
  });
});
