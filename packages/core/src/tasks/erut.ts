// Public e-RUT tasks the surfaces call (ADR-003 / ADR-040): list the principal's cédulas with their
// estado, and download one. SESSION-KEYED (ADR-005): no `--rut`, and a representing pointer is
// refused up front. Both prove the session FIRST, by reading the principal's identity from Mi SII,
// and send only that RUT.
// The audit records the RUT and the estado counts: never a serie, a path, or the usuario de la
// cédula, who can be a third party (ADR-006).
import { assertOperatingSelf, readPrincipalIdentity, withSession } from '../auth/index.js';
import { recordAudit } from '../audit/index.js';
import { DEFAULT_SETTINGS } from '../config/index.js';
import { ErutError } from '../errors/index.js';
import { type CedulaErut, fetchCedulas, fetchErutPdf } from '../portal/erut-crep.js';
import { Rut } from '../rut/index.js';
import type { PortalSession, Runtime } from '../seams/index.js';

export type { CedulaErut, EstadoCedula, OrigenCedula } from '../portal/erut-crep.js';

export interface ErutListResult {
  readonly rut: string;
  readonly cedulas: readonly CedulaErut[];
}

export interface ErutPdfArgs {
  /** The cédula to download; without it, the only vigente one. */
  readonly serie?: string;
  /** Destination directory (the surface applies the default, ADR-022). */
  readonly directorio: string;
}

/** A descriptor of the written file, never its bytes (ADR-022). */
export interface ErutPdfDoc {
  readonly rut: string;
  readonly serie: string;
  readonly origen: CedulaErut['origen'];
  readonly fechaEmision: string | null;
  readonly path: string;
  readonly archivo: string;
  readonly bytes: number;
  readonly contentType: 'application/pdf';
}

const pacingMs = (): number => Math.round(1000 / DEFAULT_SETTINGS.rateLimitRps);

const assertSelf = (runtime: Runtime): Promise<void> =>
  assertOperatingSelf(
    runtime,
    (empresa) =>
      new ErutError(
        `La e-RUT es session-keyed: se lee la del titular de la sesión, no la del RUT operado ` +
          `(${empresa}). Para la de esa empresa, inicia sesión como ella ` +
          '(`sii auth logout` y luego `sii auth login`).',
      ),
  );

const conteo = (cedulas: readonly CedulaErut[]): Record<string, number> => ({
  count: cedulas.length,
  vigentes: cedulas.filter((c) => c.estado === 'vigente').length,
});

/** The proven principal and its cédulas. The identity read raises `SessionExpiredError` on a dead
 *  session, so nothing is asked of the e-RUT app without a live one. */
async function leerCedulas(
  runtime: Runtime,
  session: PortalSession,
): Promise<{ rut: Rut; cedulas: CedulaErut[] }> {
  const rut = Rut.parse((await readPrincipalIdentity(session)).rut);
  await runtime.clock.sleep(pacingMs());
  return { rut, cedulas: await fetchCedulas(session, rut) };
}

/** Every e-RUT cédula SII lists for the session principal, with its estado. */
export async function erutList(runtime: Runtime): Promise<ErutListResult> {
  await assertSelf(runtime);
  const start = runtime.clock.now().getTime();
  try {
    const { rut, cedulas } = await withSession(runtime, (s) => leerCedulas(runtime, s));
    recordAudit(runtime, {
      action: 'erut_list',
      result: 'ok',
      rut: rut.canonical,
      ...conteo(cedulas),
      durationMs: runtime.clock.now().getTime() - start,
    });
    return { rut: rut.canonical, cedulas };
  } catch (e) {
    recordAudit(runtime, { action: 'erut_list', result: 'failed' });
    throw e;
  }
}

const ESTADO_TEXTO = {
  vigente: 'vigente',
  invalidada_por_contribuyente: 'invalidada por el contribuyente',
  invalidada_por_sii: 'invalidada por el SII',
} as const;

/** The cédula to download, decided before `pdfGen` is contacted. */
function elegir(cedulas: readonly CedulaErut[], serie: string | undefined): CedulaErut {
  if (serie !== undefined) {
    const hit = cedulas.find((c) => c.serie === serie);
    if (!hit) {
      throw new ErutError(
        'El SII no lista una e-RUT con esa serie para el titular de la sesión. Revisa `erut list`.',
      );
    }
    if (!hit.descargable) {
      throw new ErutError(
        `Esa e-RUT está ${ESTADO_TEXTO[hit.estado]}: el SII sólo entrega el PDF de una vigente.`,
      );
    }
    return hit;
  }
  const vigentes = cedulas.filter((c) => c.descargable);
  if (vigentes.length === 0) {
    throw new ErutError(
      cedulas.length === 0
        ? 'El SII no registra e-RUT emitidas para el titular de la sesión.'
        : 'El titular de la sesión no tiene una e-RUT vigente. Revisa `erut list`.',
    );
  }
  if (vigentes.length > 1) {
    throw new ErutError(
      `Hay ${vigentes.length} e-RUT vigentes. Indica la serie de la que quieres (ver \`erut list\`).`,
    );
  }
  return vigentes[0]!;
}

/** Download one vigente e-RUT as a PDF, written through `runtime.files`. */
export async function erutPdf(runtime: Runtime, args: ErutPdfArgs): Promise<ErutPdfDoc> {
  const files = runtime.files;
  if (!files) {
    throw new ErutError(
      'Este runtime no tiene un FileSink configurado, así que no puede escribir el PDF. ' +
        'Usa `createNodeRuntime()` o inyecta `files`.',
    );
  }
  await assertSelf(runtime);
  const start = runtime.clock.now().getTime();
  try {
    const { doc, cedulas } = await withSession(runtime, async (session) => {
      const { rut, cedulas } = await leerCedulas(runtime, session);
      const cedula = elegir(cedulas, args.serie?.trim());
      await runtime.clock.sleep(pacingMs());
      const bytes = await fetchErutPdf(session, rut, cedula);
      const archivo = `erut-${rut.canonical}-${cedula.serie}.pdf`;
      const path = await files.write(args.directorio, archivo, bytes);
      const doc: ErutPdfDoc = {
        rut: rut.canonical,
        serie: cedula.serie,
        origen: cedula.origen,
        fechaEmision: cedula.fechaEmision,
        path,
        archivo,
        bytes: bytes.length,
        contentType: 'application/pdf',
      };
      return { doc, cedulas };
    });
    recordAudit(runtime, {
      action: 'erut_pdf',
      result: 'ok',
      rut: doc.rut,
      ...conteo(cedulas),
      bytes: doc.bytes,
      durationMs: runtime.clock.now().getTime() - start,
    });
    return doc;
  } catch (e) {
    recordAudit(runtime, { action: 'erut_pdf', result: 'failed' });
    throw e;
  }
}
