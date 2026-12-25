import { afterEach, describe, expect, it } from 'vitest';
import {
  FakePortalDriver,
  type FakeSessionScript,
  FixedClock,
  InMemoryFileSink,
  InMemoryKeyValueStore,
  RecordingAuditSink,
} from '../adapters/fake/index.js';
import { writeSession } from '../auth/index.js';
import { ErutError, NotAuthenticatedError, SessionExpiredError } from '../errors/index.js';
import { initOperateState, setOperatingRut } from '../identity/index.js';
import {
  cedula,
  crepText,
  listado,
  OTRO_USUARIO,
  PDF,
  SOLICITANTE,
  USUARIA,
} from '../portal/__fixtures__/crep.js';
import { ERUT_READ_LAYOUT, ERUT_WRITE_LAYOUT } from '../portal/erut-schema.js';
import { clearGwtPermutations, Gwt7Codec, type Gwt7Node } from '../portal/gwt.js';
import type { BinaryRequest, Runtime } from '../seams/index.js';
import { erutList, erutPdf } from './erut.js';

// Synthetic data (no SII, no real PII): persona 20.000.042-0, empresa 77.777.777-7.
const SELF = '20000042-0';
const EMPRESA = '77777777-7';
const DIR = '/tmp/docs';

interface Llamadas {
  readonly posts: string[];
  readonly pdfs: BinaryRequest[];
}

function makeRuntime(
  answer: string,
  over: Partial<FakeSessionScript> = {},
): { rt: Runtime; files: InMemoryFileSink; calls: Llamadas } {
  const files = new InMemoryFileSink();
  const calls: Llamadas = { posts: [], pdfs: [] };
  const text = crepText(answer);
  const rt: Runtime = {
    clock: new FixedClock(new Date('2026-12-24T12:00:00Z')),
    audit: new RecordingAuditSink(),
    store: new InMemoryKeyValueStore(),
    files,
    portal: new FakePortalDriver({
      restoreSession: {
        datos: () => ({ contribuyente: { rut: 20000042, dv: '0', nombres: 'Persona' } }),
        requestText: (url, opts) => {
          if (url.endsWith('/crepInternet/facade')) calls.posts.push(opts?.body ?? '');
          return text(url, opts)!;
        },
        requestBinary: (_url, opts) => {
          calls.pdfs.push(opts ?? {});
          return {
            status: 200,
            contentType: 'application/pdf; name="100000000001.pdf"',
            bytes: PDF,
          };
        },
        ...over,
      },
    }),
  };
  return { rt, files, calls };
}

async function seed(rt: Runtime): Promise<void> {
  await writeSession(rt.store, { rut: SELF, cookies: ['c'], savedAt: '2026-12-24T12:00:00Z' });
  await initOperateState(rt.store, {
    selfRut: SELF,
    accountType: 'persona',
    operable: [
      { rut: SELF, razonSocial: 'Persona Sintética', isSelf: true },
      { rut: EMPRESA, razonSocial: 'Empresa Sintética SpA', isSelf: false },
    ],
  });
}

const audits = (rt: Runtime) => (rt.audit as RecordingAuditSink).entries;
// Three series: two usuarios, and one cédula without.
const VARIAS = listado([
  cedula(),
  cedula({ serie: '100000000002', estado: 1, fecha: '01/02/2023', usuario: OTRO_USUARIO }),
  cedula({ serie: '100000000003', estado: 2, origen: 0, fecha: null, usuario: null }),
]);
/** Any trace of a person: the names and RUT bodies of both usuarios and of the solicitante. */
const PERSONA = /SINTETICA|Usuaria|INVENTADO|AJENO|22222222|33333333|44444444/;

afterEach(() => clearGwtPermutations());

