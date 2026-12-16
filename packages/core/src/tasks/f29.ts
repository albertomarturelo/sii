// Public F29 task API the surfaces call (ADR-003). Declaración Mensual de IVA, read-only.
// FASE 1 (robusta, JSON SDI — sin GWT-RPC): three verbs over the two clean SDI-JSON facades
// (propuesta + estado). FASE 2 (ADR-039): the PRESENTED form, by folio, over rfiInternet's
// GWT-RPC `findDeclaracionesByFolio`. Here:
//   - f29Formulario(periodo) — the IVA PROPUESTA's códigos, labeled (glosa) + grouped by the
//     form's sections. `fuente: 'propuesta'` is explicit: it is SII's suggestion, not the filed
//     form. `f29Presentada` (Fase 2, ADR-039) is the filed form, `fuente: 'presentada'`, read
//     by folio from rfiInternet's `findDeclaracionesByFolio`.
//   - f29Overview(desde, hasta) — per-month, from the presented-declaración ESTADO: estado, folio,
//     fecha and the declared `total` ("lo que pagué por mes"), across a date range.
//   - f29Status(periodo) — the raw estado of one month (the declaración records SII holds).
// F29 is SESSION-KEYED (ADR-005): reads ONLY the session principal and REJECTS a representing
// operate pointer UP FRONT (before any session), with an actionable "log in as the empresa"
// message. The período/range is validated locally BEFORE any session.
import { assertOperatingSelf, withSession } from '../auth/index.js';
import { recordAudit } from '../audit/index.js';
import { Periodo } from '../periodo/index.js';
import { Rut } from '../rut/index.js';
import { F29Error, ValidationError } from '../errors/index.js';
import { DEFAULT_SETTINGS } from '../config/index.js';
import { esDeclaracionVigente, fetchF29Estado, fetchF29Propuesta } from '../portal/f29.js';
import { rfiCaller } from '../portal/f29-rfi.js';
import { leerF29Presentada } from '../portal/f29-presentada.js';
import type { F29PresentadaLectura } from '../portal/f29-presentada.js';
import { F29_PDF_TIPOS, fetchF29Pdf } from '../portal/f29-pdf.js';
import type { F29PdfTipo, F29PdfTipoArg } from '../portal/f29-pdf.js';
import type { CodigoF29, DeclaracionEstadoF29, F29Estado } from '../portal/f29.js';
import { F29_CODIGOS, glosaF29, grupoF29 } from '../portal/f29-codigos.js';
import type { F29Grupo } from '../portal/f29-codigos.js';
import type { AuditEntry, Clock, PortalSession, Runtime } from '../seams/index.js';

export type { CodigoF29, DeclaracionEstadoF29, F29Estado, F29Propuesta } from '../portal/f29.js';
export type { F29PdfTipo, F29PdfTipoArg } from '../portal/f29-pdf.js';
export { F29_PDF_TIPO_ARGS, F29_PDF_TIPOS } from '../portal/f29-pdf.js';
export { F29_GRUPO_LABELS } from '../portal/f29-codigos.js';
export type { F29Grupo } from '../portal/f29-codigos.js';

/** A range bound: a multi-month overview never fans out more than this many POSTs at SII. */
const MAX_OVERVIEW_MONTHS = 36;

/** Inter-request pace (ms) for the multi-month overview fan-out — never hammer SII (ADR-004). */
const pacingMs = (): number => Math.round(1000 / DEFAULT_SETTINGS.rateLimitRps);

function audit(runtime: Runtime, action: string, result: string, extra: Partial<AuditEntry>): void {
  recordAudit(runtime, { action, result, ...extra });
}

/** Reject a representing operate pointer BEFORE opening a session (ADR-005, session-keyed), through
 *  the shared helper. The empresa RUT is already user-visible (`operate --list`), so it is safe to
 *  echo; the razón social is PII and is NOT included. */
