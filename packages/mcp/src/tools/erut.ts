// `erut_list` / `erut_pdf` MCP tools (ADR-040) — the e-RUT cédulas of the session principal and the
// PDF of a vigente one. Thin calls into the @albertomarturelo/sii-core tasks (ADR-003), session-keyed
// (ADR-005). `erut_pdf` returns the file's PATH, never its content (ADR-022 / ADR-006).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { erutList, erutPdf, type Runtime } from '@albertomarturelo/sii-core';
import { documentosDir } from '@albertomarturelo/sii-core/node';
import { toolText } from '../tool-helpers.js';

export function registerErutTools(server: McpServer, runtime: Runtime): void {
  server.registerTool(
    'erut_list',
    {
      title: 'e-RUT — cédulas RUT electrónicas y su estado',
      description:
        'Session-keyed: las del titular de la sesión (para una empresa, auth_logout y auth_login ' +
        'como ella). Lista las e-RUT (cédula RUT electrónica) que registra el SII: serie, estado ' +
        '(vigente, invalidada_por_contribuyente o invalidada_por_sii), origen, fecha de emisión, ' +
        'si se puede descargar y la persona que puede usarla (usuarioNombre y usuarioRut: datos ' +
        'personales, que pueden ser de un tercero). null en uno de ellos significa que el SII no ' +
        'lo trae o que lo que trae no es válido (p. ej. un RUT con DV incorrecto), no que la ' +
        'e-RUT no tenga usuario. Una lista vacía significa que no hay ninguna emitida. Sólo ' +
        'lectura: no solicita ni invalida e-RUT.',
      annotations: { readOnlyHint: true },
    },
    () => toolText(async () => JSON.stringify(await erutList(runtime), null, 2)),
  );

  server.registerTool(
    'erut_pdf',
    {
      title: 'e-RUT — descargar el PDF',
      description:
        'Session-keyed (titular de la sesión). Descarga el PDF de una e-RUT vigente en la ' +
        'máquina del usuario y devuelve la RUTA del archivo, nunca su contenido: tiene datos ' +
        'personales (nombre, RUT, dirección). Sin serie toma la única vigente; si hay varias, ' +
        'responde un error y la serie se elige con erut_list. Sólo lectura en el SII.',
      inputSchema: {
        serie: z.string().optional().describe('Número de serie, de erut_list.'),
        directorio: z
          .string()
          .optional()
          .describe('Carpeta destino; por defecto documentos bajo $SII_HOME (o ~/.sii).'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ serie, directorio }) =>
      toolText(async () =>
        JSON.stringify(
          await erutPdf(runtime, {
            directorio: directorio ?? documentosDir(),
            ...(serie !== undefined ? { serie } : {}),
          }),
          null,
          2,
        ),
      ),
  );
}