describe('erutList (ADR-040; fakes, synthetic data, no SII)', () => {
  it('con-datos: every cédula with its estado and its own usuario, never the solicitante', async () => {
    const { rt } = makeRuntime(VARIAS);
    await seed(rt);
    const r = await erutList(rt);
    expect(r).toEqual({
      rut: SELF,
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
        {
          serie: '100000000002',
          estado: 'invalidada_por_contribuyente',
          origen: 'CEDULA',
          fechaEmision: '2023-02-01',
          descargable: false,
          usuarioNombre: 'OTRO USUARIO INVENTADO',
          usuarioRut: '33333333-3',
        },
        {
          serie: '100000000003',
          estado: 'invalidada_por_sii',
          origen: 'COMPROBANTE',
          fechaEmision: null,
          descargable: false,
          usuarioNombre: null,
          usuarioRut: null,
        },
      ],
    });
    for (const v of Object.values(SOLICITANTE).filter((x) => x !== SOLICITANTE.dv)) {
      expect(JSON.stringify(r)).not.toContain(String(v));
    }
  });

  it.each([
    ['no apellido materno', { ...USUARIA, materno: null }, 'Usuaria SINTETICA', '22222222-2'],
    ['a blank name', { rut: 22222222, dv: '2', nombres: ' ' }, null, '22222222-2'],
    ['no RUT', { ...USUARIA, rut: null }, 'Usuaria SINTETICA Uno', null],
    ['no DV', { ...USUARIA, dv: null }, 'Usuaria SINTETICA Uno', null],
    ['a DV that fails Mod-11', { ...USUARIA, dv: '9' }, 'Usuaria SINTETICA Uno', null],
  ])('a usuario with %s is null in that part, never an error', async (_w, usuario, nombre, rut) => {
    const { rt } = makeRuntime(listado([cedula({ usuario })]));
    await seed(rt);
    const [c] = (await erutList(rt)).cedulas;
    expect(c).toMatchObject({ usuarioNombre: nombre, usuarioRut: rut });
  });

  it.each([
    ['another RUT', { ...USUARIA, rut: OTRO_USUARIO.rut }],
    ['another DV', { ...USUARIA, dv: 'SINTETICA' }],
    ['no RUT', { ...USUARIA, rut: null }],
  ])('a name whose own object carries %s is not returned, and the RUT stands', async (_w, p) => {
    const { rt } = makeRuntime(listado([cedula({ persona: p })]));
    await seed(rt);
    const [c] = (await erutList(rt)).cedulas;
    expect(c).toMatchObject({ usuarioNombre: null, usuarioRut: '22222222-2' });
  });

  it('audits no person: neither name nor RUT', async () => {
    const { rt } = makeRuntime(VARIAS);
    await seed(rt);
    await erutList(rt);
    expect(audits(rt)).toEqual([
      expect.objectContaining({ action: 'erut_list', result: 'ok', count: 3, vigentes: 1 }),
    ]);
    expect(JSON.stringify(audits(rt))).not.toMatch(PERSONA);
  });

  it("asks only for the principal's own RUT, through the read method", async () => {
    const { rt, calls } = makeRuntime(listado([]));
    await seed(rt);
    await erutList(rt);
    expect(calls.posts).toHaveLength(1);
    const codec = new Gwt7Codec(
      { write: ERUT_WRITE_LAYOUT, read: ERUT_READ_LAYOUT },
      {},
      (m) => new Error(m),
    );
    const call = codec.decodeRequest(calls.posts[0]!);
    expect(call.method).toBe('getDuplicadosCedulas');
    const [representante, contribuyente, dv] = call.params.map((p) => p.value);
    expect(dv).toBe('0');
    // The contribuyente is one object, sent once and then as a back-reference, as SII's client does.
    expect((representante as Gwt7Node).values[3]).toBe(contribuyente);
    expect((representante as Gwt7Node).values[2]).toEqual(contribuyente);
  });

  it('vacio: an empty list is an answer', async () => {
    const { rt } = makeRuntime(listado([]));
    await seed(rt);
    expect(await erutList(rt)).toEqual({ rut: SELF, cedulas: [] });
  });

  it.each([
    ['an unknown estado', listado([cedula({ estado: 3 })])],
    ['an unknown origen', listado([cedula({ origen: 7 })])],
    ["another taxpayer's row", listado([cedula({ rut: 11111111, dv: '1' })])],
    ['a serie that is not one', listado([cedula({ serie: '../x' })])],
    ['a fecha of another shape', listado([cedula({ fecha: '2024-03-05' })])],
    [
      'a changed layout',
      listado([cedula()], {
        layout: { ...ERUT_READ_LAYOUT, 'cl.sii.sdi.ctr.crep.to.CedulaPapelTo': 'siosss' },
      }),
    ],
    ['a body that is not GWT', '<html>error</html>'],
  ])('inesperado: %s is an error that leaks no value', async (_what, answer) => {
    const { rt } = makeRuntime(answer);
    await seed(rt);
    const e = await erutList(rt).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErutError);
    expect((e as Error).message).toContain('el listado de e-RUT');
    expect((e as Error).message).not.toMatch(/\d{7}|\.\.\/x/);
    expect((e as Error).message).not.toMatch(PERSONA);
  });

  it("surfaces SII's own refusal verbatim", async () => {
    const { rt } = makeRuntime(listado([], { codigo: 1, texto: 'Servicio no disponible' }));
    await seed(rt);
    await expect(erutList(rt)).rejects.toThrow('Servicio no disponible');
  });

  it('sesion-muerta: without a proven principal, the e-RUT app is never asked', async () => {
    const { rt, calls } = makeRuntime(VARIAS, {
      requestText: (url) => {
        if (url.includes('crepInternet')) calls.posts.push(url);
        throw new SessionExpiredError();
      },
    });
    await seed(rt);
    await expect(erutList(rt)).rejects.toBeInstanceOf(SessionExpiredError);
    expect(calls.posts).toEqual([]);
    expect(audits(rt)).toEqual([
      expect.objectContaining({ action: 'erut_list', result: 'failed' }),
    ]);
  });

  it('refuses a representing pointer before contacting SII, and needs a session', async () => {
    const { rt, calls } = makeRuntime(VARIAS);
    await expect(erutList(rt)).rejects.toBeInstanceOf(NotAuthenticatedError);
    await seed(rt);
    await setOperatingRut(rt.store, EMPRESA);
    await expect(erutList(rt)).rejects.toBeInstanceOf(ErutError);
    await expect(erutPdf(rt, { directorio: DIR })).rejects.toBeInstanceOf(ErutError);
    expect(calls.posts).toEqual([]);
  });
});