export function assertSelfOperating(runtime: Runtime): Promise<void> {
  return assertOperatingSelf(
    runtime,
    (empresa) =>
      new F29Error(
        `El F29 es session-keyed: el SII autoriza por el titular de la sesión, no por el RUT ` +
          `operado (${empresa}). Para la F29 de esa empresa, inicia sesión como ella ` +
          '(`sii auth logout` y luego `sii auth login`).',
      ),
  );
}

// --- f29 formulario (propuesta, labeled + grouped) -------------------------------

/** One F29 line: the código, its observed glosa + form sign, and the value. */
export interface LineaF29 {
  readonly codigo: string;
  readonly glosa: string | null; // observed label; null when the código is unobserved
  readonly valor: number | null;
  readonly signo: string; // '+' / '-' / '=' / '' (from the form)
}

export interface F29Formulario {
  readonly rut: string;
  readonly periodo: string; // YYYY-MM
  /** Fase 1 is always 'propuesta' (SII's suggestion). Fase 2 adds 'presentada' (the filed form). */
  readonly fuente: 'propuesta';
  readonly tienePropuesta: boolean;
  /** The propuesta códigos labeled + bucketed by the form's sections (debitos / creditos /
   *  retenciones / otros / totales). An unobserved código lands in `otros` — surfaced, never
   *  hidden (anti-allowlist). */
  readonly grupos: Record<F29Grupo, readonly LineaF29[]>;
}

const EMPTY_GRUPOS = (): Record<F29Grupo, LineaF29[]> => ({
  debitos: [],
  creditos: [],
  retenciones: [],
  otros: [],
  totales: [],
});

/** Label + bucket the propuesta códigos by the form's sections. */
export function agrupar(codigos: readonly CodigoF29[]): Record<F29Grupo, LineaF29[]> {
  const grupos = EMPTY_GRUPOS();
  for (const c of codigos) {
    grupos[grupoF29(c.codigo)].push({
      codigo: c.codigo,
      glosa: glosaF29(c.codigo),
      valor: c.valor,
      signo: F29_CODIGOS[c.codigo]?.signo ?? '',
    });
  }
  return grupos;
}

/** IVA propuesta of one período, labeled + grouped (the contador-readable breakdown).
 *  `fuente: 'propuesta'` — SII's suggestion, not the filed form (that is Fase 2). */
export async function f29Formulario(
  runtime: Runtime,
  args: { periodo: string },
): Promise<F29Formulario> {
  const periodo = Periodo.parse(args.periodo); // fail fast on a bad período — no session opened
  await assertSelfOperating(runtime);
  const start = runtime.clock.now().getTime();
  try {
    const prop = await withSession(runtime, async (session, ctx) =>
      fetchF29Propuesta(session, { rut: Rut.parse(ctx.sessionRut), periodo }),
    );
    const res: F29Formulario = {
      rut: prop.rut,
      periodo: prop.periodo,
      fuente: 'propuesta',
      tienePropuesta: prop.tienePropuesta,
      // Group ONLY the proposed tax códigos (listCodPropuestos). The `listCodAdministrativos`
      // (90xx/91xx) are SII-internal control códigos — not lines the contador reads and absent
      // from the rendered form (so they have no observed glosa) — excluded from the formulario.
      grupos: agrupar(prop.codigos),
    };
    audit(runtime, 'f29_formulario', 'ok', {
      rut: res.rut,
      period: periodo.canonical,
      durationMs: runtime.clock.now().getTime() - start,
    });
    return res;
  } catch (e) {
    audit(runtime, 'f29_formulario', 'failed', { period: periodo.canonical });
    throw e;
  }
}

// --- f29 formulario --presentada (the filed form, by folio; ADR-039) -------------

/** One folio of the período, so a caller can pick another with `folio`. */
export interface FolioF29 {
  readonly folio: number;
  readonly estado: string | null;
}

