// Pure parser for the Mi SII landing's inline `DatosCntrNow` object (ADR-027). The HTTP
// PortalDriver cannot run page JS, so the identity read moves off `session.evaluate` to an
// extract-and-parse over the raw HTML — the object ships as an inline JS literal, which a
// plain `fetch` already receives (observed 2026-10-17; CONVENTIONS "prefer inline structured
// data over DOM scraping"). DOM-free so it is unit-testable in Node.
import { z } from 'zod';

/** The curated subset of `DatosCntrNow.contribuyente` the auth flows read (identity + email).
 *  Validated with zod at this boundary (ADR-011); unobserved fields pass through. */
const DatosCntr = z
  .object({
    contribuyente: z
      .object({
        rut: z.union([z.number(), z.string()]).optional(),
        dv: z.string().optional(),
        razonSocial: z.string().nullish(),
        nombres: z.string().nullish(),
        apellidoPaterno: z.string().nullish(),
        apellidoMaterno: z.string().nullish(),
        eMail: z.string().nullish(),
        // The F29 obligation window and deadline regime (`alertas`, ADR-030). Observed
        // 2026-10-23 on an empresa: `"2026-03-26 00:00:00.0"`, `null`, `"S"`. `.catch(null)`,
        // like `atributos`: another type on some account loses the window (unknown, never
        // "not obligated"), never the identity read the login depends on (#214).
        fechaInicioActividades: z.string().nullish().catch(null),
        fechaTerminoGiro: z.string().nullish().catch(null),
        autorizadoDeclararDia20: z.string().nullish().catch(null),
      })
      .loose()
      .optional(),
    // The account's SII registrations (`alertas` reads the tax regime off it, #208). Observed
    // 2026-10-23: `{ atrCodigo: "14D1", descAtrCodigo: "REGIMEN PRO PYME GENERAL (14D)",
    // fechaInicio: "26-03-2026", fechaTermino: null, eliminado: null, … }`. Entries also carry
    // the own RUT and, under `NOTI`, the notification email in `valor`, so only the code, its start
    // and the end markers are curated. `.catch(null)`: a changed shape loses the regime, never the
    // identity read the login depends on.
    atributos: z
      .array(
        z
          .object({
            atrCodigo: z.string().nullish(),
            // SII's own label for the code (#319): catalog text such as « REGIMEN PRO PYME
            // GENERAL (14D) », read only for the régimen codes. `.catch(null)`: another type loses
            // the label, never the atributo.
            descAtrCodigo: z.string().nullish().catch(null),
            fechaInicio: z.string().nullish(),
            fechaTermino: z.unknown().optional(),
            eliminado: z.unknown().optional(),
          })
          .loose(),
      )
      .nullish()
      .catch(null),
  })
  .loose();

export type DatosCntr = z.infer<typeof DatosCntr>;

const MARKER = 'DatosCntrNow';

/** Extract, parse and validate the `DatosCntrNow` object from the Mi SII HTML, or `null` when
 *  it is absent / unparseable (a dead session bounced to the login page has no such object —
 *  the caller treats `null` as "not authenticated", mirroring the old `evaluate` returning
 *  null). The object is located by its name, then the first `{` after the `=` is matched to its
 *  balanced `}` (string-aware), so trailing page script never confuses the boundary. */
export function parseDatosCntrNow(html: string): DatosCntr | null {
  const literal = extractObjectLiteral(html, MARKER);
  if (literal === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(literal);
  } catch {
    return null;
  }
  const result = DatosCntr.safeParse(parsed);
  return result.success ? result.data : null;
}

/** From the first occurrence of `<name>` followed by `=`, return the balanced `{…}` object
 *  literal that follows (string- and escape-aware), or null. Only `"`-delimited strings occur
 *  in SII's JSON-shaped literal; braces inside them are ignored. */
function extractObjectLiteral(source: string, name: string): string | null {
  const nameAt = source.indexOf(name);
  if (nameAt < 0) return null;
  const eq = source.indexOf('=', nameAt + name.length);
  if (eq < 0) return null;
  const open = source.indexOf('{', eq);
  if (open < 0) return null;

  let depth = 0;
  let inString = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (ch === '\\')
        i++; // skip the escaped char
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return null; // unbalanced — treat as absent
}

// --- The account's tax regime (#257) ---------------------------------------------------------
// One derivation for `alertas` (its F29 window) and `whoami` (the curated `regimen`), so the two
// can never disagree. Every function here is TOTAL: an odd value reads as unknown (`null`),
// never as an error, because `whoami` is the identity read (#214).

