import { describe, it, expect, vi } from 'vitest';
import { FakePortalSession } from '../adapters/fake/index.js';
import type { TextRequest } from '../seams/index.js';
import { PeticionesError } from '../errors/index.js';
import { Rut } from '../rut/index.js';
import { fetchMaterias, fetchPeticiones } from './peticiones.js';
import {
  GWT_SERVER_FAILURE,
  encodeEx,
  encodeMateriasOk,
  encodeOk,
  permutationJs,
  type PetSpec,
} from './__fixtures__/gwt-encode.js';

// Synthetic data only (no SII, no real PII): subject RUT 20.000.042-0.
const RUT = Rut.parse('20000042-0');

const T = (iso: string): number => new Date(iso).getTime();

const ONE_PETITION: PetSpec[] = [
  {
    numero: 900123,
    folio: '77312345678',
    estadoId: 4500001,
    materiaGlosa: 'Solicitud sintética de prueba',
    estados: [
      // out of chronological order to exercise the sort (latest first)
      { glosa: 'Petición Recepcionada por el SII', fechaMs: T('2026-01-10T09:00:00Z') },
      {
        glosa: 'Peticion en espera de Antecedentes',
        fechaMs: T('2026-01-20T09:00:00Z'),
        nota: 'Falta adjuntar documento sintético.',
      },
      // functionary PII in the label must be stripped
      {
        glosa: 'Petición Asignada para Revisión (Subrogancia Informal [NOMBRE SINTETICO])',
        fechaMs: T('2026-01-15T09:00:00Z'),
      },
    ],
  },
];

const sessionReturning = (fn: (url: string, opts?: TextRequest) => string) =>
  new FakePortalSession({ requestText: (url, opts) => fn(url, opts) });

