// Synthetic `crepInternet` answers (ADR-040): a permutation and a listing built with the real read
// layouts. No captured data: the RUTs, series and names are invented.
import { ERUT_READ_LAYOUT } from '../erut-schema.js';
import { gwtLongToken } from '../f29-presentada.js';
import type { Gwt7Node, Gwt7Value } from '../gwt.js';
import { encodeOk7 } from './gwt7-response.js';

const TO = 'cl.sii.sdi.ctr.crep.to.';
const node = (cls: string, values: Gwt7Value[]): Gwt7Node => ({ cls, values });
const long = (n: number): Gwt7Node => node('java.lang.Long', [gwtLongToken(n)]);

/** Third-party data a row carries and the reader must never surface. */
export const TERCERO = { nombre: 'USUARIA SINTETICA', rut: 22222222 } as const;

export interface FilaCrep {
  readonly serie?: string | null;
  readonly estado?: number;
  readonly origen?: number;
  readonly fecha?: string | null;
  readonly rut?: number;
  readonly dv?: string;
}

export function cedula(f: FilaCrep = {}): Gwt7Node {
  const v: Gwt7Value[] = [...ERUT_READ_LAYOUT[`${TO}CedulaPapelTo`]!].map((op) =>
    op === 'i' ? 0 : null,
  );
  v[6] = f.dv ?? '0';
  v[11] = node(`${TO}enums.EstadoCedulaPapelEnum`, [f.estado ?? 0]);
  v[17] = f.fecha === undefined ? '05/03/2024' : f.fecha;
  v[23] = node(`${TO}enums.OrigenEnum`, [f.origen ?? 1]);
  v[26] = long(f.rut ?? 20000042);
  v[28] = long(TERCERO.rut);
  v[29] = long(TERCERO.rut);
  v[30] = f.serie === undefined ? '100000000001' : f.serie;
  v[33] = node(`${TO}ContribuyenteTo`, [TERCERO.nombre]);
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