/** The account's tax regime as SII holds it in `DatosCntrNow`. Unknown stays `null`: a consumer
 *  storing the fact must not get an assumed default (`alertas` applies its own). */
export interface RegimenTributario {
  /** `fechaInicioActividades` as YYYY-MM-DD. */
  readonly inicioActividades: string | null;
  /** `fechaTerminoGiro` as YYYY-MM-DD. */
  readonly terminoGiro: string | null;
  /** YYYY-MM: the month F29 is due every month from, i.e. the later of the inicio de actividades
   *  and the start of an observed primera-categoría regime, until the month of `terminoGiro` when
   *  set (the bound `alertas` applies). `null` when either is unknown or no such regime is in
   *  force. */
  readonly obligadoF29Desde: string | null;
  /** `true`: segunda categoría only (an active `SGPE` registration says exactly « = 2 »).
   *  `false`: the read states otherwise: a primera-categoría regime in force, or an active `SGPE`
   *  naming another category such as « = 1 y 2 ».
   *  `null`: nothing states it: `atributos` not read, no active `SGPE` (an empty list or an ended
   *  one, #318), or an active `SGPE` that does not name the category (its `valor` is just
   *  « PERSONA » on some accounts, #314). */
  readonly segundaCategoria: boolean | null;
  /** The F29 due day: `autorizadoDeclararDia20` `"S"` ⇒ 20, `"N"` ⇒ 12, anything else `null`. */
  readonly diaF29: 12 | 20 | null;
  /** The régimen tributario SII states (#319): every atributo whose code Mi SII paints as
   *  « Régimen Tributario », in SII's order, ended ones included (`activo` says which).
   *  `[]`: the atributos were read and none is a régimen code. `null`: not read. */
  readonly regimenes: readonly RegimenDeclarado[] | null;
}

/** A typed id for a régimen code whose meaning was observed live. Grows only with a citation. */
export type RegimenId = 'pro_pyme_general';

/** One régimen tributario as SII states it. */
export interface RegimenDeclarado {
  /** `atrCodigo`, trimmed: one of Mi SII's régimen codes (`14D1`, `R14A`, …). */
  readonly codigo: string;
  /** The typed id when the code's meaning was observed live; `null` for a code SII lists as a
   *  régimen but not observed yet: read `glosa`, never guess from the code. */
  readonly id: RegimenId | null;
  /** SII's own label (`descAtrCodigo`), whitespace collapsed; `null` when SII sent none. */
  readonly glosa: string | null;
  /** `fechaInicio` as YYYY-MM-DD; `null` when absent or not `DD-MM-YYYY`. */
  readonly fechaInicio: string | null;
  /** No `fechaTermino` and not `eliminado`: the régimen is in force. */
  readonly activo: boolean;
}

type Atributo = NonNullable<DatosCntr['atributos']>[number];

// SII's FAQ: F29 is mandatory every month, sin movimiento included, for "todos aquellos
// contribuyentes afectos a la Ley de Impuestos a las Ventas y Servicios" from the « Inicio de
// Actividades en la primera categoría » (preguntas_frecuentes/impuestos_mensuales/
// 001_130_1051.htm and 001_130_1053.htm, updated 05/06/2025, read 2026-10-23), until the término
// de giro (001_130_2312.htm). The `atributos` codes of a primera-categoría regime, as observed:
// only exact codes, a new one joins with its citation. A persona with only honorarios has an
// inicio de actividades too but none of these (observed 2026-10-23: `NOTI`, `SGPE`).
const REGIMEN_PRIMERA_CATEGORIA = new Set([
  '14D1', // « REGIMEN PRO PYME GENERAL (14D) », observed 2026-10-23 on an empresa
]);

