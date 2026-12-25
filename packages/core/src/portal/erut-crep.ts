// The e-RUT (« Cédula RUT electrónica ») of the session principal, from `www4.sii.cl/crepInternet`
// (ADR-040; wire contract: sii-contract/erut.md). Two reads: the listing (GWT-RPC, protocol 7) and
// the PDF of one vigente cédula (`pdfGen`). Observed 2026-12-24 (#342).
//
// READ ONLY, by construction: this file names `getDuplicadosCedulas` and `pdfGen`. The same service
// also issues and invalidates cédulas; those methods are never named here.
//
// The caller proves the session and passes the PRINCIPAL's RUT (tasks/erut.ts). A row carries third
// parties' names and RUTs: the usuario de la cédula is returned (ADR-040 amendment), the solicitante
// is never read, and no error message carries a value from the answer.
import { HOSTS } from '../config/index.js';
import { ErutError } from '../errors/index.js';
import { Rut } from '../rut/index.js';
import type { PortalSession } from '../seams/index.js';
import { ERUT_READ_LAYOUT, ERUT_WRITE_LAYOUT } from './erut-schema.js';
import { gwtLongToken, gwtLongValue } from './f29-presentada.js';
import {
  Gwt7Codec,
  type Gwt7Node,
  type Gwt7Param,
  type Gwt7Value,
  type GwtModuleRef,
  postGwt7,
} from './gwt.js';
import { isPdfBytes } from './pdf.js';

export const CREP_FACADE: GwtModuleRef = {
  moduleBase: `${HOSTS.portalApi}/crepInternet/`,
  nocache: 'crep.nocache.js',
  entryPoint: 'facade',
};
const SERVICE = 'cl.sii.sdi.ctr.crep.web.client.service.Facade';
const PDF_URL = `${HOSTS.portalApi}/crepInternet/pdfGen`;

const TO = 'cl.sii.sdi.ctr.crep.to.';
const CLS = {
  long: 'java.lang.Long',
  string: 'java.lang.String',
  list: 'java.util.ArrayList',
  representante: `${TO}RepresentanteSociedadTo`,
  response: `${TO}ResponseTo`,
  cedula: `${TO}CedulaPapelTo`,
  contribuyente: `${TO}ContribuyenteTo`,
  codError: `${TO}enums.CodErrorEnum`,
  estado: `${TO}enums.EstadoCedulaPapelEnum`,
  origen: `${TO}enums.OrigenEnum`,
} as const;
/** `ResponseTo` fields: 0 the CodErrorEnum, 1 and 2 SII's texts, 3 the payload. */
const RESPONSE = { codigo: 0, textos: [1, 2], datos: 3 } as const;
/** `CodErrorEnum` ordinal of NO_ERROR (1 BUSSINESS_ERROR, 2 APP_ERROR). */
const NO_ERROR = 0;
/** `CedulaPapelTo` fields this reader takes (0-based), named from SII's table renderer. */
const CEDULA = {
  dv: 6,
  usuarioDv: 10,
  estado: 11,
  fechaEmision: 17,
  origen: 23,
  rut: 26,
  usuarioRut: 29,
  serie: 30,
  usuario: 33,
} as const;
/** `ContribuyenteTo` fields (0-based). `nombre`: the parts of the name, in the order SII's table
 *  joins them (its renderer `Pz`), read as nombres, apellido paterno, apellido materno. A live read
 *  (2026-12-24) showed the three filled, and `dv` / `rut` equal to the row's own usuario fields. */
const PERSONA = { nombre: [15, 1, 0], dv: 5, rut: 20 } as const;

export type EstadoCedula = 'vigente' | 'invalidada_por_contribuyente' | 'invalidada_por_sii';
/** `EstadoCedulaPapelEnum` and `OrigenEnum`, by ordinal (from the compiled client). */
const ESTADOS: readonly EstadoCedula[] = [
  'vigente',
  'invalidada_por_contribuyente',
  'invalidada_por_sii',
];
export type OrigenCedula = 'COMPROBANTE' | 'CEDULA';
const ORIGENES: readonly OrigenCedula[] = ['COMPROBANTE', 'CEDULA'];

