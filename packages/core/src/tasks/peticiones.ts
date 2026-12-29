// Public peticiones tasks the surfaces call (ADR-003). Wraps the GWT-RPC facade in
// `withSession` — consume a live session, resolve the body RUT (override > pointer > self,
// ADR-005) — and writes ONE audit receipt. `peticionesList` is BODY-RUT (like RCV): `--rut`/
// operate selects a represented empresa; the operable-set gate lives in `withSession`.
// The audit records only that a read happened (rut + count) — NEVER petition contents
// (materia, estados, the SII messages are PII/business data, ADR-006 / ADR-020).
import { withSession } from '../auth/index.js';
import { recordAudit } from '../audit/index.js';
import { Rut } from '../rut/index.js';
import { fetchMaterias, fetchPeticiones } from '../portal/peticiones.js';
import type { MateriasResult, PeticionesResult } from '../portal/peticiones.js';
import type { AuditEntry, Runtime } from '../seams/index.js';

export type {
  EstadoPeticion,
  MateriaPeticion,
  MateriasResult,
  Peticion,
  PeticionesResult,
} from '../portal/peticiones.js';

interface PeticionesArgs {
  /** Per-call operating RUT override (must be in the operable set); else the pointer. */
  readonly rut?: string;
}

const sessionOpts = (rut?: string): { rut?: string } => (rut !== undefined ? { rut } : {});

function audit(runtime: Runtime, result: string, extra: Partial<AuditEntry>): void {
  recordAudit(runtime, { action: 'peticiones_list', result, ...extra });
}

export async function peticionesList(
  runtime: Runtime,
  args: PeticionesArgs = {},
): Promise<PeticionesResult> {
  const start = runtime.clock.now().getTime();
  try {
    const { res, sessionRut } = await withSession(
      runtime,
      async (session, ctx) => ({
        res: await fetchPeticiones(session, { rut: Rut.parse(ctx.operatingRut) }),
        sessionRut: ctx.sessionRut,
      }),
      sessionOpts(args.rut),
    );
    audit(runtime, 'ok', {
      rut: res.rut,
      count: res.peticiones.length,
      durationMs: runtime.clock.now().getTime() - start,
      ...(res.rut !== sessionRut ? { rutAuth: sessionRut } : {}),
    });
    return res;
  } catch (e) {
    audit(runtime, 'failed', {});
    throw e;
  }
}

/** The materias SII's form offers for a new petición: a public catalog, but SISPAD answers it only
 *  to a live session. It is about no RUT, so it takes none. Read only (ADR-020 amendment). */
export async function peticionesMaterias(runtime: Runtime): Promise<MateriasResult> {
  const action = 'peticiones_materias';
  const start = runtime.clock.now().getTime();
  try {
    const { res, sessionRut } = await withSession(runtime, async (session, ctx) => ({
      res: await fetchMaterias(session),
      sessionRut: ctx.sessionRut,
    }));
    recordAudit(runtime, {
      action,
      result: 'ok',
      rut: sessionRut,
      count: res.materias.length,
      durationMs: runtime.clock.now().getTime() - start,
    });
    return res;
  } catch (e) {
    recordAudit(runtime, { action, result: 'failed' });
    throw e;
  }
}