// Segunda categoría owes no F29 « sin movimiento » (preguntas_frecuentes/impuestos_mensuales/
// 001_130_1154.htm, read 2026-10-29); it owes the F29 of a month whose boletas carry retención del
// emisor (ayudas/nuevos_contribuyentes/boleta-honorarios.html, read 2026-10-29). SII registers the
// category in the `SGPE` atributo's `valor`, observed 2026-10-23 on a honorarios-only persona as
// « Tipo contribuyente=1 y Categoría Contribuyente = 2 » (re-observed 2026-11-18, #257). Only that
// exact category counts: « = 1 y 2 » is another category. On another honorarios persona `valor`
// is only « PERSONA » (observed 2026-12-07, #314), the category stated nowhere in DatosCntrNow:
// that is unknown, never « no ». `valor` is read for SGPE only:
// under NOTI it is the email. SII's own `valor` carries three U+001A where the « í » goes, and two
// spaces before the « y » (observed 2026-10-29, live #245). That is in SII's body, not a decoding
// artefact: a TextDecoder never yields U+001A (an undecodable byte becomes U+FFFD, #224). So
// whatever stands for the accent is accepted; the anchor on « = 2 » keeps « = 1 y 2 » out.
const SEGUNDA_CATEGORIA = /Categor\S*a\s+Contribuyente\s*=\s*2\s*$/i;
// The category stated at all, whichever it is.
const CATEGORIA = /Categor\S*a\s+Contribuyente\s*=/i;

// What SII itself calls the « Régimen Tributario » (#319): Mi SII's `displayAttrCntrRiac`
// (misiir.sii.cl/misii/js/misii.min.js, read 2026-12-10) pushes into `regimenLabels`, painted into
// `txtRegimenTributario`, the `descAtrCodigo` of exactly the atributos its `if (atrCodigo == "R14A"
// || …)` chain matches: these codes. A diagnostic array beside it (`CODIGOS_REGIMEN`, marked by SII
// as temporary) repeats the same eight; the chain is the rule. Which régimen each code is, SII
// states in `descAtrCodigo`, not in its JS: only an observed label gets a typed id below. `EMTP`
// (« EMPRESA DE MENOR TAMANO ») is commented out of the chain, so it is a size, not a régimen;
// `CPYM` is the contabilidad SII prints beside `14D1`, not a régimen either.
const CODIGOS_REGIMEN = new Set(['R14A', 'S14B', 'CRRP', 'CS14', '14D1', '14TT', 'M14A', 'M14G']);

// Each code's typed id, from its observed `descAtrCodigo` only. An entry joins with its citation.
const REGIMEN_ID: Readonly<Record<string, RegimenId>> = {
  '14D1': 'pro_pyme_general', // « REGIMEN PRO PYME GENERAL (14D) », observed 2026-10-23 on an empresa
};