export interface F29Presentada {
  readonly rut: string;
  readonly periodo: string; // YYYY-MM
  /** The filed form, read from SII by its folio (ADR-039); `propuesta` is `f29Formulario`. */
  readonly fuente: 'presentada';
  readonly tieneDeclaracion: boolean;
  /** The folio read; null when nothing was filed for the período. */
  readonly folio: number | null;
  /** SII's estado label, verbatim. Never turned into « paid » / « unpaid »: SII's stamp is not
   *  in what is read (ADR-039). */
  readonly estado: string | null;
  readonly fechaPresentacion: string | null; // DD/MM/YYYY (código 315)
  /** The folio a modificatoria corrects (código 9902); null on a primitiva. */
  readonly corrigeFolio: number | null;
  readonly total: number | null; // the declared total (91, or 94 with recargo)
  /** Every folio of the período (vigente, rejected, corrected), the one read included. */
  readonly folios: readonly FolioF29[];
  /** The filed códigos labeled + grouped like the propuesta's; an unobserved código lands in
   *  `otros`, never dropped. */
  readonly grupos: Record<F29Grupo, readonly LineaF29[]>;
}

export interface F29PresentadaArgs {
  readonly periodo: string;
  /** One folio of the período. Default: the vigente declaración. */
  readonly folio?: number | undefined;
}

/** What the task reads from SII. Tests pass a fake one; the barrel exports only the task bound
 *  to SII, so no surface reaches the facades (ADR-003). */
export interface F29PresentadaFuentes {
  readonly estado: (session: PortalSession, rut: Rut, periodo: Periodo) => Promise<F29Estado>;
  readonly leer: (
    session: PortalSession,
    folio: number,
    periodo: Periodo,
  ) => Promise<F29PresentadaLectura>;
}

const FUENTES_SII: F29PresentadaFuentes = {
  estado: (session, rut, periodo) => fetchF29Estado(session, { rut, periodo }),
  leer: (session, folio, periodo) => leerF29Presentada(rfiCaller(session), folio, periodo),
};

/** The filed F29 of one período, by folio: its códigos labeled + grouped, its estado, fecha de
 *  presentación, the folio it corrects and its total. Session-keyed (ADR-005). One SDI call for
 *  the período's folios, then one GWT call for the folio, paced (ADR-039). */
export function f29PresentadaCon(
  fuentes: F29PresentadaFuentes,
): (runtime: Runtime, args: F29PresentadaArgs) => Promise<F29Presentada> {
  return async (runtime, args) => {
    const periodo = Periodo.parse(args.periodo); // fail fast, no session opened
    if (args.folio !== undefined && !(Number.isSafeInteger(args.folio) && args.folio > 0)) {
      throw new ValidationError('El folio debe ser un entero positivo.');
    }
    await assertSelfOperating(runtime);
    const start = runtime.clock.now().getTime();
    try {
      const res = await withSession(runtime, async (session, ctx): Promise<F29Presentada> => {
        const rut = Rut.parse(ctx.sessionRut);
        const estado = await fuentes.estado(session, rut, periodo);
        // A saved borrador carries folio 0: only a filed declaración has a folio to read.
        const filed = estado.declaraciones.filter(
          (d): d is DeclaracionEstadoF29 & { folio: number } => d.folio !== null && d.folio > 0,
        );
        const folios = filed.map((d) => ({ folio: d.folio, estado: d.estado }));
        const vacio: F29Presentada = {
          rut: estado.rut,
          periodo: periodo.formatted,
          fuente: 'presentada',
          tieneDeclaracion: false,
          folio: null,
          estado: null,
          fechaPresentacion: null,
          corrigeFolio: null,
          total: null,
          folios,
          grupos: agrupar([]),
        };
        if (filed.length === 0) {
          if (args.folio !== undefined) {
            throw new ValidationError(
              `El período ${periodo.formatted} no tiene declaraciones presentadas.`,
            );
          }
          return vacio;
        }
        const lista = folios.map((f) => `${f.folio} (${f.estado ?? 'sin estado'})`).join(', ');
        const elegida =
          args.folio !== undefined
            ? filed.find((d) => d.folio === args.folio)
            : filed.find(esDeclaracionVigente);
        if (elegida === undefined) {
          throw new ValidationError(
            args.folio !== undefined
              ? `El folio ${args.folio} no es una declaración del período ${periodo.formatted}. ` +
                  `Sus folios: ${lista}.`
              : `El período ${periodo.formatted} no tiene una declaración vigente. ` +
                  `Elige un folio: ${lista}.`,
          );
        }
        await runtime.clock.sleep(pacingMs()); // the SDI call, then the GWT one (ADR-004)
        const l = await fuentes.leer(session, elegida.folio, periodo);
        return {
          ...vacio,
          tieneDeclaracion: true,
          folio: l.folio,
          estado: l.estado,
          fechaPresentacion: l.fechaPresentacion,
          corrigeFolio: l.corrigeFolio,
          total: l.total,
          grupos: agrupar(l.codigos),
        };
      });
      // A receipt only: never a código's value or the total (ADR-039).
      audit(runtime, 'f29_presentada', 'ok', {
        rut: res.rut,
        period: periodo.canonical,
        count: Object.values(res.grupos).reduce((n, g) => n + g.length, 0),
        durationMs: runtime.clock.now().getTime() - start,
      });
      return res;
    } catch (e) {
      audit(runtime, 'f29_presentada', 'failed', { period: periodo.canonical });
      throw e;
    }
  };
}

