// `peticiones_list` / `peticiones_materias` MCP tools — Peticiones Administrativas (SISPAD). Thin
// calls into @albertomarturelo/sii-core tasks (ADR-003), read-only. `peticiones_list` is body-RUT
// (ADR-005): `rut` selects a represented empresa. Its description DECLARES the PII exposure to the
// model (ADR-006): petition contents include SII's free-text messages to the taxpayer.
// `peticiones_materias` is a public catalog about no RUT. zod input schema (ADR-011). The audit
// records only the read (rut + count), never petition contents.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { peticionesList, peticionesMaterias, type Runtime } from '@albertomarturelo/sii-core';
import { toolText } from '../tool-helpers.js';

const rutOpt = (rut?: string): { rut?: string } => (rut ? { rut } : {});

export function registerPeticionesTools(server: McpServer, runtime: Runtime): void {
  server.registerTool(
    'peticiones_list',
    {
      title: 'Peticiones administrativas',
      description:
        'Lista las peticiones administrativas del contribuyente ante el SII (SISPAD) con su ' +
        'timeline de estados (ingresada → … → cerrada) y las fechas. Útil para detectar ' +
        'trámites detenidos, p. ej. "Peticion en espera de Antecedentes" (el SII espera algo ' +
        'del contribuyente). Devuelve número (id interno del SII), folio (el que el SII muestra ' +
        'en pantalla), materia, estado actual y el historial; incluye el mensaje textual del ' +
        'SII cuando existe (qué falta / por qué). Body-RUT: usa rut para una empresa ' +
        'representada. Expone datos personales/tributarios del contribuyente; los mensajes son ' +
        'texto libre del SII y pueden nombrar a un funcionario o a un tercero.',
      inputSchema: {
        rut: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ rut }) =>
      toolText(async () => JSON.stringify(await peticionesList(runtime, rutOpt(rut)), null, 2)),
  );

  server.registerTool(
    'peticiones_materias',
    {
      title: 'Materias de peticiones administrativas',
      description:
        'Lista las materias que ofrece el formulario del SII para ingresar una petición ' +
        'administrativa (código y glosa, en el orden del SII). Úsala para recomendar la materia ' +
        'que corresponde a un trámite: recomienda solo las que aparecen aquí, y si ninguna calza, ' +
        'dilo. Catálogo público, sin datos del contribuyente; requiere sesión y no recibe rut. ' +
        'Solo lectura: no ingresa la petición, eso lo hace el usuario en sii.cl.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => toolText(async () => JSON.stringify(await peticionesMaterias(runtime), null, 2)),
  );
}
