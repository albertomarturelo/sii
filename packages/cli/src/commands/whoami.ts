// `sii whoami` — the authenticated account's own identity: razón social/nombre + email.
// Thin call into the @albertomarturelo/sii-core `whoami` task (ADR-003). Session-keyed: reads the
// login principal (ignores the operate pointer). Surfaces the user's OWN PII (opt-in by
// running the command); the values never reach the audit log (ADR-006 / CONVENTIONS).
import type { Command } from 'commander';
import { whoami, formatRut as fmtRut, type Runtime } from '@albertomarturelo/sii-core';
import { emit, out } from '../io.js';

export function registerWhoami(program: Command, runtime: Runtime): void {
  program
    .command('whoami')
    .description(
      'Session-keyed (la cuenta autenticada, ignora operate). Muestra la cuenta autenticada: ' +
        'RUT, tipo, razón social/nombre y email (tu PII propia), y el régimen que el SII registra: ' +
        'el régimen tributario con el nombre que le da el SII, inicio de actividades, término ' +
        'de giro, desde cuándo debe F29 todos los meses, si es ' +
        'segunda categoría y el día de vencimiento del F29. Lo desconocido sale como «—».',
    )
    .option(
      '--atributos',
      'Lista también los atributos del SII de los que sale el régimen: código, fecha de ' +
        'inicio, si está vigente y, solo para SGPE, su texto (donde el SII registra la ' +
        'categoría). Misma lectura.',
    )
    .action(async (opts: { atributos?: boolean }) => {
      const res = await whoami(runtime, { atributos: opts.atributos === true });
      emit(res, () => {
        out(`RUT:   ${fmtRut(res.rut)}`);
        out(`Tipo:  ${res.accountType}`);
        out(`${res.accountType === 'empresa' ? 'Razón social' : 'Nombre'}: ${res.nombre ?? '—'}`);
        out(`Email: ${res.email ?? '—'}`);
        const r = res.regimen;
        const cat = r.segundaCategoria === null ? '—' : r.segundaCategoria ? 'sí' : 'no';
        // In force only, as SII's label (its code when SII sent none); an ended one is in the JSON.
        const vigentes = r.regimenes?.filter((g) => g.activo).map((g) => g.glosa ?? g.codigo);
        const regimen = vigentes === undefined ? null : vigentes.join(', ') || 'ninguno';
        const filas: [string, string | number | null][] = [
          ['Régimen tributario', regimen],
          ['Inicio de actividades', r.inicioActividades],
          ['Término de giro', r.terminoGiro],
          ['F29 todos los meses desde', r.obligadoF29Desde],
          ['Segunda categoría', cat],
          ['Día de vencimiento F29', r.diaF29],
        ];
        const ancho = Math.max(...filas.map(([k]) => k.length)) + 1;
        for (const [k, v] of filas) out(`${`${k}:`.padEnd(ancho)} ${v ?? '—'}`);
        if (res.atributos === undefined) return;
        if (res.atributos === null) {
          out('Atributos: no se pudieron leer');
          return;
        }
        out(`Atributos (${res.atributos.length}):`);
        for (const a of res.atributos) {
          const vigencia = a.activo ? 'vigente' : 'no vigente';
          const valor = a.valor === undefined ? '' : `  «${a.valor}»`;
          out(`  ${a.codigo ?? '—'}  desde ${a.fechaInicio ?? '—'}  ${vigencia}${valor}`);
        }
      });
    });
}
