// `sii profile` — the account's registration as Mi SII states it: its addresses (ADR-038). Thin
// call into the @albertomarturelo/sii-core task (ADR-003). Session-keyed (ADR-005): no `--rut`.
import type { Command } from 'commander';
import {
  formatRut as fmtRut,
  profile,
  type Direccion,
  type Runtime,
} from '@albertomarturelo/sii-core';
import { emit, out } from '../io.js';

/** One address on one line, in the order SII's page writes it. */
function linea(d: Direccion): string {
  return [
    d.calle,
    d.numero && `#${d.numero}`,
    d.bloque && `Block ${d.bloque}`,
    d.departamento && `Depto. ${d.departamento}`,
    d.villaPoblacion,
    d.ciudad,
    d.comuna.nombre,
    d.region.nombre,
  ]
    .filter(Boolean)
    .join(', ');
}

export function registerProfile(program: Command, runtime: Runtime): void {
  program
    .command('profile')
    .description(
      'Session-keyed (tu propio registro; para una empresa, inicia sesión como ella). Lo que el ' +
        'SII registra de la cuenta en Mi SII: sus direcciones (casa matriz y sucursales), cada una ' +
        'con su código de sucursal, el tipo que el SII le da y desde cuándo. Una consulta al SII, ' +
        'solo lectura. Expone tu domicilio (dato personal).',
    )
    .action(async () => {
      const r = await profile(runtime);
      emit(r, () => {
        out(`Perfil — ${fmtRut(r.rut)}`);
        out('\n  Direcciones');
        if (r.direcciones.length === 0) {
          out('    No registra información.');
          return;
        }
        for (const d of r.direcciones) {
          out(
            `    ${d.codigo ? `#${d.codigo}` : '—'}  ${d.tipo.descripcion ?? '—'}  ${linea(d)}` +
              `  desde ${d.desde ?? '—'}`,
          );
        }
      });
    });
}
