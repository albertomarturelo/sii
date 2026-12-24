// The `sii` MCP stdio server (ADR-003): every Resource/Tool is a thin call into a
// @albertomarturelo/sii-core task — it never reaches past the task layer. The Clave NEVER crosses
// this boundary: auth_login delegates to the browser flow and takes no password
// argument (ADR-006). consoleLogin is deliberately unreachable here — it lives in
// the CLI-only `@albertomarturelo/sii-core/cli` subpath, which this package never imports.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  HOSTS,
  authStatus,
  listOperable,
  login,
  logout,
  operate,
  operateSelf,
  operatingStatus,
  statusRefresh,
  type Runtime,
} from '@albertomarturelo/sii-core';
import { toolText } from './tool-helpers.js';
import { ISSUE_CLASS } from './issue-kinds.js';

/** A tool result is the task's object, the same one `sii <cmd>` prints as JSON (ADR-012). */
const json = (value: unknown): string => JSON.stringify(value, null, 2);

// Domain read surfaces — each module owns a tools/<mod>.ts register fn (append-only).
import { registerWhoamiTools } from './tools/whoami.js';
import { registerRcvTools } from './tools/rcv.js';
import { registerF22Tools } from './tools/f22.js';
import { registerF29Tools } from './tools/f29.js';
import { registerDteTools } from './tools/dte.js';
import { registerBteTools } from './tools/bte.js';
import { registerPeticionesTools } from './tools/peticiones.js';
import { registerCarpetaTools } from './tools/carpeta.js';
import { registerAlertasTools } from './tools/alertas.js';
import { registerBienesRaicesTools } from './tools/bienes-raices.js';
import { registerErutTools } from './tools/erut.js';
import { registerProfileTools } from './tools/profile.js';

const jsonResource = (uri: URL, value: unknown) => ({
  contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(value, null, 2) }],
});

// The published version, read from this package's own package.json at runtime (one
// level up from dist/) so the MCP handshake reports the real release, never drifting.
const pkgVersion = (createRequire(import.meta.url)('../package.json') as { version: string })
  .version;

// The issue guide (ADR-037), shipped through package.json `files` and read one level up from
// dist/ (from src/ under vitest), like package.json above. Read per request: static text.
const ISSUE_GUIDE = new URL('../issue-guide.md', import.meta.url);

// What the model reads at the handshake: when to open sii://issues/guide. The likely-bug kinds
// come from the same typed map the guide's table is tested against, so the two cannot drift.
const likelyBug = Object.entries(ISSUE_CLASS)
  .filter(([, c]) => c === 'likely bug')
  .map(([kind]) => `\`${kind}\``)
  .join(' o ');
const INSTRUCTIONS = [
  'Servidor MCP de sii: el SII de Chile para un contribuyente. Cada error de tool trae un `type` estable.',
  `Si una tool falla con ${likelyBug}, con un \`type\` « suspect » cuya condición se cumple, o el usuario pide algo que ninguna tool hace, lee sii://issues/guide antes de sugerir un issue en GitHub.`,
  'Solo redactas el borrador, sin RUT, nombres, montos, folios ni períodos; el usuario decide si lo publica.',
].join('\n');