/** The filed F29 of one período (`fuente: 'presentada'`), read from SII by folio (ADR-039). */
export const f29Presentada = f29PresentadaCon(FUENTES_SII);

// --- f29 status (raw estado of one month) ----------------------------------------

/** The presented/saved F29 records of one período (estado, folio, fecha, total). Session
 *  principal (ADR-005). Empty is a clean "nada presentado", not an error. */
export async function f29Status(runtime: Runtime, args: { periodo: string }): Promise<F29Estado> {
  const periodo = Periodo.parse(args.periodo);
  await assertSelfOperating(runtime);
  const start = runtime.clock.now().getTime();
  try {
    const res = await withSession(runtime, async (session, ctx) =>
      fetchF29Estado(session, { rut: Rut.parse(ctx.sessionRut), periodo }),
    );
    audit(runtime, 'f29_estado', 'ok', {
      rut: res.rut,
      period: periodo.canonical,
      durationMs: runtime.clock.now().getTime() - start,
    });
    return res;
  } catch (e) {
    audit(runtime, 'f29_estado', 'failed', { period: periodo.canonical });
    throw e;
  }
}

// --- f29 overview (per-month totals across a date range) -------------------------

/** One month of the overview: the vigente declaración's estado/folio/fecha + the declared
 *  `total` ("lo que pagué"). A month with no declaración is a clean empty row. */
export interface MesF29 {
  readonly periodo: string; // YYYY-MM
  readonly tieneDeclaracion: boolean;
  readonly estado: string | null;
  readonly folio: number | null;
  readonly fecha: string | null;
  readonly total: number | null; // declared total a pagar of the vigente declaración
}

export interface F29Overview {
  readonly rut: string;
  readonly desde: string; // YYYY-MM
  readonly hasta: string; // YYYY-MM
  readonly meses: readonly MesF29[]; // chronological (desde → hasta)
}

/** Overview range input. ONE semantics for every surface (the policy lives here,
 *  not in the CLI/MCP — they pass their raw args through):
 *  - `anio` (YYYY) — or a bare-`YYYY` `desde` — → the whole calendar year
 *    (an explicit `hasta` may narrow it);
 *  - `desde` (YYYY-MM) alone → that single month;
 *  - nothing → the current calendar year to date (via the injected Clock).
 *  Props admit `undefined` so surfaces forward optional args verbatim
 *  (exactOptionalPropertyTypes-friendly). */
