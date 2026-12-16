import { describe, it, expect } from 'vitest';
import { HOSTS, NotAuthenticatedError, testing, type Runtime } from '@albertomarturelo/sii-core';
import { buildProgram } from '../program.js';
import {
  ESTADO_PRESENTADA,
  PRESENTADA_OK,
  datos,
  rfiText,
  run,
  runJson,
  seed,
} from '../test-helpers.js';

describe('sii f29 command (fake runtime, no SII)', () => {
  const PROPUESTA = {
    metaData: { errors: null },
    data: {
      tipopropuesta: 40,
      estado: 0,
      descripcionEstado: null,
      listCodPropuestos: [
        { codigo: '503', valor: '1000000' }, // debitos
        { codigo: '538', valor: '190000' }, // debitos (TOTAL DÉBITOS)
        { codigo: '511', valor: '50000' }, // creditos
        { codigo: '151', valor: '30000' }, // retenciones
      ],
      listCodAdministrativos: [{ codigo: '9114', valor: '1' }], // otros
      listCodBase: [{ codigo: '05', valor: 'PII NAME' }], // identity PII → dropped
    },
  };
  const ESTADO = {
    metaData: { errors: null },
    data: [
      {
        estadoDeclaracionId: 1,
        estado: 'Vigente',
        folio: 7654321,
        declFechaCreacion: '12/06/2026',
        monto: 880000, // declared total a pagar → surfaced
        codigo: 987654321, // = the PDF servlet's `codInt` (ADR-022)
      },
    ],
  };
  function makeF29Runtime(): Runtime {
    return {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      files: new testing.InMemoryFileSink(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url) =>
            url.includes('getDeclaracionConCondicionesYTipoPropuesta')
              ? PROPUESTA
              : url.includes('getDeclaracionConEstados')
                ? ESTADO
                : { metaData: {}, data: null },
          requestBinary: () => ({
            status: 200,
            contentType: 'application/pdf',
            bytes: new TextEncoder().encode('%PDF-1.4 synthetic'),
          }),
        },
      }),
    };
  }

  it('f29 formulario <periodo> prints the propuesta grouped + labeled (PII dropped)', async () => {
    const rt = makeF29Runtime();
    await seed(rt);
    const out = await run(rt, 'f29', 'formulario', '2026-05');
    expect(out).toContain('F29 2026-05');
    expect(out).toContain('fuente: propuesta');
    expect(out).toContain('Débitos (ventas):');
    expect(out).toContain('TOTAL DÉBITOS'); // glosa from the taxonomy
    expect(out).toContain('Créditos (compras):');
    expect(out).not.toContain('PII NAME'); // listCodBase never prints
  });

  it('f29 overview <año> lists the per-month position with total', async () => {
    const rt = makeF29Runtime();
    await seed(rt);
    const json = (await runJson(rt, 'f29', 'overview', '2026')) as {
      desde: string;
      hasta: string;
      meses: { periodo: string; estado: string | null; total: number | null }[];
    };
    expect(json.desde).toBe('2026-01');
    expect(json.hasta).toBe('2026-12');
    expect(json.meses).toHaveLength(12);
    expect(json.meses.every((m) => m.estado === 'Vigente' && m.total === 880000)).toBe(true);
  });

  it('f29 status <periodo> lists the presented declaración with total', async () => {
    const rt = makeF29Runtime();
    await seed(rt);
    const out = await run(rt, 'f29', 'status', '2026-05');
    expect(out).toContain('(estado)');
    expect(out).toContain('Vigente');
    expect(out).toContain('folio 7654321');
    expect(out).toContain('880.000'); // total surfaced (es-CL)
  });

  it('f29 formulario requires a session (NotAuthenticated)', async () => {
    await expect(run(makeF29Runtime(), 'f29', 'formulario', '2026-05')).rejects.toBeInstanceOf(
      NotAuthenticatedError,
    );
  });

  it('f29 pdf <periodo> downloads to the given --out and prints the path', async () => {
    const rt = makeF29Runtime();
    await seed(rt);
    const out = await run(rt, 'f29', 'pdf', '2026-05', '--out', '/tmp/x');

    expect(out).toContain('folio 7654321');
    expect(out).toContain('/tmp/x/f29-202605-compacto-7654321.pdf');
    expect((rt.files as testing.InMemoryFileSink).files.size).toBe(1);
  });

  it('f29 pdf --tipo ambos writes both artifacts; JSON is the default output', async () => {
    const rt = makeF29Runtime();
    await seed(rt);
    const json = (await runJson(
      rt,
      'f29',
      'pdf',
      '2026-05',
      '--tipo',
      'ambos',
      '--out',
      '/tmp/x',
    )) as {
      folio: number;
      documentos: { tipo: string; path: string }[];
    };

    expect(json.folio).toBe(7654321);
    expect(json.documentos.map((d) => d.tipo)).toEqual(['compacto', 'solemne']);
    expect((rt.files as testing.InMemoryFileSink).files.size).toBe(2);
  });

  it('f29 pdf rejects an unknown --tipo before touching SII', async () => {
    const rt = makeF29Runtime();
    await seed(rt);
    await expect(run(rt, 'f29', 'pdf', '2026-05', '--tipo', 'xml')).rejects.toThrow(/--tipo/);
    expect((rt.files as testing.InMemoryFileSink).files.size).toBe(0);
  });
});

