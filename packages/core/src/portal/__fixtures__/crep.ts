// Synthetic `crepInternet` answers (ADR-040): a permutation and a listing built with the real read
// layouts. No captured data: the RUTs, series and names are invented.
import { ERUT_READ_LAYOUT } from '../erut-schema.js';
import { gwtLongToken } from '../f29-presentada.js';
import type { Gwt7Node, Gwt7Value } from '../gwt.js';
import { encodeOk7 } from './gwt7-response.js';

const TO = 'cl.sii.sdi.ctr.crep.to.';
const node = (cls: string, values: Gwt7Value[]): Gwt7Node => ({ cls, values });
const long = (n: number): Gwt7Node => node('java.lang.Long', [gwtLongToken(n)]);

export interface PersonaCrep {
  readonly nombres?: string | null;
  readonly paterno?: string | null;
  readonly materno?: string | null;
  readonly rut?: number | null;
  readonly dv?: string | null;
}
/** Two usuarios de la cédula. The mixed case is on purpose: the reader must not change it. */
export const USUARIA = {
  nombres: 'Usuaria',
  paterno: 'SINTETICA',
  materno: 'Uno',
  rut: 22222222,
  dv: '2',
} as const;
export const OTRO_USUARIO = {
  nombres: 'OTRO',
  paterno: 'USUARIO',
  materno: 'INVENTADO',
  rut: 33333333,
  dv: '3',
} as const;
/** The solicitante: third-party data a row carries and the reader must never surface. */
export const SOLICITANTE = {
  nombres: 'SOLICITANTE',
  paterno: 'AJENO',
  materno: 'FICTICIO',
  rut: 44444444,
  dv: '4',
} as const;

function contribuyente(p: PersonaCrep): Gwt7Node {
  const v: Gwt7Value[] = [...ERUT_READ_LAYOUT[`${TO}ContribuyenteTo`]!].map(() => null);
  v[0] = p.materno ?? null;
  v[1] = p.paterno ?? null;
  v[5] = p.dv ?? null;
  v[15] = p.nombres ?? null;
  v[20] = p.rut == null ? null : long(p.rut);
  return node(`${TO}ContribuyenteTo`, v);
}

export interface FilaCrep {
  readonly serie?: string | null;
  readonly estado?: number;
  readonly origen?: number;
  readonly fecha?: string | null;
  readonly rut?: number;
  readonly dv?: string;
  /** The usuario de la cédula; null when SII sends none. */
  readonly usuario?: PersonaCrep | null;
  /** The person inside field 34, when it is not the row's usuario. */
  readonly persona?: PersonaCrep;
}

export function cedula(f: FilaCrep = {}): Gwt7Node {
  const v: Gwt7Value[] = [...ERUT_READ_LAYOUT[`${TO}CedulaPapelTo`]!].map((op) =>
    op === 'i' ? 0 : null,
  );
  const usuario = f.usuario === undefined ? USUARIA : f.usuario;
  v[6] = f.dv ?? '0';
  v[9] = SOLICITANTE.dv;
  v[10] = usuario?.dv ?? null;
  v[11] = node(`${TO}enums.EstadoCedulaPapelEnum`, [f.estado ?? 0]);
  v[17] = f.fecha === undefined ? '05/03/2024' : f.fecha;
  v[23] = node(`${TO}enums.OrigenEnum`, [f.origen ?? 1]);
  v[26] = long(f.rut ?? 20000042);
  v[28] = long(SOLICITANTE.rut);
  v[29] = usuario?.rut == null ? null : long(usuario.rut);
  v[30] = f.serie === undefined ? '100000000001' : f.serie;
  v[31] = contribuyente(SOLICITANTE);
  const persona = f.persona ?? usuario;
  v[33] = persona === null ? null : contribuyente(persona);
  return node(`${TO}CedulaPapelTo`, v);
}

export function listado(
  filas: Gwt7Node[],
  over: { codigo?: number; texto?: string; layout?: Readonly<Record<string, string>> } = {},
): string {
  return encodeOk7(
    node(`${TO}ResponseTo`, [
      node(`${TO}enums.CodErrorEnum`, [over.codigo ?? 0]),
      over.texto ?? null,
      null,
      node('java.util.ArrayList', [filas]),
    ]),
    over.layout ?? ERUT_READ_LAYOUT,
  );
}

const PERM = 'E'.repeat(32);
/** `requestText` for crepInternet: the synthetic permutation, then `answer` for the POST. */
export const crepText =
  (answer: string) =>
  (url: string, opts?: { method?: string }): string | undefined => {
    if (!url.includes('/crepInternet/')) return undefined; // Mi SII's identity: the fake's own
    if (opts?.method !== 'GET') return answer;
    return url.endsWith('crep.nocache.js')
      ? `x='${PERM}'`
      : `function A(){B.call(this,c(),'facade','${'5'.repeat(32)}',d)}` +
          `a1='${TO}RepresentanteSociedadTo/1';a2='java.lang.Long/2';a3='java.lang.String/3';`;
  };

export const PDF = new TextEncoder().encode('%PDF-1.4 sintetico');