export interface CedulaErut {
  /** SII's « N° de serie », the key of the PDF. */
  readonly serie: string;
  readonly estado: EstadoCedula;
  readonly origen: OrigenCedula;
  /** `YYYY-MM-DD`; null when SII sends none. */
  readonly fechaEmision: string | null;
  /** SII offers the PDF of a vigente cédula only. */
  readonly descargable: boolean;
  /** « Nombre usuario de cédula »: who may use this cédula, as SII writes it. Can be a third party's
   *  name. Null when SII sends none, or when its RUT is not the row's usuario. */
  readonly usuarioNombre: string | null;
  /** That person's RUT, `<body>-<DV>`. Null when SII sends none, or one that fails Mod-11. */
  readonly usuarioRut: string | null;
}

const ROTO = 'No se pudo interpretar el listado de e-RUT de SII (scraper roto)';
const roto = (what: string): ErutError => new ErutError(`${ROTO}: ${what}.`);
const crepError = (message: string): Error => new ErutError(message);

const isNode = (v: Gwt7Value | undefined): v is Gwt7Node =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
function nodeOf(v: Gwt7Value | undefined, cls: string, what: string): Gwt7Node {
  if (!isNode(v) || v.cls !== cls) throw roto(what);
  return v;
}
function enumOf<T>(v: Gwt7Value | undefined, cls: string, values: readonly T[], what: string): T {
  const n = nodeOf(v, cls, what).values[0];
  const hit = typeof n === 'number' ? values[n] : undefined;
  if (hit === undefined) throw roto(`${what} desconocido`);
  return hit;
}

/** The listing's parameters, as SII's client builds them on its Internet page: the representante
 *  (the DV and RUT of the logged-in user and of the contribuyente), then the contribuyente's RUT
 *  and DV. Here both are the principal. */
function listadoParams(rut: Rut): Gwt7Param[] {
  const long = (): Gwt7Node => ({ cls: CLS.long, values: [gwtLongToken(rut.body)] });
  const contribuyente = long();
  return [
    {
      type: CLS.representante,
      value: { cls: CLS.representante, values: [rut.dv, rut.dv, long(), contribuyente] },
    },
    { type: CLS.long, value: contribuyente },
    { type: CLS.string, value: rut.dv },
  ];
}

/** The number of a `java.lang.Long`; null when absent or unreadable. */
function longOf(v: Gwt7Value | undefined): number | null {
  const token = isNode(v) && v.cls === CLS.long ? v.values[0] : null;
  return typeof token === 'string' ? gwtLongValue(token) : null;
}

/** The usuario de la cédula. Whatever is missing or does not check out reads as null and never fails
 *  the row: neither a listing nor a PDF depends on this person.
 *  A name has no shape to check, and the codec only notices a layout whose shape changed, not text
 *  fields that swapped places. So the name counts only when the DV and RUT read from the same object
 *  are the row's usuario: the wrong name must never stand next to a RUT. */
function usuarioOf(f: readonly Gwt7Value[]): Pick<CedulaErut, 'usuarioNombre' | 'usuarioRut'> {
  const body = longOf(f[CEDULA.usuarioRut]);
  const dv = f[CEDULA.usuarioDv];
  const usuario = f[CEDULA.usuario];
  const persona = isNode(usuario) && usuario.cls === CLS.contribuyente ? usuario.values : [];
  const esElUsuario = longOf(persona[PERSONA.rut]) === body && persona[PERSONA.dv] === dv;
  const nombre = esElUsuario
    ? PERSONA.nombre
        .map((k) => persona[k])
        .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
        .join(' ')
        .trim()
    : '';
  // `tryParse`: the error of `parse` quotes its input.
  const rut = body && typeof dv === 'string' ? Rut.tryParse(`${body}-${dv}`) : null;
  return { usuarioNombre: nombre || null, usuarioRut: rut?.canonical ?? null };
}