describe('peticiones facade (fakes, no SII)', () => {
  it('decodes + curates a petition: numero, folio, materia, timeline (latest-first), PII stripped', async () => {
    const session = sessionReturning((url) =>
      url.endsWith('/peticion') ? encodeOk(ONE_PETITION) : '',
    );
    const res = await fetchPeticiones(session, { rut: RUT });

    expect(res.rut).toBe('20000042-0');
    expect(res.peticiones).toHaveLength(1);
    const p = res.peticiones[0]!;
    expect(p.numero).toBe(900123);
    expect(p.folio).toBe('77312345678');
    expect(p.materia).toBe('Solicitud sintética de prueba');
    // sorted latest-first: espera (20th) > revisión (15th) > recepcionada (10th)
    expect(p.timeline.map((e) => e.estado)).toEqual([
      'Peticion en espera de Antecedentes',
      'Petición Asignada para Revisión', // functionary suffix stripped
      'Petición Recepcionada por el SII',
    ]);
    expect(p.estadoActual).toBe('Peticion en espera de Antecedentes');
    expect(p.timeline[0]!.mensaje).toBe('Falta adjuntar documento sintético.');
    expect(p.timeline[0]!.fecha).toBe('2026-01-20T09:00:00.000Z');
    expect(p.timeline[1]!.mensaje).toBeNull();
  });

  it('keeps the numero when the petición moves to a new estado (#191)', async () => {
    const read = async (estadoId: number): Promise<number> => {
      const body = encodeOk([{ ...ONE_PETITION[0]!, estadoId }]);
      const res = await fetchPeticiones(
        sessionReturning(() => body),
        { rut: RUT },
      );
      return res.peticiones[0]!.numero;
    };
    // The id of the latest estado (etptId) changes on every transition; petcId does not.
    expect(await read(4500001)).toBe(900123);
    expect(await read(4500002)).toBe(900123);
  });

  it('keeps SII order between estados of one instant: the first is the one in force', async () => {
    const fechaMs = T('2026-01-25T09:00:00Z');
    const estados = [
      { glosa: 'Petición Cerrada', fechaMs },
      { glosa: 'Petición Generada', fechaMs },
      { glosa: 'Petición Recepcionada por el SII', fechaMs: T('2026-01-10T09:00:00Z') },
    ];
    const session = sessionReturning(() => encodeOk([{ ...ONE_PETITION[0]!, estados }]));
    const p = (await fetchPeticiones(session, { rut: RUT })).peticiones[0]!;
    expect(p.estadoActual).toBe('Petición Cerrada');
    expect(p.timeline.map((e) => e.estado)).toEqual(estados.map((e) => e.glosa));
  });

  it('fails loud on a petición without its id, never an empty list', async () => {
    const session = sessionReturning(() => encodeOk([{ ...ONE_PETITION[0]!, numero: null }]));
    await expect(fetchPeticiones(session, { rut: RUT })).rejects.toThrow(/scraper roto/);
  });

  it.each([null, '', '  '])('reads a missing folio (%j) as null', async (folio) => {
    const session = sessionReturning(() => encodeOk([{ ...ONE_PETITION[0]!, folio }]));
    const res = await fetchPeticiones(session, { rut: RUT });
    expect(res.peticiones[0]!.folio).toBeNull();
  });

  it('sends a cold GWT-RPC POST with the module base header + body-RUT', async () => {
    const session = sessionReturning((url) => (url.endsWith('/peticion') ? encodeOk([]) : ''));
    await fetchPeticiones(session, { rut: RUT });
    const req = session.lastTextRequest!;
    expect(req.url).toContain('/sispadinternet/peticion');
    expect(req.options?.method).toBe('POST');
    expect(req.options?.headers?.['X-GWT-Module-Base']).toContain('sispadinternet');
    // rut body (20000042) rides the request; the token is a placeholder
    expect(req.options?.body).toContain('|20000042|');
    expect(req.options?.body).toMatch(/^5\|0\|7\|/);
  });

  it('returns an empty list for a taxpayer with no petitions (not an error)', async () => {
    const session = sessionReturning(() => encodeOk([]));
    const res = await fetchPeticiones(session, { rut: RUT });
    expect(res.peticiones).toEqual([]);
  });

  it('surfaces a //EX business error verbatim as PeticionesError', async () => {
    const session = sessionReturning(() => encodeEx('El contribuyente no tiene acceso a SISPAD.'));
    await expect(fetchPeticiones(session, { rut: RUT })).rejects.toThrow(PeticionesError);
    await expect(fetchPeticiones(session, { rut: RUT })).rejects.toThrow(
      /no tiene acceso a SISPAD/,
    );
  });

  it('fails loud ("scraper roto") on an unexpected non-//OK body', async () => {
    const session = sessionReturning(() => '<html>login</html>');
    await expect(fetchPeticiones(session, { rut: RUT })).rejects.toThrow(/scraper roto/);
  });
});

describe('materias facade (fakes, no SII)', () => {
  const DOS = [
    { codigo: 902, glosa: 'Materia sintética B' },
    { codigo: 901, glosa: 'Materia sintética A' },
  ];

  it('returns código (matrId, not matrIdPadre) and glosa, in SII order', async () => {
    const session = sessionReturning(() => encodeMateriasOk(DOS));
    expect(await fetchMaterias(session)).toEqual({ materias: DOS });
  });

  it('sends the observed read, to its own endpoint and with its own policy', async () => {
    const session = sessionReturning(() => encodeMateriasOk(DOS));
    await fetchMaterias(session);
    const req = session.lastTextRequest!;
    expect(req.url).toMatch(/\/sispadinternet\/materia$/);
    expect(req.options?.method).toBe('POST');
    expect(req.options?.body).toMatch(
      /^5\|0\|4\|https:[^|]*\/sispadinternet\/\|0BEB614338A02B77ADB5DA2E040CCD3B\|cl\.sii\.[\w.]+\.ServiceMateria\|allMateriasExternas\|1\|2\|3\|4\|0\|$/,
    );
  });

  it('leaves out materia 15, as the SII form does', async () => {
    const session = sessionReturning(() =>
      encodeMateriasOk([...DOS, { codigo: 15, glosa: 'Materia sintética oculta' }]),
    );
    expect((await fetchMaterias(session)).materias).toEqual(DOS);
  });

  it.each([
    ['an empty catalog', []],
    ['a materia without código', [...DOS, { codigo: null, glosa: 'Materia sintética' }]],
    ['a materia without glosa', [...DOS, { codigo: 903, glosa: null }]],
    ['a materia with a blank glosa', [...DOS, { codigo: 903, glosa: '  ' }]],
  ])('fails loud on %s', async (_, materias) => {
    const session = sessionReturning(() => encodeMateriasOk(materias));
    await expect(fetchMaterias(session)).rejects.toThrow(/scraper roto/);
  });
});