export interface F29OverviewArgs {
  readonly desde?: string | undefined;
  readonly hasta?: string | undefined;
  readonly anio?: string | undefined;
}

/** Resolve the overview args into a concrete [desde, hasta] pair — fail fast on a
 *  malformed value (ValidationError, no session opened). */
function resolveOverviewRange(
  clock: Clock,
  args: F29OverviewArgs,
): { desde: Periodo; hasta: Periodo } {
  if (args.anio !== undefined && args.desde !== undefined) {
    throw new ValidationError('Indica el rango con `anio` O con `desde`/`hasta`, no ambos.');
  }
  if (args.anio !== undefined && !/^\d{4}$/.test(args.anio.trim())) {
    throw new ValidationError(`Año inválido: "${args.anio}" (esperado YYYY).`);
  }
  // A bare-YYYY `desde` is the CLI's year shorthand — same meaning as `anio`.
  const anio =
    args.anio?.trim() ??
    (args.desde !== undefined && /^\d{4}$/.test(args.desde.trim()) ? args.desde.trim() : undefined);
  if (anio !== undefined) {
    const year = Number(anio);
    return {
      desde: Periodo.of(year, 1),
      hasta: args.hasta !== undefined ? Periodo.parse(args.hasta) : Periodo.of(year, 12),
    };
  }
  if (args.desde !== undefined) {
    const desde = Periodo.parse(args.desde);
    return { desde, hasta: args.hasta !== undefined ? Periodo.parse(args.hasta) : desde };
  }
  // Nothing → current calendar year to date. The Clock seam keeps this testable
  // and the core wall-clock-free (ADR-003).
  const now = clock.now();
  return {
    desde: Periodo.of(now.getFullYear(), 1),
    hasta:
      args.hasta !== undefined
        ? Periodo.parse(args.hasta)
        : Periodo.of(now.getFullYear(), now.getMonth() + 1),
  };
}

