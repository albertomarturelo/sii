// Test-only GWT-RPC ENCODER (excluded from dist via __fixtures__). Produces synthetic,
// PII-free `//OK[…]` responses that exercise the real in-house decoder (`../gwt.ts`) — the
// inverse of the reader, driven by the SAME `GWT_SCHEMA`, so a schema change can't silently
// desync the fixtures. Only the curated fields are populated; every other field is the
// op's zero form (null / 0 / long-0 / empty collection).
import { GWT_SCHEMA } from '../gwt-schema.js';

const CN = {
  petArray: '[Lcl.sii.sdi.difsj.sispad.to.PeticionTo;/1',
  pet: 'cl.sii.sdi.difsj.sispad.to.PeticionTo',
  estado: 'cl.sii.sdi.difsj.sispad.to.EstadoPeticionTo',
  materiaArray: '[Lcl.sii.sdi.difsj.sispad.to.MateriaTo;',
  materia: 'cl.sii.sdi.difsj.sispad.to.MateriaTo',
  integer: 'java.lang.Integer',
  timestamp: 'java.sql.Timestamp',
  arrayList: 'java.util.ArrayList',
} as const;
const sig = (className: string): string => `${className}/1`;

export interface EstadoSpec {
  readonly glosa: string;
  readonly fechaMs: number | null;
  readonly nota?: string | null;
}
export interface PetSpec {
  /** `petcId`; null => a row without its id (a changed shape). */
  readonly numero: number | null;
  /** `petcFolio`; omitted => null on the wire. */
  readonly folio?: string | null;
  /** `etptId`, the id of the latest estado. Always written, and refused when equal to
   *  `numero`, so reading it as the número fails the tests (#191). */
  readonly estadoId?: number;
  readonly materiaGlosa: string | null;
  readonly estados: readonly EstadoSpec[];
}

// Curated field positions (must mirror portal/peticiones.ts — the observed contract).
const PET_ESTADO_ID = 12; // etptId, NOT the número (#191)
const PET_FOLIO = 55;
const PET_NUMERO = 61;
const PET_MATERIA = 26;
const PET_ESTADOS = 21;
const MATERIA_ID = 7; // matrId
const MATERIA_ID_PADRE = 8; // matrIdPadre, NOT the código
const MATERIA_GLOSA = 10;
const EST_FECHA = 7;
const EST_NOTA = 9;
const EST_GLOSA = 10;

class Writer {
  readonly tokens: number[] = []; // in READ (consume) order; reversed on output
  readonly st: string[] = [];
  private strIdx(s: string): number {
    let i = this.st.indexOf(s);
    if (i < 0) i = this.st.push(s) - 1;
    return i + 1;
  }
  int(n: number): void {
    this.tokens.push(n);
  }
  long(ms: number): void {
    this.tokens.push(ms, 0); // reader sums a+b => ms
  }
  string(s: string | null): void {
    this.tokens.push(s === null ? 0 : this.strIdx(s));
  }
  sigTok(className: string): void {
    this.tokens.push(this.strIdx(sig(className)));
  }
  /** Emit a typed object, populating `values[i]` where given, else the op's zero form. */
  object(className: string, values: Record<number, () => void> = {}): void {
    this.sigTok(className);
    const ops = GWT_SCHEMA[className];
    if (ops === undefined) throw new Error('fixture: no schema for ' + className);
    [...ops].forEach((op, i) => {
      const populate = values[i];
      if (populate) return populate();
      switch (op) {
        case 'o':
        case 's':
          this.tokens.push(0);
          break;
        case 'i':
        case 'd':
          this.int(0);
          break;
        case 'l':
          this.long(0);
          break;
        case 'L':
        case 'M':
          this.int(0);
          break;
      }
    });
  }
  integer(n: number): void {
    this.object(CN.integer, { 0: () => this.int(n) });
  }
  timestamp(ms: number): void {
    // Timestamp ops = "li": long(ms) then int(nanos)
    this.object(CN.timestamp, { 0: () => this.long(ms), 1: () => this.int(0) });
  }
  arrayList(elements: readonly (() => void)[]): void {
    // ArrayList ops = "L": one collection op — size + elements
    this.object(CN.arrayList, {
      0: () => {
        this.int(elements.length);
        for (const el of elements) el();
      },
    });
  }
}

