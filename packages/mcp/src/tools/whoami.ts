// `whoami` MCP tool — the authenticated account's own identity. Thin call into the
// @albertomarturelo/sii-core `whoami` task (ADR-003), read-only. EXPOSES the user's OWN PII
// (razón social/nombre + email) TO THE MODEL — the description declares it (ADR-006 /
// CONVENTIONS: a PII-surfacing task states its exposure). Session-keyed: the login
// principal, not the operate pointer. The audit records the read (rut), never the values.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { whoami, type Runtime } from '@albertomarturelo/sii-core';
import { toolText } from '../tool-helpers.js';

export function registerWhoamiTools(server: McpServer, runtime: Runtime): void {
  server.registerTool(
    'whoami',
    {
      title: 'Cuenta autenticada (whoami)',
      description:
        'Muestra la cuenta con la que estás autenticado en el SII: RUT, tipo (persona/empresa), ' +
        'razón social o nombre, y email. Útil para saber con qué cuenta se está trabajando. ' +
        'También `regimen`, lo que el SII registra para la cuenta: `regimenes` (el régimen ' +
        'tributario como lo nombra el SII: `codigo`, `glosa` con el texto del SII, `fechaInicio`, ' +
        '`activo` e `id` tipado, `null` si el código aún no se observó: usa `glosa`, no adivines ' +
        'por el código; `[]` si no tiene régimen registrado, `null` si no se pudo leer), ' +
        '`inicioActividades` y ' +
        '`terminoGiro` (YYYY-MM-DD), `obligadoF29Desde` (YYYY-MM: desde ese mes debe F29 todos ' +
        'los meses, también sin movimiento, hasta el mes de `terminoGiro` si lo hay), ' +
        '`segundaCategoria` (true: solo honorarios, debe F29 solo en los meses con retención del ' +
        'emisor; false: el SII registra otra cosa, régimen de primera categoría u otra categoría) y ' +
        '`diaF29` (12 o 20). `null` es desconocido: no lo asumas. Con `atributos: true` agrega ' +
        '`atributos`, los registros del SII de los que sale el régimen (`codigo`, `fechaInicio`, ' +
        '`activo` y, solo para SGPE, `valor`), útil para explicar un `null`; `null` si no se ' +
        'pudieron leer. ' +
        'EXPONE PII PROPIA del usuario (nombre/razón social + email) al modelo. Lectura en vivo ' +
        'del principal de la sesión (ignora el puntero operate).',
      inputSchema: { atributos: z.boolean().optional() },
      // readOnly, but it DOES touch SII (a live session restore + portal read), like auth_logout.
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ atributos }) =>
      toolText(async () =>
        JSON.stringify(await whoami(runtime, { atributos: atributos === true }), null, 2),
      ),
  );
}
