import { describe, it, expect } from 'vitest';
import { HOSTS, testing, type Runtime } from '@albertomarturelo/sii-core';
import {
  ESTADO_PRESENTADA,
  PRESENTADA_OK,
  connect,
  datos,
  isError,
  rfiText,
  toolText,
} from '../test-helpers.js';

describe('@albertomarturelo/sii-mcp f29 tools (in-memory client, fake runtime, no SII)', () => {
  it('f29_formulario returns the propuesta grouped + labeled as JSON (session-keyed, no PII)', async () => {
    const propuesta = {
      metaData: { errors: null },
      data: {
        tipopropuesta: 40,
        estado: 0,
        descripcionEstado: null,
        listCodPropuestos: [
          { codigo: '503', valor: '1000000' }, // debitos
          { codigo: '511', valor: '50000' }, // creditos
        ],
        listCodAdministrativos: [],
        listCodBase: [{ codigo: '05', valor: 'PII-MARKER-XYZ' }], // identity PII → dropped
      },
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
            url.includes('getDeclaracionConCondicionesYTipoPropuesta')
              ? propuesta
              : { metaData: {}, data: null },
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({
      name: 'f29_formulario',
      arguments: { periodo: '2026-05' },
    });
    const parsed = JSON.parse(toolText(res)) as {
      periodo: string;
      fuente: string;
      tienePropuesta: boolean;
      grupos: { debitos: { codigo: string }[]; creditos: { codigo: string }[] };
    };
    expect(parsed).toMatchObject({ periodo: '2026-05', fuente: 'propuesta', tienePropuesta: true });
    expect(parsed.grupos.debitos.map((l) => l.codigo)).toEqual(['503']);
    expect(parsed.grupos.creditos.map((l) => l.codigo)).toEqual(['511']);
    expect(toolText(res)).not.toContain('PII-MARKER-XYZ'); // listCodBase never surfaces

    // f29_formulario is read-only.
    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === 'f29_formulario')?.annotations?.readOnlyHint).toBe(true);
  });

  it('f29_pdf writes the file and returns ONLY the descriptor — never the PDF bytes', async () => {
    const estado = {
      metaData: { errors: null },
      data: [
        {
          estadoDeclaracionId: 1,
          estado: 'Vigente',
          folio: 7654321,
          declFechaCreacion: '12/06/2026',
          monto: 880000,
          codigo: 987654321, // = the servlet's codInt (ADR-022)
        },
      ],
    };
    // A body whose bytes would be unmistakable if they ever leaked into the tool result.
    const PDF_MARKER = '%PDF-1.4 PDF-BYTES-MARKER-XYZ';
    const runtime: Runtime = {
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
            url.includes('getDeclaracionConEstados') ? estado : { metaData: {}, data: null },
          requestBinary: () => ({
            status: 200,
            contentType: 'application/pdf',
            bytes: new TextEncoder().encode(PDF_MARKER),
          }),
        },
      }),
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);

    const res = await client.callTool({
      name: 'f29_pdf',
      arguments: { periodo: '2026-05', directorio: '/tmp/x' },
    });
    const parsed = JSON.parse(toolText(res)) as {
      folio: number;
      documentos: { tipo: string; path: string; bytes: number }[];
    };

    expect(parsed.folio).toBe(7654321);
    expect(parsed.documentos[0]?.path).toBe('/tmp/x/f29-202605-compacto-7654321.pdf');
    expect(parsed.documentos[0]?.bytes).toBe(PDF_MARKER.length);
    // The whole point (ADR-006 / ADR-022): the document's CONTENT never reaches the model.
    expect(toolText(res)).not.toContain('PDF-BYTES-MARKER-XYZ');
    // …but it did land on disk.
    expect(
      (runtime.files as testing.InMemoryFileSink).files.get(
        '/tmp/x/f29-202605-compacto-7654321.pdf',
      ),
    ).toBeDefined();

    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === 'f29_pdf')?.annotations?.readOnlyHint).toBe(true);
  });
});

