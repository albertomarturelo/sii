// `sii peticiones …` — Peticiones Administrativas (SISPAD). Thin calls into
// @albertomarturelo/sii-core tasks (ADR-003). `list` is body-RUT (ADR-005): `--rut` reads a
// represented empresa's petitions. `materias` is a catalog about no RUT. Read-only for now; issuing new petitions is a future write surface.
import type { Command } from 'commander';
import {
  formatRut as fmtRut,
  peticionesList,
  peticionesMaterias,
  type Runtime,
} from '@albertomarturelo/sii-core';
import { emit, out } from '../io.js';

// exactOptionalPropertyTypes: only carry `rut` when the override was passed.
const rutOpt = (rut?: string): { rut?: string } => (rut ? { rut } : {});

export function registerPeticiones(program: Command, runtime: Runtime): void {
  const pet = program
    .command('peticiones')
    .description('Peticiones administrativas ante el SII (SISPAD).');

  pet
    .command('list')
    .description(
      'Body-RUT (tuya o, con --rut, de una empresa que representas). Lista las peticiones ' +
        'administrativas con su timeline de estados.',
    )
    .option('--rut <rut>', 'Operar como una empresa representada (del conjunto operable).')
    .action(async (opts: { rut?: string }) => {
      const res = await peticionesList(runtime, { ...rutOpt(opts.rut) });
      emit(res, () => {
        out(`Peticiones administrativas — ${fmtRut(res.rut)}`);
        if (res.peticiones.length === 0) {
          out('Sin peticiones.');
          return;
        }
        for (const p of res.peticiones) {
          out(`\n  #${p.numero}  ${p.materia ?? '—'}`);
          if (p.folio) out(`  Folio SII: ${p.folio}`);
          out(`  Estado actual: ${p.estadoActual}`);
          for (const e of p.timeline) {
            const fecha = e.fecha ? e.fecha.slice(0, 10) : '—';
            out(`    ${fecha}  ${e.estado}`);
            if (e.mensaje) out(`             ↳ ${e.mensaje}`);
          }
        }
      });
    });

  pet
    .command('materias')
    .description(
      'Requiere sesión, pero no depende de un RUT (catálogo público del SII, sin tus datos). ' +
        'Lista las materias que ofrece el formulario para ingresar una petición administrativa, ' +
        'con su código. Solo lectura: no ingresa ninguna petición.',
    )
    .action(async () => {
      const res = await peticionesMaterias(runtime);
      emit(res, () => {
        out(`Materias para una petición administrativa — ${res.materias.length}`);
        for (const m of res.materias) out(`  ${String(m.codigo).padStart(4)}  ${m.glosa}`);
      });
    });
}