function cedulaOf(v: Gwt7Value, rut: Rut): CedulaErut {
  const f = nodeOf(v, CLS.cedula, 'una fila no es una cédula').values;
  // The row must be the principal's own: anything else is never shown.
  const body = nodeOf(f[CEDULA.rut], CLS.long, 'el RUT de una cédula').values[0];
  if (typeof body !== 'string' || gwtLongValue(body) !== rut.body || f[CEDULA.dv] !== rut.dv) {
    throw roto('una cédula no es del titular de la sesión');
  }
  const serie = f[CEDULA.serie];
  // It names the local file and a form field: SII's series are plain alphanumerics.
  if (typeof serie !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(serie)) {
    throw roto('el número de serie de una cédula');
  }
  const fecha = f[CEDULA.fechaEmision] ?? null;
  const dmy = typeof fecha === 'string' ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fecha) : null;
  if (fecha !== null && dmy === null) throw roto('la fecha de emisión de una cédula');
  const estado = enumOf(f[CEDULA.estado], CLS.estado, ESTADOS, 'el estado de una cédula');
  return {
    serie,
    estado,
    origen: enumOf(f[CEDULA.origen], CLS.origen, ORIGENES, 'el origen de una cédula'),
    fechaEmision: dmy === null ? null : `${dmy[3]}-${dmy[2]}-${dmy[1]}`,
    descargable: estado === 'vigente',
    ...usuarioOf(f),
  };
}

/** Every cédula SII lists for the principal, whatever its estado, in SII's order. */
export async function fetchCedulas(session: PortalSession, rut: Rut): Promise<CedulaErut[]> {
  let codec: Gwt7Codec | undefined;
  const text = await postGwt7(
    session,
    CREP_FACADE,
    (perm) => {
      codec = new Gwt7Codec(
        { write: ERUT_WRITE_LAYOUT, read: ERUT_READ_LAYOUT },
        perm.sigs,
        crepError,
        ROTO,
      );
      return codec.encodeRequest({
        moduleBase: CREP_FACADE.moduleBase,
        policy: perm.policies[CREP_FACADE.entryPoint]!,
        service: SERVICE,
        method: 'getDuplicadosCedulas',
        params: listadoParams(rut),
      });
    },
    crepError,
  );
  const res = nodeOf(codec!.decodeResponse(text), CLS.response, 'la respuesta').values;
  const codigo = nodeOf(res[RESPONSE.codigo], CLS.codError, 'el código de la respuesta').values[0];
  if (codigo !== NO_ERROR) {
    const textos = RESPONSE.textos.map((k) => res[k]).filter((s) => typeof s === 'string' && s);
    throw new ErutError(
      `SII no entregó el listado de e-RUT${textos.length ? `: ${textos.join(' — ')}` : '.'}`,
    );
  }
  const filas = nodeOf(res[RESPONSE.datos], CLS.list, 'la lista de cédulas').values[0];
  if (!Array.isArray(filas)) throw roto('la lista de cédulas');
  return filas.map((c) => cedulaOf(c, rut));
}

/** The PDF of one vigente cédula of the principal, undecoded. SII answers an HTML error page for
 *  an input it will not generate, so only the media type and the magic decide (ADR-022). */
export async function fetchErutPdf(
  session: PortalSession,
  rut: Rut,
  cedula: CedulaErut,
): Promise<Uint8Array> {
  const r = await session.requestBinary(PDF_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      r: String(rut.body),
      d: rut.dv,
      s: cedula.serie,
      o: cedula.origen,
    }).toString(),
  });
  if (!isPdfBytes(r.bytes, r.contentType)) {
    throw new ErutError(
      `SII no entregó el PDF de la e-RUT (HTTP ${r.status}, respuesta que no es un PDF). No se reintenta.`,
    );
  }
  return r.bytes;
}