describe('sii f29 submit (fake runtime, no SII)', () => {
  const PROPUESTA = {
    metaData: { errors: null },
    data: { tipopropuesta: 40, listCodPropuestos: [{ codigo: '538', valor: '190000' }] },
  };
  function submitRuntime(
    opts: { vigente?: boolean; flujo?: unknown; sinPropuesta?: boolean } = {},
  ) {
    const urls: string[] = [];
    const rt: Runtime = {
      clock: new testing.FixedClock(new Date('2026-11-05T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: (url, req) => {
            urls.push(url.split('/').pop()!);
            // 2026-09, the month before the one these tests file, is already filed.
            const anterior = JSON.stringify(req ?? {}).includes('"mes":"09"');
            if (url.includes('getDeclaracionConEstados'))
              return {
                metaData: { errors: null },
                data:
                  opts.vigente || anterior
                    ? [{ estadoDeclaracionId: 1, estado: 'Vigente', folio: 5 }]
                    : [],
              };
            if (url.includes('getDeclaracionConCondicionesYTipoPropuesta'))
              return opts.sinPropuesta ? { metaData: { errors: null }, data: null } : PROPUESTA;
            if (url.includes('guardarPropuesta')) return { metaData: { errors: null }, data: 1 };
            return (
              opts.flujo ?? {
                metaData: { errors: [{ descripcion: 'Error en el flujo' }] },
                data: null,
              }
            );
          },
        },
      }),
    };
    return { rt, urls };
  }

  it('defaults to the preview, which runs the handoff and surfaces the step SII failed', async () => {
    const { rt, urls } = submitRuntime();
    await seed(rt);
    await expect(run(rt, 'f29', 'submit', '2026-10')).rejects.toThrow(
      'Error en el flujo [mod-envdf-rfi3]',
    );
    expect(urls).toEqual([
      'getDeclaracionConEstados',
      'getDeclaracionConCondicionesYTipoPropuesta',
      'guardarPropuesta',
      'enviarDatosFlujo',
    ]);
  });

  it('--sin-movimiento hands off as CUSTOMIZADO, without saving the propuesta (#221)', async () => {
    const { rt, urls } = submitRuntime({ sinPropuesta: true });
    await seed(rt);
    await expect(run(rt, 'f29', 'submit', '2026-10', '--sin-movimiento')).rejects.toThrow(
      'Error en el flujo [mod-envdf-rfi3]',
    );
    expect(urls).toEqual([
      'getDeclaracionConEstados',
      'getDeclaracionConEstados', // the previous month must be filed
      'getDeclaracionConCondicionesYTipoPropuesta',
      'enviarDatosFlujo',
    ]);
  });

  it('--sin-movimiento refuses a período SII has a propuesta for', async () => {
    const { rt, urls } = submitRuntime();
    await seed(rt);
    await expect(run(rt, 'f29', 'submit', '2026-10', '--sin-movimiento')).rejects.toThrow(
      'SII tiene una propuesta de F29 para 2026-10',
    );
    expect(urls).toEqual([
      'getDeclaracionConEstados',
      'getDeclaracionConEstados',
      'getDeclaracionConCondicionesYTipoPropuesta',
    ]);
  });

  it('refuses a período already Vigente before touching the handoff', async () => {
    const { rt, urls } = submitRuntime({ vigente: true });
    await seed(rt);
    await expect(run(rt, 'f29', 'submit', '2026-10')).rejects.toThrow(/rectificatoria/);
    expect(urls).toEqual(['getDeclaracionConEstados']);
  });

  it('a malformed --confirm is a validation error before any SII call', async () => {
    const { rt, urls } = submitRuntime();
    await seed(rt);
    await expect(run(rt, 'f29', 'submit', '2026-10', '--confirm', 'mil')).rejects.toThrow(
      /entero no negativo/,
    );
    expect(urls).toEqual([]);
  });

  it("declares its auth mode first and says it files, leaves a borrador, and doesn't pay", () => {
    const { rt } = submitRuntime();
    const submit = buildProgram(rt)
      .commands.find((c) => c.name() === 'f29')!
      .commands.find((c) => c.name() === 'submit')!;
    const help = submit.description();
    expect(help.startsWith('Session-keyed')).toBe(true);
    expect(help).toContain('PRESENTA');
    expect(help).toContain('borrador «Guardada»');
    expect(help).toContain('puede estar incompleta');
    expect(help).toContain('No paga');
    expect(help).toContain('--sin-movimiento');
    expect(help).toContain('una propuesta vacía no lo prueba');
  });

  describe('f29 formulario --presentada (ADR-039)', () => {
    const rtPresentada = (): Runtime => ({
      clock: new testing.FixedClock(new Date('2026-12-16T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          cookies: { TOKEN: 't' },
          requestJson: () => ESTADO_PRESENTADA,
          requestText: rfiText(PRESENTADA_OK),
        },
      }),
    });

    it('JSON: the filed códigos grouped, the folio, fecha, corrected folio and total', async () => {
      const rt = rtPresentada();
      await seed(rt);
      const r = (await runJson(rt, 'f29', 'formulario', '2026-01', '--presentada')) as {
        fuente: string;
        folio: number;
        grupos: Record<string, { codigo: string }[]>;
      };
      expect(r).toMatchObject({
        fuente: 'presentada',
        tieneDeclaracion: true,
        folio: 9000000002,
        estado: 'Vigente',
        fechaPresentacion: '20/02/2026',
        corrigeFolio: 9000000001,
        total: 12345,
      });
      expect(r.grupos['debitos']!.map((l) => l.codigo)).toEqual(['538']);
      expect(
        Object.values(r.grupos)
          .flat()
          .map((l) => l.codigo),
      ).toContain('77');
      const json = JSON.stringify(r);
      for (const leak of ['PII-MARKER-XYZ', '192.0.2.1', '20000042<'])
        expect(json).not.toContain(leak);
    });

    it('--human renders the form; --folio picks another folio of the período', async () => {
      const rt = rtPresentada();
      await seed(rt);
      const out = await run(rt, 'f29', 'formulario', '2026-01', '--presentada');
      expect(out).toContain('fuente: presentada');
      expect(out).toContain('Folio 9000000002 · Vigente · presentada 20/02/2026');
      expect(out).toContain('Corrige el folio 9000000001.');
      expect(out).toContain('Otros folios del período: 9000000001');
      expect(out).not.toContain('PII-MARKER-XYZ');

      // The literal answers folio 9000000002 only: asking for the other folio reaches the GWT
      // call with it (and fails on the mismatch), proving --folio implies --presentada.
      await expect(
        run(rt, 'f29', 'formulario', '2026-01', '--folio', '9000000001'),
      ).rejects.toThrow(/scraper roto/);
      await expect(run(rt, 'f29', 'formulario', '2026-01', '--folio', 'x')).rejects.toThrow(
        /folio/,
      );
    });

    it("help states the auth mode and that the form carries the taxpayer's figures", () => {
      const cmd = buildProgram(rtPresentada())
        .commands.find((c) => c.name() === 'f29')!
        .commands.find((c) => c.name() === 'formulario')!;
      expect(cmd.description()).toMatch(/^Session-keyed\./);
      expect(cmd.helpInformation()).toContain('--presentada');
      expect(cmd.helpInformation()).toContain('--folio');
    });
  });
});