/** Build a synthetic `//OK[…]` peticionesUsuario response for the given petitions. */
export function encodeOk(pets: readonly PetSpec[]): string {
  const w = new Writer();
  // top-level object array: sig token + length + elements
  w.sigTok(CN.petArray.replace(/\/1$/, '')); // sig() re-adds /1
  w.int(pets.length);
  for (const p of pets) {
    const estadoId = p.estadoId ?? (p.numero ?? 0) + 7_000_000;
    if (estadoId === p.numero) throw new Error('fixture: estadoId must differ from numero');
    w.object(CN.pet, {
      [PET_ESTADO_ID]: () => w.integer(estadoId),
      [PET_FOLIO]: () => w.string(p.folio ?? null),
      [PET_NUMERO]: () => (p.numero === null ? w.tokens.push(0) : w.integer(p.numero)),
      [PET_MATERIA]: () =>
        w.object(CN.materia, { [MATERIA_GLOSA]: () => w.string(p.materiaGlosa) }),
      [PET_ESTADOS]: () =>
        w.arrayList(
          p.estados.map(
            (e) => () =>
              w.object(CN.estado, {
                [EST_FECHA]: () => (e.fechaMs === null ? w.tokens.push(0) : w.timestamp(e.fechaMs)),
                [EST_NOTA]: () => w.string(e.nota ?? null),
                [EST_GLOSA]: () => w.string(e.glosa),
              }),
          ),
        ),
    });
  }
  const payload = [...w.tokens].reverse();
  return '//OK' + JSON.stringify([...payload, w.st, 0, 5]);
}

/** Build a synthetic `//OK[…]` allMateriasExternas response. `padre` is always written with a value
 *  other than the código, so reading the wrong id fails the tests. */
export function encodeMateriasOk(
  materias: readonly { readonly codigo: number | null; readonly glosa: string | null }[],
): string {
  const w = new Writer();
  w.sigTok(CN.materiaArray);
  w.int(materias.length);
  for (const m of materias) {
    w.object(CN.materia, {
      [MATERIA_ID]: () => (m.codigo === null ? w.tokens.push(0) : w.integer(m.codigo)),
      [MATERIA_ID_PADRE]: () => w.integer((m.codigo ?? 0) + 5_000),
      [MATERIA_GLOSA]: () => w.string(m.glosa),
    });
  }
  return '//OK' + JSON.stringify([...[...w.tokens].reverse(), w.st, 0, 5]);
}

/** SISPAD's whole answer to a policy it does not accept: HTTP 500, plain text (observed 2026-12-28). */
export const GWT_SERVER_FAILURE = 'The call failed on the server; see server log for details';

/** A synthetic protocol-5 permutation: each service with its policy, linked through hoisted
 *  constants as SII's compiler writes them (names with `$` included, as the real ones have). */
export function permutationJs(policies: Readonly<Record<string, string>>): string {
  const names = Object.keys(policies);
  const consts = names.flatMap((n, i) => [`N$${i}='${n}'`, `P$${i}='${policies[n]}'`]).join(',');
  const ctors = names
    .map((_, i) => `function K$${i}(a){S${i}();Cl(a,$moduleBase,P$${i},Z${i});return a}`)
    .join('\n');
  const getters = names
    .map(
      (_, i) =>
        `function G${i}(){var a,b;if(!V${i}){V${i}=K$${i}(new W${i});b=V${i};a=$moduleBase+N$${i};b.c=a}return V${i}}`,
    )
    .join('\n');
  return `${ctors}\n${getters}\nvar ${consts};`;
}

/** A synthetic `//EX[…]` business error carrying `message` verbatim in the string table. */
export function encodeEx(message: string): string {
  return '//EX' + JSON.stringify([1, [message], 0, 5]);
}