describe('@albertomarturelo/sii-mcp f29 submit tools (in-memory client, fake runtime, no SII)', () => {
  function submitRuntime(vigente = false): { runtime: Runtime; urls: string[] } {
    const urls: string[] = [];
    const runtime: Runtime = {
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
                  vigente || anterior
                    ? [{ estadoDeclaracionId: 1, estado: 'Vigente', folio: 5 }]
                    : [],
              };
            return {
              metaData: { errors: null },
              data: { listCodPropuestos: [{ codigo: '538', valor: '190000' }] },
            };
          },
        },
      }),
    };
    return { runtime, urls };
  }

  it('declares the write honestly: the preview writes a borrador, the submit is destructive', async () => {
    const { runtime } = submitRuntime();
    const client = await connect(runtime);
    const { tools } = await client.listTools();
    const preview = tools.find((t) => t.name === 'f29_submit_preview')!;
    expect(preview.annotations?.readOnlyHint).toBe(false);
    expect(preview.annotations?.destructiveHint).toBe(false);
    expect(preview.description).toContain('borrador «Guardada»');
    const submit = tools.find((t) => t.name === 'f29_submit')!;
    expect(submit.annotations?.destructiveHint).toBe(true);
    expect(submit.description).toContain('VALOR LEGAL');
    expect(submit.description).toContain('puede estar incompleta');
    expect(submit.inputSchema.required).toEqual(
      expect.arrayContaining(['periodo', 'confirmar', 'total']),
    );
  });

  it('f29_submit without confirmar=true is refused before any SII call', async () => {
    const { runtime, urls } = submitRuntime();
    const client = await connect(runtime);
    await testing.seedSession(runtime);
    const res = await client.callTool({
      name: 'f29_submit',
      arguments: { periodo: '2026-10', total: 0 },
    });
    expect(isError(res)).toBe(true);
    expect(urls).toEqual([]);
  });

  it('sinMovimiento refuses a período SII has a propuesta for (#221)', async () => {
    const { runtime, urls } = submitRuntime();
    const client = await connect(runtime);
    await testing.seedSession(runtime);
    const res = await client.callTool({
      name: 'f29_submit_preview',
      arguments: { periodo: '2026-10', sinMovimiento: true },
    });
    expect(isError(res)).toBe(true);
    expect(toolText(res)).toContain('SII tiene una propuesta');
    expect(urls).not.toContain('enviarDatosFlujo');
  });

  it('f29_submit refuses a período already Vigente, with a structured sii_error', async () => {
    const { runtime, urls } = submitRuntime(true);
    const client = await connect(runtime);
    await testing.seedSession(runtime);
    const res = await client.callTool({
      name: 'f29_submit',
      arguments: { periodo: '2026-10', confirmar: true, total: 0 },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.parse(toolText(res))).toMatchObject({ type: 'sii_error' });
    expect(toolText(res)).toContain('rectificatoria');
    expect(urls).toEqual(['getDeclaracionConEstados']);
  });

  it('f29_formulario with fuente "presentada" returns the filed form by folio, no identity', async () => {
    const runtime: Runtime = {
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
    };
    const client = await connect(runtime);
    await testing.seedSession(runtime);
    const res = await client.callTool({
      name: 'f29_formulario',
      arguments: { periodo: '2026-01', fuente: 'presentada' },
    });
    expect(isError(res)).toBe(false);
    expect(JSON.parse(toolText(res))).toMatchObject({
      fuente: 'presentada',
      folio: 9000000002,
      estado: 'Vigente',
      fechaPresentacion: '20/02/2026',
      corrigeFolio: 9000000001,
      total: 12345,
      folios: [{ folio: 9000000001 }, { folio: 9000000002 }],
    });
    expect(toolText(res)).not.toContain('PII-MARKER-XYZ');
    expect(toolText(res)).not.toContain('192.0.2.1');

    const malo = await client.callTool({
      name: 'f29_formulario',
      arguments: { periodo: '2026-01', folio: 123 },
    });
    expect(isError(malo)).toBe(true);
    expect(JSON.parse(toolText(malo))).toMatchObject({ type: 'validation' });

    const contradictorio = await client.callTool({
      name: 'f29_formulario',
      arguments: { periodo: '2026-01', fuente: 'propuesta', folio: 9000000002 },
    });
    expect(isError(contradictorio)).toBe(true);
    expect(JSON.parse(toolText(contradictorio))).toMatchObject({ type: 'validation' });

    const { tools } = await client.listTools();
    const desc = tools.find((t) => t.name === 'f29_formulario')!.description!;
    expect(desc).toContain('presentada');
    expect(desc).toContain('No dice si se pagó');
  });
});
