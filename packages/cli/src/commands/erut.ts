// `sii erut …` — the e-RUT (« Cédula RUT electrónica ») cédulas of the session principal (ADR-040).
// Thin calls into @albertomarturelo/sii-core tasks (ADR-003). Session-keyed (ADR-005): no `--rut`.
import type { Command } from 'commander';
import {
  erutList,
  erutPdf,
  formatRut as fmtRut,
  type EstadoCedula,
  type Runtime,
} from '@albertomarturelo/sii-core';
import { documentosDir } from '@albertomarturelo/sii-core/node';
import { emit, err, messageOf, out } from '../io.js';
import type { FileOpener } from '../open-file.js';

const ESTADO: Record<EstadoCedula, string> = {
  vigente: 'VIGENTE',
  invalidada_por_contribuyente: 'INVALIDADA POR EL CONTRIBUYENTE',
  invalidada_por_sii: 'INVALIDADA POR EL SII',
};

export function registerErut(program: Command, runtime: Runtime, open: FileOpener): void {
  const erut = program
    .command('erut')
    .description('e-RUT (cédula RUT electrónica): estado y descarga.');

  erut
    .command('list')
    .description(
      'Session-keyed (titular de la sesión; para una empresa, inicia sesión como ella). Lista ' +
        'las e-RUT que registra el SII, con serie, estado (vigente o invalidada, y por quién), ' +
        'fecha de emisión y la persona que puede usarla (nombre y RUT: datos personales, que ' +
        'pueden ser de un tercero). Solo lectura: no solicita ni invalida ninguna.',
    )
    .action(async () => {
      const r = await erutList(runtime);
      emit(r, () => {
        out(`e-RUT — ${fmtRut(r.rut)}`);
        if (r.cedulas.length === 0) {
          out('  El SII no registra e-RUT emitidas.');
          return;
        }
        for (const c of r.cedulas) {
          out(
            `  serie=${c.serie}  ${ESTADO[c.estado]}  emitida=${c.fechaEmision ?? '—'}  ${c.origen}`,
          );
          const rut = c.usuarioRut === null ? '—' : fmtRut(c.usuarioRut);
          out(`    usuario: ${c.usuarioNombre ?? '—'}  RUT ${rut}`);
        }
      });
    });

  erut
    .command('pdf')
    .description(
      'Session-keyed (titular de la sesión). Descarga el PDF de una e-RUT vigente y devuelve su ' +
        'ruta, nunca su contenido. Sin --serie toma la única vigente; si hay varias, pide ' +
        'elegir. El archivo contiene datos personales (nombre, RUT, dirección).',
    )
    .option('--serie <serie>', 'Número de serie de la e-RUT (ver `erut list`).')
    .option(
      '--out <dir>',
      'Carpeta destino (por defecto, documentos bajo $SII_HOME, o ~/.sii sin ella).',
      documentosDir(),
    )
    .option('--open', 'Abre el PDF guardado en el visor del sistema (macOS y Linux).')
    .action(async (opts: { serie?: string; out: string; open?: boolean }) => {
      const r = await erutPdf(runtime, {
        directorio: opts.out,
        ...(opts.serie !== undefined ? { serie: opts.serie } : {}),
      });
      emit(r, () => {
        out(`e-RUT ${fmtRut(r.rut)} — serie ${r.serie}, emitida ${r.fechaEmision ?? '—'}`);
        out(`  ${r.path} (${r.bytes} bytes)`);
      });
      if (opts.open) {
        // The file is saved and the result printed: a viewer that fails is only a warning.
        try {
          await open(r.path);
        } catch (e) {
          err(`Aviso: el PDF se guardó, pero no se pudo abrir (${messageOf(e)}).`);
        }
      }
    });
}