describe('erutPdf (ADR-040)', () => {
  it('downloads the only vigente one and returns a descriptor, never the bytes', async () => {
    const { rt, files, calls } = makeRuntime(VARIAS);
    await seed(rt);
    const doc = await erutPdf(rt, { directorio: DIR });
    const path = `${DIR}/erut-${SELF}-100000000001.pdf`;
    expect(doc).toEqual({
      rut: SELF,
      serie: '100000000001',
      origen: 'CEDULA',
      fechaEmision: '2024-03-05',
      path,
      archivo: `erut-${SELF}-100000000001.pdf`,
      bytes: PDF.length,
      contentType: 'application/pdf',
    });
    expect(files.files.get(path)).toEqual(PDF);
    expect(calls.pdfs).toHaveLength(1);
    expect(calls.pdfs[0]).toMatchObject({
      method: 'POST',
      body: 'r=20000042&d=0&s=100000000001&o=CEDULA',
    });
  });

  it('audits the RUT and the counts: no serie, no path', async () => {
    const { rt } = makeRuntime(VARIAS);
    await seed(rt);
    await erutPdf(rt, { directorio: DIR });
    expect(audits(rt)).toHaveLength(1);
    expect(audits(rt)[0]).toMatchObject({
      action: 'erut_pdf',
      result: 'ok',
      rut: SELF,
      count: 3,
      vigentes: 1,
    });
    expect(JSON.stringify(audits(rt))).not.toMatch(/10000000000|\/tmp/);
    expect(JSON.stringify(audits(rt))).not.toMatch(PERSONA);
  });

  it.each([
    ['several vigentes', [cedula(), cedula({ serie: '100000000002' })], undefined, /Hay 2 e-RUT/],
    ['none vigente', [cedula({ estado: 1 })], undefined, /no tiene una e-RUT vigente/],
    ['none at all', [], undefined, /no registra e-RUT/],
    ['a serie not listed', [cedula()], '999', /no lista una e-RUT/],
    ['an invalidated serie', [cedula({ estado: 2 })], '100000000001', /invalidada por el SII/],
  ])('refuses locally, before pdfGen: %s', async (_what, filas, serie, message) => {
    const { rt, calls } = makeRuntime(listado(filas));
    await seed(rt);
    const e = await erutPdf(rt, {
      directorio: DIR,
      ...(serie === undefined ? {} : { serie }),
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErutError);
    expect((e as Error).message).toMatch(message);
    expect((e as Error).message).not.toMatch(PERSONA);
    expect(calls.pdfs).toEqual([]);
  });

  it.each([
    ['none', { usuario: null }],
    ['an invalid RUT', { usuario: { ...USUARIA, dv: '9' } }],
    ['a name of someone else', { persona: OTRO_USUARIO }],
  ])('downloads whatever the usuario is: %s', async (_what, fila) => {
    const { rt } = makeRuntime(listado([cedula(fila)]));
    await seed(rt);
    const doc = await erutPdf(rt, { directorio: DIR });
    expect(doc.bytes).toBe(PDF.length);
    expect(JSON.stringify(doc)).not.toMatch(PERSONA);
  });

  it('takes the serie asked for when several are vigentes', async () => {
    const { rt } = makeRuntime(listado([cedula(), cedula({ serie: '100000000002' })]));
    await seed(rt);
    expect((await erutPdf(rt, { directorio: DIR, serie: '100000000002' })).serie).toBe(
      '100000000002',
    );
  });

  it('inesperado: an answer that is not a PDF writes nothing', async () => {
    const { rt, files } = makeRuntime(VARIAS, {
      requestBinary: () => ({
        status: 400,
        contentType: 'text/html',
        bytes: new TextEncoder().encode('<html>error</html>'),
      }),
    });
    await seed(rt);
    await expect(erutPdf(rt, { directorio: DIR })).rejects.toBeInstanceOf(ErutError);
    expect(files.files.size).toBe(0);
  });
});
