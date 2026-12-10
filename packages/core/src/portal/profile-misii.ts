// Profile — typed facade over the data Mi SII paints its home panels from (ADR-038). First-hand
// observed, no third-party library (ADR-004); wire contract in docs/sii-contract/profile.md.
//
// Mi SII's `call_cntr_data_contribuyente` (`misii/js/misii.min.js`, read 2026-12-10) POSTs
// `opc=112` to `CViewCarta.cgi` and paints the « Direcciones », « Actividades económicas »,
// « Socios » and « Representantes » panels from the JSON it gets back (`completarPaneles`). Its
// top keys, observed 2026-12-10: `codigoError`, `descripcionError`, `sysdate`, `contribuyente`,
// `actEcos[]`, `direcciones[]`, `representantes[]`, `socios[]`, `timbrajes[]`. Reached with
// `requestForm` (the CGI takes a form), browser-free.
//
// Auth: SESSION-KEYED (ADR-005) — the request carries no RUT. Without a session the CGI answers
// `200 {"codigoResp":-2,"glosaRespuesta":"Error: Autenticacion"}` (observed 2026-12-10, the
// answer `opc=34` gives, #236), so that body is the login wall here, never an empty profile.
//
// PII: an address of a persona natural is personal data. Curated, NO `raw`: the owner's RUT, the
// rol, the phones and mails, and the third parties (socios, representantes) never leave (ADR-038).
import { z } from 'zod';
import { HOSTS } from '../config/index.js';
import {
  NetworkError,
  NotAuthenticatedError,
  ProfileError,
  SessionExpiredError,
} from '../errors/index.js';
import type { PortalSession } from '../seams/index.js';

/** One of the account's registered addresses, as Mi SII's « Direcciones » panel lists it
 *  (`completarDatosDirecciones`). Text is SII's own, trimmed; `null` where SII sent nothing. */
export interface Direccion {
  /** SII's « Código Sucursal », verbatim (leading zeros kept). */
  readonly codigo: string | null;
  /** SII's `tipoDomicilioCodigo` / `tipoDomicilioDescripcion` (observed: `1` / `DOMICILIO`).
   *  Casa matriz and sucursal are not told apart here: SII's page shows this type, nothing else. */
  readonly tipo: { readonly codigo: string | null; readonly descripcion: string | null };
  readonly calle: string | null;
  readonly numero: string | null;
  readonly bloque: string | null;
  readonly departamento: string | null;
  readonly villaPoblacion: string | null;
  readonly ciudad: string | null;
  readonly comuna: { readonly codigo: string | null; readonly nombre: string | null };
  readonly region: { readonly codigo: string | null; readonly nombre: string | null };
  /** SII's « A partir de »: `fechaModiRegistro` as YYYY-MM-DD, `null` when it does not parse. */
  readonly desde: string | null;
}

/** What the profile read returns today; `actividades` joins with #320. */
export interface ProfileData {
  readonly direcciones: readonly Direccion[];
}

const OPC_PROFILE = '112';
// `codigoResp` -2 is how the CGI answers a request without a session (observed 2026-12-10).
const CODIGO_SIN_SESION = -2;

// --- Wire shape (zod-at-the-boundary, ADR-011) -----------------------------------------
// Success: `{ codigoError: 0, descripcionError, contribuyente: {…}, direcciones: […], … }`.
// Failure: `{ codigoResp, glosaRespuesta }`. `.loose()` keeps unobserved fields.
const Envelope = z
  .object({
    codigoError: z.number().nullable().optional(),
    descripcionError: z.string().nullable().optional(),
    contribuyente: z.record(z.string(), z.unknown()).nullable().optional(),
    direcciones: z.array(z.unknown()).nullable().optional(),
    codigoResp: z.number().optional(),
    glosaRespuesta: z.string().nullable().optional(),
  })
  .loose();

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const asStr = (v: unknown): string | null => {
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
};

/** `"2026-03-26 00:00:00.0"` (the observed shape) ⇒ `"2026-03-26"`; anything else ⇒ null. */
export function fechaRegistro(v: unknown): string | null {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:[ T]|$)/.exec(v.trim()) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
    ? `${m[1]}-${m[2]}-${m[3]}`
    : null;
}

