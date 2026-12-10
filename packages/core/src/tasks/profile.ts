// Public profile task the surfaces call (ADR-003 / ADR-038). Wraps the Mi SII facade in
// `withSession` and writes ONE audit receipt. SESSION-KEYED (ADR-005): Mi SII answers for the
// principal, so the task takes no `--rut` and refuses a representing pointer up front.
// The audit records the read only (rut + counts), never an address (ADR-006).
import { assertOperatingSelf, withSession } from '../auth/index.js';
import { recordAudit } from '../audit/index.js';
import { ProfileError } from '../errors/index.js';
import { fetchProfile, type Direccion } from '../portal/profile-misii.js';
import type { Runtime } from '../seams/index.js';

export type { Direccion } from '../portal/profile-misii.js';

export interface ProfileResult {
  readonly rut: string;
  /** The addresses SII holds for the account (casa matriz and any sucursal), in SII's order. */
  readonly direcciones: readonly Direccion[];
}

/** The session principal's registration as Mi SII states it: today its addresses. */
export async function profile(runtime: Runtime): Promise<ProfileResult> {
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
  try {
    const result = await withSession(runtime, async (session, ctx) => {
      const { direcciones } = await fetchProfile(session);
      return { rut: ctx.sessionRut, direcciones };
    });
    recordAudit(runtime, {
      action: 'profile',
      result: 'ok',
      rut: result.rut,
      count: result.direcciones.length,
      durationMs: runtime.clock.now().getTime() - start,
    });
    return result;
  } catch (e) {
    recordAudit(runtime, { action: 'profile', result: 'failed' });
    throw e;
  }
}
