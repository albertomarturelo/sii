// `sii rcv …` — Registro de Compras y Ventas. Thin calls into @albertomarturelo/sii-core tasks
// (ADR-003). Each domain module owns a `commands/<mod>.ts` exporting a
// `register<Mod>(program, runtime)`; `program.ts` just calls it, so the shared
// command tree stays append-only across parallel modules (RCV sets this pattern).
import type { Command } from 'commander';
import {
  formatMoney as money,
  formatRut as fmtRut,
  rcvList,
  rcvListAll,
  rcvSummary,
  RCV_SECCIONES,
  ValidationError,
  type RcvSeccion,
  type RcvSide,
  type Runtime,
} from '@albertomarturelo/sii-core';
import { emit, out } from '../io.js';

const sideOf = (opts: { venta?: boolean }): RcvSide => (opts.venta ? 'VENTA' : 'COMPRA');
// exactOptionalPropertyTypes: only carry `rut` when the override was passed.
const rutOpt = (rut?: string): { rut?: string } => (rut ? { rut } : {});

// `--seccion pendiente` → `PENDIENTE`; `no-incluir` → `NO_INCLUIR`. An unknown name is a
// local validation error; the core refuses a section other than Registro with `--venta`.
const SECCION_HELP =
  'Sección del Registro de Compras: registro (por defecto), pendiente, no-incluir o reclamado. Solo COMPRAS.';
// The human header names a section only when it is not the default Registro.
const seccionLabel = (seccion: RcvSeccion): string => (seccion === 'REGISTRO' ? '' : ` ${seccion}`);
function seccionOpt(seccion?: string): { seccion?: RcvSeccion } {
  if (seccion === undefined) return {};
  const value = seccion.trim().toUpperCase().replace(/-/g, '_');
  const found = RCV_SECCIONES.find((s) => s === value);
  if (!found) {
    throw new ValidationError(
      `Sección desconocida: «${seccion}». Usa registro, pendiente, no-incluir o reclamado.`,
    );
  }
  return { seccion: found };
}

export function registerRcv(program: Command, runtime: Runtime): void {
  const rcv = program.command('rcv').description('Registro de Compras y Ventas (RCV).');

  rcv
    .command('summary')
    .description('Resumen por tipo de documento para un período (COMPRAS por defecto).')
    .argument('<periodo>', 'Período tributario (YYYYMM o YYYY-MM).')
    .option('--venta', 'Consulta el registro de VENTAS (por defecto: COMPRAS).')
    .option('--seccion <seccion>', SECCION_HELP)
    .option('--rut <rut>', 'Operar como una empresa representada (del conjunto operable).')
    .action(async (periodo: string, opts: { venta?: boolean; seccion?: string; rut?: string }) => {
      const res = await rcvSummary(runtime, {
        periodo,
        side: sideOf(opts),
        ...seccionOpt(opts.seccion),
        ...rutOpt(opts.rut),
      });
      emit(res, () => {
        out(`RCV ${res.side} ${res.periodo}${seccionLabel(res.seccion)} — ${fmtRut(res.rut)}`);
        if (res.rows.length === 0) {
          out('Sin documentos en el período.');
          return;
        }
        for (const r of res.rows) {
          out(
            `  ${r.codigoTipoDoc ?? '—'}  ${r.descripcion ?? ''}  docs=${r.totalDocumentos ?? '—'}  total=${money(r.montoTotal)}`,
          );
        }
        if (res.totalDocumentos !== null) out(`Total documentos: ${res.totalDocumentos}`);
      });
    });

  rcv
    .command('list')
    .description(
      'Detalle de documentos de un tipo para un período. Es el REGISTRO del SII: todo lo ' +
        'emitido/recibido por cualquier software; para lo emitido vía el Portal MIPYME con su ' +
        'PDF, usa `dte emitidos`.',
    )
    .argument('<periodo>', 'Período tributario (YYYYMM o YYYY-MM).')
    .requiredOption('--tipo <codigo>', 'Código de tipo de documento DTE (ej. 33, 34, 39).')
    .option('--venta', 'Consulta el registro de VENTAS (por defecto: COMPRAS).')
    .option('--seccion <seccion>', SECCION_HELP)
    .option('--rut <rut>', 'Operar como una empresa representada (del conjunto operable).')
    .action(
      async (
        periodo: string,
        opts: { tipo: string; venta?: boolean; seccion?: string; rut?: string },
      ) => {
        const res = await rcvList(runtime, {
          periodo,
          side: sideOf(opts),
          codigoTipoDoc: opts.tipo,
          ...seccionOpt(opts.seccion),
          ...rutOpt(opts.rut),
        });
        emit(res, () => {
          out(
            `RCV ${res.side} ${res.periodo}${seccionLabel(res.seccion)} tipo ${res.codigoTipoDoc} — ${fmtRut(res.rut)}`,
          );
          if (res.docs.length === 0) {
            out('Sin documentos de este tipo en el período.');
            return;
          }
          for (const d of res.docs) {
            const contraparte = d.rutEmisor ? fmtRut(d.rutEmisor) : '—';
            out(
              `  folio=${d.folio ?? '—'}  ${contraparte}  ${d.fechaEmision ?? '—'}  total=${money(d.montoTotal)}`,
            );
          }
          out(`${res.docs.length} documento(s).`);
        });
      },
    );

  rcv
    .command('all')
    .description('Detalle de TODOS los tipos de documento de un período (una sola sesión).')
    .argument('<periodo>', 'Período tributario (YYYYMM o YYYY-MM).')
    .option('--venta', 'Consulta el registro de VENTAS (por defecto: COMPRAS).')
    .option('--seccion <seccion>', SECCION_HELP)
    .option('--rut <rut>', 'Operar como una empresa representada (del conjunto operable).')
    .action(async (periodo: string, opts: { venta?: boolean; seccion?: string; rut?: string }) => {
      const res = await rcvListAll(runtime, {
        periodo,
        side: sideOf(opts),
        ...seccionOpt(opts.seccion),
        ...rutOpt(opts.rut),
      });
      emit(res, () => {
        out(
          `RCV ${res.side} ${res.periodo}${seccionLabel(res.seccion)} — todos los tipos — ${fmtRut(res.rut)}`,
        );
        if (res.docs.length === 0) {
          out('Sin documentos en el período.');
        } else {
          for (const d of res.docs) {
            const contraparte = d.rutEmisor ? fmtRut(d.rutEmisor) : '—';
            out(
              `  tipo=${d.codigoTipoDoc}  folio=${d.folio ?? '—'}  ${contraparte}  ${d.fechaEmision ?? '—'}  total=${money(d.montoTotal)}`,
            );
          }
          out(`${res.docs.length} documento(s).`);
        }
        // A per-type SII rejection doesn't fail the read — surface which types are missing
        // (ADR-004: never hidden), mirroring `f22 historial`'s `⚠ folio …` line.
        if (res.incomplete) {
          out(`⚠ Resultado incompleto — tipos rechazados por SII: ${res.rejectedTypes.join(', ')}`);
        }
      });
    });
}