/** Enumerate the months in [desde, hasta] inclusive (chronological). */
function periodosEnRango(desde: Periodo, hasta: Periodo): Periodo[] {
  const out: Periodo[] = [];
  let y = desde.year;
  let m = desde.month;
  while (y < hasta.year || (y === hasta.year && m <= hasta.month)) {
    out.push(Periodo.of(y, m));
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** Pick the declaración whose total is the month's headline: the vigente one (estadoId 1 /
 *  estado "Vigente"), else the first record. */
function declaracionVigente(decls: readonly DeclaracionEstadoF29[]): DeclaracionEstadoF29 | null {
  return (
    decls.find((d) => d.estadoId === 1 || (d.estado ?? '').toLowerCase().includes('vigente')) ??
    decls[0] ??
    null
  );
}

/** Per-month F29 position across a date range, from the presented-declaración estado: each month's
 *  vigente estado/folio/fecha + the declared `total`. Session principal (ADR-005), paced. */
export async function f29Overview(
  runtime: Runtime,
  args: F29OverviewArgs = {},
): Promise<F29Overview> {
  const { desde, hasta } = resolveOverviewRange(runtime.clock, args); // fail fast — no session opened
  if (desde.year > hasta.year || (desde.year === hasta.year && desde.month > hasta.month)) {
    throw new ValidationError(
      `Rango inválido: "desde" (${desde.formatted}) es posterior a "hasta" (${hasta.formatted}).`,
    );
  }
  const periodos = periodosEnRango(desde, hasta);
  if (periodos.length > MAX_OVERVIEW_MONTHS) {
    throw new ValidationError(
      `Rango demasiado amplio: ${periodos.length} meses (máximo ${MAX_OVERVIEW_MONTHS}). Acota el rango.`,
    );
  }
  await assertSelfOperating(runtime);
  const start = runtime.clock.now().getTime();
  try {
    const result = await withSession(runtime, async (session, ctx) => {
      const rut = Rut.parse(ctx.sessionRut); // session-keyed: always the principal
      const meses: MesF29[] = [];
      for (let i = 0; i < periodos.length; i++) {
        if (i > 0) await runtime.clock.sleep(pacingMs()); // pace each estado POST (ADR-004)
        const est = await fetchF29Estado(session, { rut, periodo: periodos[i]! });
        const vig = declaracionVigente(est.declaraciones);
        meses.push({
          periodo: est.periodo,
          tieneDeclaracion: est.tieneDeclaracion,
          estado: vig?.estado ?? null,
          folio: vig?.folio ?? null,
          fecha: vig?.fecha ?? null,
          total: vig?.total ?? null,
        });
      }
      return { rut: rut.canonical, desde: desde.formatted, hasta: hasta.formatted, meses };
    });
    audit(runtime, 'f29_overview', 'ok', {
      rut: result.rut,
      period: `${desde.canonical}-${hasta.canonical}`,
      durationMs: runtime.clock.now().getTime() - start,
    });
    return result;
  } catch (e) {
    audit(runtime, 'f29_overview', 'failed', { period: `${desde.canonical}-${hasta.canonical}` });
    throw e;
  }
}

// --- f29 pdf (document download) -------------------------------------------------

/** One downloaded artifact. The BYTES are deliberately absent: the file lands on disk and
 *  only this descriptor crosses the task boundary, keeping a PII-dense tax document out of
 *  the LLM's context and out of any transcript (ADR-006 / ADR-022). */
export interface DocumentoF29 {
  readonly tipo: F29PdfTipo;
  readonly path: string; // absolute path written
  readonly archivo: string; // basename
  readonly bytes: number; // size on disk
  readonly contentType: string;
}

export interface F29PdfResult {
  readonly rut: string;
  readonly periodo: string; // YYYY-MM
  readonly folio: number;
  readonly estado: string | null;
  readonly documentos: readonly DocumentoF29[];
  /** True when at least one requested artifact failed — the successful ones are still
   *  returned (and already written to disk). */
  readonly incompleto: boolean;
  /** Verbatim SII message per failed artifact (ADR-004: surfaced, never hidden, never
   *  retried). */
  readonly documentosConError: readonly { tipo: F29PdfTipo; error: string }[];
}

export interface F29PdfArgs {
  readonly periodo: string;
  /** Which artifact(s). Default: `compacto` — the filed form, and the payment receipt when
   *  the período was paid. */
  readonly tipo?: F29PdfTipoArg;
  /** Destination directory. REQUIRED: the pure core cannot know the user's home, so each
   *  surface supplies its default from `DOCUMENTOS_DIR` (`./node` subpath, ADR-016). */
  readonly directorio: string;
  /** Target one declaración when the período holds several (e.g. a vigente plus rejected
   *  ones). Default: the vigente one. */
  readonly folio?: number;
}

/** Local filename — SII's own `Content-Disposition` is generic (`pdfFormularioCompactoV2.pdf`,
 *  no folio/período), so it is useless for archiving several months. Ours sorts
 *  chronologically and stays unambiguous when a período has several folios (ADR-022). */
function nombreArchivo(periodo: Periodo, tipo: F29PdfTipo, folio: number): string {
  return `f29-${periodo.canonical}-${tipo}-${folio}.pdf`;
}

/** Download the F29 PDF(s) of a período to disk and return their descriptors.
 *
 *  Session-keyed (ADR-005): reads the session principal, no `--rut`. The `codInt` the servlet
 *  demands is the estado facade's `codigo`, so one `getDeclaracionConEstados` call supplies
 *  both the folio and its authorization token — no GWT-RPC (ADR-022). Two artifacts are paced
 *  through `Clock.sleep` like any fan-out; a SII refusal surfaces verbatim and is never
 *  retried. */
export async function f29Pdf(runtime: Runtime, args: F29PdfArgs): Promise<F29PdfResult> {
  const files = runtime.files;
  if (!files) {
    throw new F29Error(
      'Este runtime no tiene un FileSink: no se puede escribir el documento. Usa ' +
        '`createNodeRuntime()` o inyecta un `files` seam (ADR-022).',
    );
  }
  const periodo = Periodo.parse(args.periodo);
  const tipos: readonly F29PdfTipo[] =
    args.tipo === 'ambos' ? F29_PDF_TIPOS : [args.tipo ?? 'compacto'];
  await assertSelfOperating(runtime);
  const start = runtime.clock.now().getTime();

  try {
    const res = await withSession(runtime, async (session, ctx) => {
      const rut = Rut.parse(ctx.sessionRut);
      const estado = await fetchF29Estado(session, { rut, periodo });

      const decl =
        args.folio !== undefined
          ? estado.declaraciones.find((d) => d.folio === args.folio)
          : (estado.declaraciones.find((d) => d.estado === 'Vigente') ?? estado.declaraciones[0]);

      if (!decl) {
        throw new F29Error(
          args.folio !== undefined
            ? `No hay una declaración con folio ${args.folio} en el período ${periodo.formatted}.`
            : `No hay declaración presentada para el período ${periodo.formatted}.`,
        );
      }
      if (decl.folio === null || decl.codigo === null) {
        // `codigo` IS the servlet's `codInt` — without it SII refuses the download.
        throw new F29Error(
          `La declaración del período ${periodo.formatted} no trae folio/código de acceso; ` +
            'no se puede descargar el documento.',
        );
      }

      const documentos: DocumentoF29[] = [];
      const documentosConError: { tipo: F29PdfTipo; error: string }[] = [];
      for (const [i, tipo] of tipos.entries()) {
        if (i > 0) await runtime.clock.sleep(pacingMs());
        try {
          const pdf = await fetchF29Pdf(session, {
            tipo,
            rut,
            folio: decl.folio,
            codigo: decl.codigo,
          });
          const archivo = nombreArchivo(periodo, tipo, decl.folio);
          const path = await files.write(args.directorio, archivo, pdf.bytes);
          documentos.push({
            tipo,
            path,
            archivo,
            bytes: pdf.bytes.byteLength,
            contentType: pdf.contentType,
          });
        } catch (e) {
          // One artifact's SII refusal (F29Error) is recorded verbatim and skipped — it must
          // not discard a sibling that ALREADY landed on disk (CONVENTIONS: in a fan-out a
          // per-item error stops the item, not the batch). A session-level failure is not an
          // F29Error and propagates, aborting the whole read.
          if (e instanceof F29Error) {
            documentosConError.push({ tipo, error: e.message });
            continue;
          }
          throw e;
        }
      }
      // Every requested artifact failed → this is a plain failure, not a partial result.
      if (documentos.length === 0 && documentosConError.length > 0) {
        throw new F29Error(documentosConError.map((d) => `${d.tipo}: ${d.error}`).join(' | '));
      }
      return {
        rut: rut.canonical,
        periodo: periodo.formatted,
        folio: decl.folio,
        estado: decl.estado,
        documentos,
        incompleto: documentosConError.length > 0,
        documentosConError,
      };
    });

    // Audit the receipt only: rut, período, folio, which artifacts and their sizes. NEVER the
    // destination path (it can encode user-chosen directory names) and never the contents.
    audit(runtime, 'f29_pdf', 'ok', {
      rut: res.rut,
      period: periodo.canonical,
      folio: res.folio,
      tipos: res.documentos.map((d) => d.tipo).join(','),
      ...(res.incompleto ? { incompleto: true } : {}),
      durationMs: runtime.clock.now().getTime() - start,
    });
    return res;
  } catch (e) {
    audit(runtime, 'f29_pdf', 'failed', { period: periodo.canonical });
    throw e;
  }
}