// The hash lives in the module, so each case starts from a fresh one.
describe('policy self-heal (fakes, no SII)', () => {
  const PERM = 'A'.repeat(32);
  const NUEVA = { materia: 'C'.repeat(32), peticion: 'D'.repeat(32) };
  const MATERIAS = [{ codigo: 901, glosa: 'Materia sintética A' }];
  const fresh = async () => {
    vi.resetModules();
    return import('./peticiones.js');
  };
  /** SISPAD with `policies` in force; every other hash gets its 500 text. */
  const sispad = (policies: Record<string, string>, js = permutationJs(policies)) => {
    const calls: string[] = [];
    const session = sessionReturning((url, opts) => {
      const path = url.split('/').at(-1)!;
      calls.push(path);
      if (path === 'sispadinternet.nocache.js') return `select('${PERM}')`;
      if (path === `${PERM}.cache.html`) return js;
      if (!opts?.body?.includes(`|${policies[path]}|`)) return GWT_SERVER_FAILURE;
      return path === 'materia' ? encodeMateriasOk(MATERIAS) : encodeOk(ONE_PETITION);
    });
    return { session, calls };
  };
  const RELEE = ['sispadinternet.nocache.js', `${PERM}.cache.html`];

  it('re-reads its own policy, resends once and keeps it, per service', async () => {
    const facade = await fresh();
    const { session, calls } = sispad(NUEVA);
    expect((await facade.fetchMaterias(session)).materias).toEqual(MATERIAS);
    expect(calls).toEqual(['materia', ...RELEE, 'materia']);
    await facade.fetchMaterias(session); // the healed hash is kept
    expect(calls).toHaveLength(5);
    // peticiones has its own stale hash and heals to its own policy
    expect((await facade.fetchPeticiones(session, { rut: RUT })).peticiones).toHaveLength(1);
    expect(calls.slice(5)).toEqual(['peticion', ...RELEE, 'peticion']);
  });

  it('does not resend when the policy did not change: the failure is SII’s, with its text', async () => {
    const facade = await fresh();
    const vigente = { materia: '0BEB614338A02B77ADB5DA2E040CCD3B' };
    const { calls } = sispad(vigente);
    const session = sessionReturning((url) => {
      calls.push(url.split('/').at(-1)!);
      if (url.endsWith('.nocache.js')) return `select('${PERM}')`;
      return url.endsWith('.cache.html') ? permutationJs(vigente) : GWT_SERVER_FAILURE;
    });
    await expect(facade.fetchMaterias(session)).rejects.toThrow(/The call failed on the server/);
    expect(calls).toEqual(['materia', ...RELEE]);
  });

  it('gives SII’s text when the permutation cannot be read, without resending', async () => {
    const facade = await fresh();
    const { session, calls } = sispad(NUEVA, '<html>otra cosa</html>');
    await expect(facade.fetchMaterias(session)).rejects.toThrow(/The call failed on the server/);
    expect(calls).toEqual(['materia', ...RELEE]);
  });

  it('stops after one resend, and does not keep a policy SII refused', async () => {
    const facade = await fresh();
    const { session, calls } = sispad(NUEVA, permutationJs({ materia: 'E'.repeat(32) }));
    await expect(facade.fetchMaterias(session)).rejects.toThrow(/The call failed on the server/);
    expect(calls).toEqual(['materia', ...RELEE, 'materia']);
    await expect(facade.fetchMaterias(session)).rejects.toThrow(/The call failed on the server/);
    expect(calls).toHaveLength(8); // read again from the known hash, not from the refused one
  });
});
