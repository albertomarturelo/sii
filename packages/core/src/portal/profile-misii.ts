// Profile — typed facade over the data Mi SII paints its home panels from (ADR-038). First-hand
// observed, no third-party library (ADR-004); wire contract in docs/sii-contract/profile.md.
//
// Mi SII's `call_cntr_data_contribuyente` (`misii/js/misii.min.js`, read 2026-12-10) POSTs
// `opc=112` to `CViewCarta.cgi` and paints the « Direcciones », « Actividades económicas »,
// « Socios » and « Representantes » panels from the JSON it gets back (`completarPaneles`). Its
// top keys, observed 2026-12-10: `codigoError`, `descripcionError`, `sysdate`, `contribuyente`,
// `actEcos[]`, `direcciones[]`, `representantes[]`, `socios[]`, `timbrajes[]`. The ENDED
// actividades come from `opc=21` (`call_giros_out`, `listHistoricoGiros`). Reached with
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
  /** SII's « A partir de »: `fechaModiRegistro` (observed `YYYY-MM-DD HH:MM:SS.S`) as YYYY-MM-DD,
   *  `null` when it does not parse. */
  readonly desde: string | null;
}

/** One actividad económica as Mi SII's « Actividades económicas » panel lists it. Text is SII's
 *  own, trimmed; `null` where SII sent nothing. */
export interface Actividad {
  /** SII's activity code, verbatim. */
  readonly codigo: string | null;
  /** SII's description of the activity (the giro), verbatim. */
  readonly descripcion: string | null;
  /** SII's `categoriaTributaria`, verbatim (observed `1`; SII's page prints it as is). */
  readonly categoria: string | null;
  /** `S` ⇒ true, `N` ⇒ false (SII's page: SI / NO), anything else ⇒ null. */
  readonly afectaIva: boolean | null;
  /** YYYY-MM-DD, `null` when SII's value is in neither format its own client reads. */
  readonly fechaInicio: string | null;
  /** YYYY-MM-DD for an ended activity; always `null` for a vigente one. */
  readonly fechaTermino: string | null;
}

/** The vigente part of the account's actividades, from the same `opc=112` answer. */
export interface ActividadesVigentes {
  /** `contribuyente.glosaActividad`: SII's descriptive glosa above the table, verbatim. */
  readonly glosa: string | null;
  readonly vigentes: readonly Actividad[];
}

/** What the `opc=112` read returns. */
export interface ProfileData {
  readonly direcciones: readonly Direccion[];
  readonly actividades: ActividadesVigentes;
}

const OPC_PROFILE = '112';
const OPC_GIROS_HISTORICOS = '21';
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
    actEcos: z.array(z.unknown()).nullable().optional(),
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

/** A date as SII's own `dateOrderKey` reads it (misii.min.js, read 2026-10-28 and 2026-12-10):
 *  `YYYY-MM-DD…` or `D[-/]M[-/]YYYY…` ⇒ YYYY-MM-DD; anything else ⇒ null, never a guess. */
export function fechaSii(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]|$)/.exec(t);
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T]|$)/.exec(t);
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
      : [NaN, NaN, NaN];
  if (!Number.isInteger(y)) return null;
  const f = new Date(Date.UTC(y, m - 1, d));
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const siNo = (v: unknown): boolean | null => {
  const t = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return t === 'S' ? true : t === 'N' ? false : null;
};

/** `actEcos[]` (observed 2026-12-10: `codigo`, `descripcion`, `categoriaTributaria`, `afectoIva`,
 *  `fechaInicio` `DD-MM-YYYY`), as `completarDatosActividadesEconomicas` reads it. */
function curateVigente(row: Record<string, unknown>): Actividad {
  return {
    codigo: asStr(row['codigo']),
    descripcion: asStr(row['descripcion']),
    categoria: asStr(row['categoriaTributaria']),
    afectaIva: siNo(row['afectoIva']),
    fechaInicio: fechaSii(row['fechaInicio']),
    fechaTermino: null,
  };
}

/** `listHistoricoGiros[]` as `call_giros_out` reads it (misii.min.js, read 2026-12-10): FROM THE
 *  RENDERER, NOT OBSERVED (ADR-034). Note SII's own spelling here is `afectaIva`, not `afectoIva`. */
function curateTerminada(row: Record<string, unknown>): Actividad {
  return {
    codigo: asStr(row['tacnCodigo']),
    descripcion: asStr(row['tacnDesc']),
    categoria: asStr(row['categoriaTributaria']),
    afectaIva: siNo(row['afectaIva']),
    fechaInicio: fechaSii(row['fechaInicio']),
    fechaTermino: fechaSii(row['fechaTermino']),
  };
}

