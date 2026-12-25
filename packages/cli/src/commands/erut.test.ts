import { afterEach, describe, expect, it, vi } from 'vitest';
import { testing, type Runtime } from '@albertomarturelo/sii-core';
import { buildProgram } from '../program.js';
import { datos, fakePrompters, run, runJson, seed } from '../test-helpers.js';

// A synthetic crepInternet listing (no SII, no PII) for 11.111.111-1: serie 100000000001, vigente,
// emitida 05/03/2024, usuaria 22.222.222-2, solicitante 44.444.444-4. A literal because the encoder
// is core-test-internal (`encodeOk7`).
const LISTADO =
  '//OK[0,0,0,0,0,0,0,"BUxWO",11,0,0,0,0,19,0,0,0,0,0,0,0,0,0,7,0,0,0,18,17,13,0,0,0,0,0,0,0,0,"Cpisc",11,0,0,0,0,16,0,0,0,0,0,0,0,0,0,6,0,0,0,15,14,13,12,"BUxWO",11,"Cpisc",11,0,"qYrH",11,0,0,1,10,0,0,0,0,0,9,0,0,0,0,0,0,8,7,6,0,0,5,0,0,0,0,0,0,4,1,3,0,0,0,2,1,["cl.sii.sdi.ctr.crep.to.ResponseTo/1","cl.sii.sdi.ctr.crep.to.enums.CodErrorEnum/1","java.util.ArrayList/1","cl.sii.sdi.ctr.crep.to.CedulaPapelTo/1","1","4","2","cl.sii.sdi.ctr.crep.to.enums.EstadoCedulaPapelEnum/1","05/03/2024","cl.sii.sdi.ctr.crep.to.enums.OrigenEnum/1","java.lang.Long/1","100000000001","cl.sii.sdi.ctr.crep.to.ContribuyenteTo/1","FICTICIO","AJENO","SOLICITANTE","Uno","SINTETICA","Usuaria"],0,7]';
const PDF = new TextEncoder().encode('%PDF-1.4 sintetico');

function makeRuntime(): Runtime {
  return {
    clock: new testing.FixedClock(new Date('2026-12-24T12:00:00Z')),
    audit: new testing.RecordingAuditSink(),
    store: new testing.InMemoryKeyValueStore(),
    files: new testing.InMemoryFileSink(),
    portal: new testing.FakePortalDriver({
      restoreSession: {
        datos,
        requestText: (url, opts) => {
          if (!url.includes('/crepInternet/')) return undefined as unknown as string;
          if (opts?.method !== 'GET') return LISTADO;
          return url.endsWith('crep.nocache.js')
            ? "x='EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE'"
            : "function A(){B.call(this,c(),'facade','55555555555555555555555555555555',d)}" +
                "a1='cl.sii.sdi.ctr.crep.to.RepresentanteSociedadTo/1';a2='java.lang.Long/2';" +
                "a3='java.lang.String/3';";
        },
        requestBinary: () => PDF,
      },
    }),
  };
}

afterEach(() => vi.restoreAllMocks());

/** Run `erut pdf --open` with a scripted opener, capturing both streams. */
async function pdfOpen(open: (path: string) => Promise<void>): Promise<{ o: string; e: string }> {
  const rt = makeRuntime();
  await seed(rt);
  let o = '';
  let e = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((c) => ((o += String(c)), true));
  vi.spyOn(process.stderr, 'write').mockImplementation((c) => ((e += String(c)), true));
  const program = buildProgram(rt, fakePrompters(''), open);
  await program.parseAsync(['node', 'sii', 'erut', 'pdf', '--out', '/tmp/x', '--open']);
  return { o, e };
}

describe('sii erut (fake runtime, no SII)', () => {
  it('list: JSON by default, readable with --human', async () => {
    const rt = makeRuntime();
    await seed(rt);
    expect(await runJson(rt, 'erut', 'list')).toEqual({
      rut: '11111111-1',
      cedulas: [
        {
          serie: '100000000001',
          estado: 'vigente',
          origen: 'CEDULA',
          fechaEmision: '2024-03-05',
          descargable: true,
          usuarioNombre: 'Usuaria SINTETICA Uno',
          usuarioRut: '22222222-2',
        },
      ],
    });
    const human = await run(rt, 'erut', 'list');
    expect(human).toContain('serie=100000000001  VIGENTE');
    expect(human).toContain('usuario: Usuaria SINTETICA Uno  RUT 22.222.222-2');
    expect(human).not.toContain('SOLICITANTE');
  });

  it('pdf: returns the path; the viewer opens only with --open', async () => {
    const rt = makeRuntime();
    await seed(rt);
    const doc = (await runJson(rt, 'erut', 'pdf', '--out', '/tmp/x')) as { path: string };
    expect(doc.path).toBe('/tmp/x/erut-11111111-1-100000000001.pdf');

    const opened: string[] = [];
    await pdfOpen((p) => (opened.push(p), Promise.resolve()));
    expect(opened).toEqual([doc.path]);
  });

  it('pdf --open: a viewer that fails is a warning on STDERR, and the JSON stands', async () => {
    const { o, e } = await pdfOpen(() => Promise.reject(new Error('sin visor')));
    expect((JSON.parse(o) as { bytes: number }).bytes).toBe(PDF.length);
    expect(e).toContain('no se pudo abrir (sin visor)');
  });
});
