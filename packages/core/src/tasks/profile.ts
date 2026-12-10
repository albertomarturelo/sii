// Public profile task the surfaces call (ADR-003 / ADR-038). Wraps the Mi SII facade in
// `withSession` and writes ONE audit receipt. SESSION-KEYED (ADR-005): Mi SII answers for the
// principal, so the task takes no `--rut` and refuses a representing pointer up front.
// The audit records the read only (rut + counts), never an address or an activity (ADR-006).
import { assertOperatingSelf, withSession } from '../auth/index.js';
import { recordAudit } from '../audit/index.js';
import { DEFAULT_SETTINGS } from '../config/index.js';
import { AbortedError, NetworkError, ProfileError } from '../errors/index.js';
import { checkAborted } from '../errors/abort.js';
import {
  fetchActividadesTerminadas,
  fetchProfile,
  type Actividad,
  type Direccion,
} from '../portal/profile-misii.js';
import type { Runtime } from '../seams/index.js';

export type { Actividad, Direccion } from '../portal/profile-misii.js';

const pacingMs = (): number => Math.round(1000 / DEFAULT_SETTINGS.rateLimitRps);

export interface ActividadesEconomicas {
  /** SII's descriptive glosa of the account's activity, verbatim. */
  readonly glosa: string | null;
  /** The actividades in force (`fechaTermino` always `null`). */
  readonly vigentes: readonly Actividad[];
  /** The ended ones. `null` when SII's answer could not be read: unknown, never « none ». */
  readonly terminadas: readonly Actividad[] | null;
  /** Why `terminadas` is `null`; present only then. */
  readonly errorTerminadas?: string;
}

export interface ProfileResult {
  readonly rut: string;
  /** The addresses SII holds for the account (casa matriz and any sucursal), in SII's order. */
  readonly direcciones: readonly Direccion[];
  readonly actividades: ActividadesEconomicas;
}

/** The session principal's registration as Mi SII states it: its addresses and actividades.
 *  `signal` lets an embedder with a deadline stop between the two SII calls (ADR-031): a cut
 *  throws `AbortedError`, never a partial profile, and an already-aborted signal throws before
 *  any session is opened. */
export async function profile(
  runtime: Runtime,
  args: { signal?: AbortSignal | undefined } = {},
): Promise<ProfileResult> {
  await assertOperatingSelf(
    runtime,
    (empresa) =>
      new ProfileError(
        `El perfil es session-keyed: Mi SII responde por el titular de la sesión, no por el ` +
          `RUT operado (${empresa}). Para el de esa empresa, inicia sesión como ella ` +
          '(`sii auth logout` y luego `sii auth login`).',
      ),
  );
  const start = runtime.clock.now().getTime();
  let llamadas = 0;
  try {
    checkAborted(args.signal); // before the session: an expired deadline costs SII nothing
    const result = await withSession(runtime, async (session, ctx) => {
      const { direcciones, actividades } = await fetchProfile(session);
      llamadas++;
      checkAborted(args.signal); // before the pause, so a cut does not waste it
      await runtime.clock.sleep(pacingMs()); // two SII calls (ADR-004)
      checkAborted(args.signal); // right before the next request
      // A failure of this second call loses only the ended activities (ADR-038); a dead session
      // (NotAuthenticated / SessionExpired) is not caught and aborts the whole read.
      let terminadas: readonly Actividad[] | null;
      let errorTerminadas: string | undefined;
      try {
        terminadas = await fetchActividadesTerminadas(session);
        llamadas++;
      } catch (e) {
        if (!(e instanceof ProfileError || e instanceof NetworkError)) throw e;
        terminadas = null;
        errorTerminadas = e.message;
      }
      return {
        rut: ctx.sessionRut,
        direcciones,
        actividades: {
          ...actividades,
          terminadas,
          ...(errorTerminadas !== undefined && { errorTerminadas }),
        },
      };
    });
    recordAudit(runtime, {
      action: 'profile',
      result: 'ok',
      rut: result.rut,
      count: result.direcciones.length,
      actividades: result.actividades.vigentes.length,
      ...(result.actividades.terminadas === null && { incompleto: true }),
      durationMs: runtime.clock.now().getTime() - start,
    });
    return result;
  } catch (e) {
    const result = e instanceof AbortedError ? 'aborted' : 'failed';
    recordAudit(runtime, {
      action: 'profile',
      result,
      ...(result === 'aborted' && { llamadas }),
    });
    throw e;
  }
}