/** SII's own rule (`completarDatosActividadesEconomicas`): a single entry whose `codigoError` is 1
 *  is « No registra información ». Its client compares the string `"1"`; the observed field is a
 *  number, so both are read. */
function vigentes(filas: readonly Record<string, unknown>[]): readonly Actividad[] {
  const [unica] = filas;
  if (filas.length === 1 && unica && (unica['codigoError'] === 1 || unica['codigoError'] === '1')) {
    return [];
  }
  return filas.map(curateVigente);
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
    desde: fechaSii(row['fechaModiRegistro']),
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
    // A fixed message: this text can reach the model (MCP), so nothing of SII's page is echoed.
    throw new ProfileError('Scraper roto: Mi SII (datos del contribuyente) no respondió JSON.');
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
  const acts = env.data.actEcos ?? [];
  if (!acts.every(isObj)) {
    throw new ProfileError(
      'Scraper roto: una actividad de Mi SII no tiene la forma observada (no es un objeto).',
    );
  }
  return {
    direcciones: filas.map(curateDireccion).filter(esReal).sort(porCodigo),
    actividades: { glosa: asStr(contribuyente['glosaActividad']), vigentes: vigentes(acts) },
  };
}

// `opc=21` answer, the keys `call_giros_out` reads: `{ numRegistros, listHistoricoGiros }` (top
// keys observed 2026-12-10; rows from the renderer only). `numRegistros` was an integer equal to
// the list's length on `opc=20` and `opc=21` (observed 2026-12-10, a boolean check), so a
// disagreement means the answer is not the one observed.
const Historico = z
  .object({
    numRegistros: z.number().nullable().optional(),
    listHistoricoGiros: z.array(z.unknown()).nullable().optional(),
    codigoResp: z.number().optional(),
    glosaRespuesta: z.string().nullable().optional(),
  })
  .loose();

/** `POST CViewCarta.cgi year=&opc=21&VIEW=1` (SII's own form, `call_option(21)`) — the account's
 *  ENDED actividades. `null` list ⇒ « No registra información » (SII's page), so `[]`. A row
 *  without the fields SII's renderer reads is an error, never an empty list (ADR-034). */
export async function fetchActividadesTerminadas(
  session: PortalSession,
): Promise<readonly Actividad[]> {
  let body: string;
  try {
    ({ body } = await session.requestForm(HOSTS.miSiiCarta, {
      form: { year: '', opc: OPC_GIROS_HISTORICOS, VIEW: '1' },
    }));
  } catch (e) {
    if (e instanceof NotAuthenticatedError || e instanceof NetworkError) throw e;
    throw new ProfileError(
      `Mi SII (actividades eliminadas) no respondió: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // A fixed message: it becomes `errorTerminadas`, which reaches the model (MCP).
    throw new ProfileError('Scraper roto: Mi SII (actividades eliminadas) no respondió JSON.');
  }
  const env = Historico.safeParse(json);
  if (!env.success || !isObj(json)) {
    throw new ProfileError(
      'Scraper roto: la respuesta de Mi SII (actividades eliminadas) no tiene la forma observada.',
    );
  }
  const { listHistoricoGiros, numRegistros, codigoResp, glosaRespuesta } = env.data;
  if (codigoResp === CODIGO_SIN_SESION) {
    throw new SessionExpiredError(
      `Mi SII respondió «${glosaRespuesta ?? 'sin glosa'}»: la sesión no es válida. ` +
        'Vuelve a iniciar sesión (`sii auth login`).',
    );
  }
  if (codigoResp !== undefined && codigoResp !== 0) {
    throw new ProfileError(glosaRespuesta ?? `Mi SII respondió codigoResp ${codigoResp}.`);
  }
  if (!('listHistoricoGiros' in json)) {
    throw new ProfileError(
      'Scraper roto: la respuesta de Mi SII (actividades eliminadas) no trae `listHistoricoGiros`.',
    );
  }
  const filas = listHistoricoGiros ?? [];
  if (typeof numRegistros === 'number' && numRegistros !== filas.length) {
    throw new ProfileError(
      `Scraper roto: Mi SII (actividades eliminadas) dice ${numRegistros} registros y envía ` +
        `${filas.length}.`,
    );
  }
  if (!filas.every((f) => isObj(f) && ('tacnCodigo' in f || 'tacnDesc' in f))) {
    throw new ProfileError(
      'Scraper roto: una actividad eliminada de Mi SII no trae los campos que lee su página ' +
        '(`tacnCodigo`, `tacnDesc`).',
    );
  }
  return filas.filter(isObj).map(curateTerminada);
}