/** Build the MCP server over an injected Runtime (tests pass fakes; no SII). */
export function buildServer(runtime: Runtime): McpServer {
  const server = new McpServer(
    { name: 'sii', version: pkgVersion },
    { instructions: INSTRUCTIONS },
  );

  // --- Resources: read-only context the model reads to orient (ROADMAP) ---
  server.registerResource(
    'session',
    'sii://session',
    {
      title: 'Sesión SII',
      description: 'Estado LOCAL de la sesión (autenticado, RUT, fuente). No toca el portal.',
      mimeType: 'application/json',
    },
    async (uri) => jsonResource(uri, await authStatus(runtime)),
  );

  server.registerResource(
    'operating',
    'sii://operating',
    {
      title: 'Operando como',
      description:
        'RUT operativo actual (tú mismo o una empresa representada). null si no hay sesión.',
      mimeType: 'application/json',
    },
    async (uri) => jsonResource(uri, await operatingStatus(runtime)),
  );

  server.registerResource(
    'operable',
    'sii://operable',
    {
      title: 'Conjunto operable',
      description:
        'RUT que la cuenta puede operar (tú mismo + empresas representadas). null si no hay sesión.',
      mimeType: 'application/json',
    },
    async (uri) => jsonResource(uri, await listOperable(runtime)),
  );

  server.registerResource(
    'config',
    'sii://config',
    {
      title: 'Configuración SII',
      description: 'Hostnames de producción del SII (única fuente de verdad, ADR-004).',
      mimeType: 'application/json',
    },
    async (uri) => jsonResource(uri, HOSTS),
  );

  server.registerResource(
    'issues-guide',
    'sii://issues/guide',
    {
      title: 'Guía para reportar un issue',
      description:
        'Cuándo vale la pena un issue en el repo de sii, cómo leer el `type` de un error y cómo ' +
        'redactar el borrador sin datos del usuario (ADR-037). Texto estático; no toca el portal.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        { uri: uri.href, mimeType: 'text/markdown', text: await readFile(ISSUE_GUIDE, 'utf8') },
      ],
    }),
  );

  // --- Tools: actions, each a thin call into a @albertomarturelo/sii-core task ---
  // NOTE: auth_login can block up to the browser-login budget (~180s) while the
  // user types the Clave into SII's page. Some MCP clients enforce a shorter
  // tool-call timeout — confirm/tune the budget when live-validating in Claude
  // Desktop (a credential-free, CLI-only fast path stays out of MCP by design).
  server.registerTool(
    'auth_login',
    {
      title: 'Iniciar sesión (navegador)',
      description:
        'Abre el navegador en la página del SII para que el usuario escriba su Clave Tributaria. ' +
        'NUNCA recibe la Clave como argumento (ADR-006); persiste solo cookies. Idempotente sobre una sesión viva. ' +
        'www2=true añade además la sesión de la plataforma www2 (necesaria para carpeta_*): el mismo ' +
        'navegador abre la página OAuth del SII y el usuario vuelve a escribir su Clave ahí (ADR-026). ' +
        'Devuelve { authenticated, rut, reason } (reason "already_authenticated" si ya había sesión) ' +
        'y, con www2=true, el estado de esa capa en www2.',
      inputSchema: { www2: z.boolean().optional() },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    ({ www2 }) => toolText(async () => json(await login(runtime, www2 ? { www2: true } : {}))),
  );

  server.registerTool(
    'auth_status',
    {
      title: 'Estado de sesión',
      description:
        'Lectura LOCAL de la sesión (quién soy, operando-como). refresh=true lee la identidad desde el portal (requiere sesión viva). ' +
        'Devuelve { authenticated, rut, sessionSource, www2, loginBlocked, operating }; authenticated=false ⇒ usa auth_login; ' +
        'www2.authenticated=false ⇒ auth_login con www2=true para la Carpeta Tributaria. loginBlocked lista los RUT cuyo ' +
        'login desatendido (CLI) quedó bloqueado tras un rechazo: lo levanta una persona en la terminal, nunca esta tool. ' +
        'Con refresh=true: { rut, nombre, accountType, www2 }.',
      inputSchema: { refresh: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    ({ refresh }) =>
      toolText(async () => {
        if (refresh) return json(await statusRefresh(runtime));
        const status = await authStatus(runtime);
        // The rejection latch (ADR-028) is reported, never lifted here: unblock is CLI-only.
        const operating =
          status.authenticated && status.rut ? await operatingStatus(runtime) : null;
        return json({ ...status, operating });
      }),
  );

  // logout carries NO secret (best-effort server close + local cookie wipe), so
  // ADR-006 does not bar it from MCP — switching accounts is logout→login (ADR-005).
  server.registerTool(
    'auth_logout',
    {
      title: 'Cerrar sesión',
      description:
        'Cierra la sesión: intenta cerrarla en el servidor (mejor esfuerzo) y borra las cookies locales. ' +
        'No recibe argumentos. Para cambiar de cuenta: auth_logout y luego auth_login. ' +
        'Devuelve { loggedOut, serverClosed, www2Closed, www2ValidUntil? }: serverClosed=false ⇒ solo se ' +
        'borró la sesión local; www2ValidUntil presente ⇒ el SII no revoca la sesión www2 y sigue válida ' +
        'hasta esa hora (sus cookies ya se borraron de este equipo).',
      // Touches SII: the best-effort server-side close is a real portal call (like auth_login).
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    () => toolText(async () => json(await logout(runtime))),
  );

  server.registerTool(
    'operate',
    {
      title: 'Operar como',
      description:
        'Selecciona el RUT bajo el que operas: una empresa representada (rut) o tú mismo (self=true). ' +
        'list=true LISTA los RUT que puedes operar (tú mismo + empresas representadas). ' +
        'Validado contra el conjunto operable. Sin argumentos, reporta el contexto actual. ' +
        'Devuelve el contexto { operatingRut, selfRut, isSelf, razonSocial }; con list=true, ' +
        '{ operatingRut, operable: [{ rut, razonSocial, isSelf }] }. Sin sesión: { operating: null } ' +
        '(o { operable: null } con list=true) ⇒ usa auth_login.',
      inputSchema: {
        rut: z.string().optional(),
        self: z.boolean().optional(),
        list: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false },
    },
    ({ rut, self, list }) =>
      toolText(async () => {
        // The same objects `sii operate` prints, including its no-session shapes.
        if (list) return json((await listOperable(runtime)) ?? { operable: null });
        if (self) return json((await operateSelf(runtime)).context);
        if (rut) return json((await operate(runtime, rut)).context);
        return json((await operatingStatus(runtime)) ?? { operating: null });
      }),
  );

  // --- domain read surfaces (one register call per module — append-only) ---
  registerWhoamiTools(server, runtime);
  registerRcvTools(server, runtime);
  registerF22Tools(server, runtime);
  registerF29Tools(server, runtime);
  registerDteTools(server, runtime);
  registerBteTools(server, runtime);
  registerPeticionesTools(server, runtime);
  registerCarpetaTools(server, runtime);
  registerAlertasTools(server, runtime);
  registerBienesRaicesTools(server, runtime);
  registerErutTools(server, runtime);
  registerProfileTools(server, runtime);

  return server;
}