function curateDireccion(row: Record<string, unknown>): Direccion {
  return {
    codigo: asStr(row['codigo']),
    tipo: {
      codigo: asStr(row['tipoDomicilioCodigo']),
      descripcion: asStr(row['tipoDomicilioDescripcion']),
    },
    calle: asStr(row['calle']),
    numero: asStr(row['numero']),
    bloque: asStr(row['bloque']),
    departamento: asStr(row['departamento']),
    villaPoblacion: asStr(row['villaPoblacion']),
    ciudad: asStr(row['ciudad']),
    comuna: { codigo: asStr(row['comunaCodigo']), nombre: asStr(row['comunaDescripcion']) },
    region: { codigo: asStr(row['regionCodigo']), nombre: asStr(row['regionDescripcion']) },
    desde: fechaRegistro(row['fechaModiRegistro']),
  };
}

/** SII's own rule for a real address (`completarDatosDirecciones`, read 2026-12-10: « el backend
 *  puede mandar 1 elemento con todos los campos vacíos »): a código or any address field. */
const esReal = (d: Direccion): boolean =>
  d.codigo !== null ||
  d.calle !== null ||
  d.numero !== null ||
  d.villaPoblacion !== null ||
  d.comuna.nombre !== null ||
  d.region.nombre !== null;

/** SII sorts by `codigo` as a number (`a.codigo - b.codigo`); a non-numeric código keeps its place
 *  after the numeric ones, so nothing is reordered on a guess. */
function porCodigo(a: Direccion, b: Direccion): number {
  const na = a.codigo !== null && /^\d+$/.test(a.codigo) ? Number(a.codigo) : Infinity;
  const nb = b.codigo !== null && /^\d+$/.test(b.codigo) ? Number(b.codigo) : Infinity;
  return na === nb ? 0 : na < nb ? -1 : 1;
}

/** `POST CViewCarta.cgi opc=112` — the account's registered addresses. An empty or null
 *  `direcciones` is a legitimate "no address registered" (SII's page: « No registra
 *  información »). */
export async function fetchProfile(session: PortalSession): Promise<ProfileData> {
  let body: string;
  try {
    ({ body } = await session.requestForm(HOSTS.miSiiCarta, { form: { opc: OPC_PROFILE } }));
  } catch (e) {
    if (e instanceof NotAuthenticatedError || e instanceof NetworkError) throw e;
    throw new ProfileError(
      `Mi SII (datos del contribuyente) no respondió: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new ProfileError(
      `Scraper roto: Mi SII (datos del contribuyente) no respondió JSON: «${body.slice(0, 80)}».`,
    );
  }
  const env = Envelope.safeParse(json);
  if (!env.success || !isObj(json)) {
    throw new ProfileError(
      'Scraper roto: la respuesta de Mi SII (datos del contribuyente) no tiene la forma observada.',
    );
  }
  const { codigoResp, glosaRespuesta, codigoError, descripcionError, contribuyente, direcciones } =
    env.data;
  if (codigoResp === CODIGO_SIN_SESION) {
    throw new SessionExpiredError(
      `Mi SII respondió «${glosaRespuesta ?? 'sin glosa'}»: la sesión no es válida. ` +
        'Vuelve a iniciar sesión (`sii auth login`).',
    );
  }
  if (codigoResp !== undefined && codigoResp !== 0) {
    throw new ProfileError(glosaRespuesta ?? `Mi SII respondió codigoResp ${codigoResp}.`);
  }
  if (typeof codigoError === 'number' && codigoError !== 0) {
    throw new ProfileError(descripcionError ?? `Mi SII respondió codigoError ${codigoError}.`);
  }
  // The observed success always carries the contribuyente: without it this is not the answer
  // SII's page paints from, and an empty list would hide that.
  if (!contribuyente) {
    throw new ProfileError(
      'Scraper roto: la respuesta de Mi SII (datos del contribuyente) no trae `contribuyente`.',
    );
  }
  const filas = direcciones ?? [];
  if (!filas.every(isObj)) {
    throw new ProfileError(
      'Scraper roto: una dirección de Mi SII no tiene la forma observada (no es un objeto).',
    );
  }
  return {
    direcciones: filas.map(curateDireccion).filter(esReal).sort(porCodigo),
  };
}
