// `profile` MCP tool (ADR-038) — the account's registration as Mi SII states it: its addresses
// and actividades económicas.
// Thin call into the @albertomarturelo/sii-core task (ADR-003), read-only, session-keyed
// (ADR-005). The description DECLARES the PII exposure to the model (ADR-006): the domicilio of a
// persona natural is personal data. The audit records counts only.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { profile, type Runtime } from '@albertomarturelo/sii-core';
import { toolText } from '../tool-helpers.js';

export function registerProfileTools(server: McpServer, runtime: Runtime): void {
  server.registerTool(
    'profile',
    {
      title: 'Perfil del contribuyente',
      description:
        'Session-keyed: el registro del titular de la sesión (para una empresa, auth_logout y ' +
        'auth_login como ella). Lo que el SII registra de la cuenta en Mi SII: `direcciones`, ' +
        'cada una con `codigo` (código de sucursal), `tipo` (código y descripción del SII, p. ej. ' +
        'DOMICILIO; un tipo nuevo se lista tal cual), calle, número, depto, comuna, región y ' +
        '`desde` (YYYY-MM-DD); y `actividades`: `glosa`, `vigentes` y `terminadas`, cada una con ' +
        '`codigo`, `descripcion` (el giro), `categoria` (la del SII, p. ej. 1 o 2), `afectaIva`, ' +
        '`fechaInicio` y `fechaTermino`. `terminadas` es null si no se pudo leer (desconocido, no ' +
        '« ninguna »; `errorTerminadas` dice por qué). El texto es el del SII, sin normalizar; ' +
        '`null` si el SII no lo informa. Dos consultas al SII. Expone el domicilio del usuario ' +
        '(dato personal).',
      annotations: { readOnlyHint: true },
    },
    () => toolText(async () => JSON.stringify(await profile(runtime), null, 2)),
  );
}