/** YYYY-MM-DD for a real calendar date, else null. */
function fecha(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** `"2026-03-26 00:00:00.0"` (observed) ⇒ `"2026-03-26"`; anything else ⇒ null. */
function fechaContribuyente(s: string | null | undefined): string | null {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim()) : null;
  return m ? fecha(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/** An atributo's `fechaInicio`, `"26-03-2026"` (observed) ⇒ `"2026-03-26"`; else null. */
function fechaAtributo(s: unknown): string | null {
  const m = typeof s === 'string' ? /^(\d{2})-(\d{2})-(\d{4})$/.exec(s.trim()) : null;
  return m ? fecha(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** An atributo still in force: no end date, not deleted. */
const activo = (a: Atributo): boolean => a.fechaTermino == null && a.eliminado == null;

const primeraCategoria = (a: Atributo): boolean =>
  REGIMEN_PRIMERA_CATEGORIA.has(a.atrCodigo?.trim() ?? '') && activo(a);

/** The later of the inicio and the start of an observed primera-categoría regime, as YYYY-MM: an
 *  account that moved from honorarios into the regime owed nothing before it (#209 review).
 *  Either one unknown ⇒ null. */
function obligadoF29Desde(inicio: string | null, atributos: readonly Atributo[]): string | null {
  if (!inicio) return null; // no lower bound: "due every month" would reach before the account
  const desde = atributos.filter(primeraCategoria).map((a) => fechaAtributo(a.fechaInicio));
  const fechas = desde.filter((f): f is string => f !== null);
  // An active regime whose start does not parse is not proof of when the obligation began.
  if (fechas.length === 0 || fechas.length < desde.length) return null;
  const regimen = fechas.reduce((a, b) => (a < b ? a : b)); // ISO dates sort as strings
  return (regimen < inicio ? inicio : regimen).slice(0, 7);
}

function segundaCategoria(atributos: readonly Atributo[] | null | undefined): boolean | null {
  if (!atributos) return null; // not read: unknown, never "no"
  if (atributos.some(primeraCategoria)) return false;
  // Read: the active SGPE is all SII holds for the category (#314). One saying « = 2 » is a yes;
  // one that does not state the category leaves it unknown. « No » needs an active SGPE naming
  // another category, such as « = 1 y 2 ». No active SGPE (an empty list, or only an ended one)
  // states nothing, and was never observed live, so it is unknown too (#318): read as « no », it
  // would tell a honorarios persona they owe F29 sin movimiento every month.
  const valores = atributos
    .filter((a) => a.atrCodigo?.trim() === 'SGPE' && activo(a))
    .map((a) => (typeof a['valor'] === 'string' ? a['valor'] : ''));
  if (valores.length === 0) return null;
  if (valores.some((v) => SEGUNDA_CATEGORIA.test(v))) return true;
  if (valores.some((v) => !CATEGORIA.test(v))) return null;
  return false;
}

function regimenes(atributos: readonly Atributo[] | null | undefined): RegimenDeclarado[] | null {
  if (!atributos) return null; // not read: unknown, never « no régimen »
  const out: RegimenDeclarado[] = [];
  for (const a of atributos) {
    const codigo = a.atrCodigo?.trim() ?? '';
    if (!CODIGOS_REGIMEN.has(codigo)) continue;
    const glosa = typeof a.descAtrCodigo === 'string' ? normalizarTexto(a.descAtrCodigo) : '';
    out.push({
      codigo,
      id: REGIMEN_ID[codigo] ?? null,
      glosa: glosa || null,
      fechaInicio: fechaAtributo(a.fechaInicio),
      activo: activo(a),
    });
  }
  return out;
}

/** The regime, derived from the `DatosCntrNow` the caller already read: no request. */
export function regimenTributario(datos: DatosCntr | null): RegimenTributario {
  const c = datos?.contribuyente;
  const inicio = fechaContribuyente(c?.fechaInicioActividades);
  const dia = typeof c?.autorizadoDeclararDia20 === 'string' ? c.autorizadoDeclararDia20 : '';
  const flag = dia.trim().toUpperCase();
  return {
    inicioActividades: inicio,
    terminoGiro: fechaContribuyente(c?.fechaTerminoGiro),
    obligadoF29Desde: obligadoF29Desde(inicio, datos?.atributos ?? []),
    segundaCategoria: segundaCategoria(datos?.atributos),
    // `"S"` observed 2026-10-23 (empresa) and 2026-11-18 (persona, #257).
    diaF29: flag === 'S' ? 20 : flag === 'N' ? 12 : null,
    regimenes: regimenes(datos?.atributos),
  };
}

// --- The curated atributos (#314) ------------------------------------------------------------
// What `regimenTributario` decided from, so a `null` can be explained: a code not observed yet, an
// `SGPE` with another text, or atributos not read. Each entry repeats the own RUT and `NOTI`'s
// `valor` is the email, so only the code, its start, whether it is in force and `SGPE`'s `valor`
// are curated; every other field stays out.

/** One of SII's registrations for the account, curated. */
export interface AtributoCurado {
  /** `atrCodigo`, trimmed (`14D1`, `SGPE`, …); `null` when SII sent none. */
  readonly codigo: string | null;
  /** `fechaInicio` as YYYY-MM-DD; `null` when absent or not `DD-MM-YYYY`. */
  readonly fechaInicio: string | null;
  /** No `fechaTermino` and not `eliminado`: the registration is in force. */
  readonly activo: boolean;
  /** `SGPE` only: its `valor` with whitespace runs collapsed and each run of control characters
   *  (SII writes three U+001A where « Categoría »'s « í » goes) shown as one U+FFFD, i.e. what
   *  the category pattern reads. Absent for every other code. */
  readonly valor?: string;
}

/** SII's text with whitespace runs collapsed and each run of control characters (SII writes
 *  U+001A where an accent goes, #245) shown as one U+FFFD. */
function normalizarTexto(valor: string): string {
  return valor
    .replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]+/g, '\ufffd')
    .trim();
}

/** The account's atributos, curated, in SII's order; `null` when they were not read. */
export function atributosCurados(datos: DatosCntr | null): readonly AtributoCurado[] | null {
  const atributos = datos?.atributos;
  if (!atributos) return null;
  return atributos.map((a) => {
    const codigo = a.atrCodigo?.trim() || null;
    const valor = a['valor'];
    return {
      codigo,
      fechaInicio: fechaAtributo(a.fechaInicio),
      activo: activo(a),
      ...(codigo === 'SGPE' && typeof valor === 'string' && { valor: normalizarTexto(valor) }),
    };
  });
}
