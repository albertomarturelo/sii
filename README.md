# sii (TypeScript)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Núcleo TypeScript + CLI + servidor MCP para automatizar interacciones rutinarias
con el SII de Chile, para un usuario sobre su propio RUT y las empresas que está
autorizado a representar. Pensado para usarse en **Claude Code** y **Claude Desktop**,
y también para que un **agente** (un bot, un cron, un CI) opere la cuenta sin nadie al
teclado a través de la CLI ([Uso autónomo](#uso-autónomo-agentes-cron-ci)).

Reescritura desde cero en TypeScript del `sii-cli` (Python) ya probado: el
conocimiento del SII y los guardrails se **portan**; el código se escribe nuevo.

> ⚠️ **Herramienta no oficial.** Este proyecto **no está afiliado al SII ni
> respaldado por él**. Se entrega "tal cual" (ver [LICENSE](LICENSE)), sin garantía
> de ningún tipo. Cada usuaria/o es responsable de cumplir los términos de servicio
> del SII y la legislación chilena. Automatiza el portal de un ente público: úsalo
> con criterio (la cuenta se bloquea tras intentos fallidos; nunca reintentar tras
> un bloqueo).

## Estado

Superficies de **lectura** operativas y validadas en vivo: autenticación
(`auth`), representación (`operate`), **RCV**, **F22** (status / formulario /
observaciones / historial / terceros), **F29** (Fase 1), **BTE/BHE**, **DTE autorizados**
(consulta pública), **whoami** (tu cuenta y tu régimen tributario, con el nombre que le da el SII), **perfil** (tus direcciones y actividades económicas registradas), **peticiones administrativas** (SISPAD), **bienes raíces**
(predios y cuotas de contribuciones por pagar) y **alertas** (lo que el SII tiene pendiente
contigo y no te avisa).

El login de la CLI **no usa navegador**
([ADR-027](docs/decisions/027-http-portal-driver.md)): es un POST directo al formulario
del SII y se guardan solo cookies. La Clave puede venir de cuatro fuentes, siempre
nombradas en la línea de comandos y sin respaldo implícito de una a otra:
- la **consola** (por defecto, Clave oculta);
- el **llavero del sistema** (`--keyring`, la Clave que tú guardaste en Keychain o Secret
  Service; [ADR-025](docs/decisions/025-keyring-secret-store.md));
- una **variable de entorno que nombras** (`--clave-env <VAR>`);
- **stdin** (`--clave-stdin`).

Las dos últimas existen para el uso desatendido (cron, CI, agentes). Las reglas del
login y del bloqueo tras un rechazo están en [Cómo funciona el login](#cómo-funciona-el-login).
La CLI nunca escribe la Clave en ningún lado. El servidor MCP no tiene acceso al llavero ni recibe la Clave: su `auth_login` abre
tu navegador en la página real del SII.

**Carpeta Tributaria**: `carpeta instituciones` lee la lista vigente de instituciones
destinatarias directamente del SII (los códigos cambian, así que no se empaqueta ninguno).
Vive en la plataforma **www2** del SII, que autoriza con una **sesión propia**: un segundo
login cookies-only en el que tecleas la Clave en la página OAuth real del SII, nunca
headless, porque ahí corre reCAPTCHA
([ADR-026](docs/decisions/026-www2-app-session-login.md)). Esa sesión la abre solo el MCP
(`auth_login` con `www2`), así que **la Carpeta es solo MCP**
([ADR-027](docs/decisions/027-http-portal-driver.md)). Ambas sesiones conviven en el mismo
archivo; `auth status` las muestra y `auth logout` cierra las dos.

Primera superficie de **descarga de documentos**: `f29 pdf`, que guarda en disco
el F29 presentado de un mes —el formulario tal como lo imprime el SII y, cuando el
período fue pagado, **su comprobante de pago**— y el Certificado de Declaración.

Superficies de **escritura**: `bte emit` (emisión de Boletas de Honorarios Electrónicas) y
`f29 submit` (presentar el F29 con la propuesta del SII, o un mes sin movimiento con
`--sin-movimiento`; solo declara, nunca paga —
[ADR-029](docs/decisions/029-f29-submit-propuesta.md)). Las dos parten por una vista previa y
exigen repetir el monto para el paso irreversible.

**Facturación por el Portal MIPYME** (`sii dte`): prepara una factura (DTE 33/34) con
la Clave —sin certificado digital—, la guarda como **borrador**, te da el PDF de vista
previa, y lee los documentos que una empresa ya emitió por el portal, con sus PDF.
**Solo borradores: la emisión no está implementada a propósito** — la firma ahí es del
lado del servidor, así que la Clave sola bastaría para emitir un documento con validez
legal, y ese paso irreversible queda contigo en la UI del SII
([ADR-023](docs/decisions/023-factura-borradores-only.md)).

**Novedades en 0.11.0:** la CLI ya no usa navegador y puede operar sin teclado (variable
de entorno o stdin, con un bloqueo que protege la cuenta tras un rechazo de Clave). Qué se
decidió y por qué: [Decisiones de 0.11.0](#decisiones-de-0110).

**Novedades en 0.12.0:** un agente ya puede recuperarse solo.
- **Errores con un tipo estable.** Cada error trae un `type` (`session_expired`,
  `login_blocked`, `rate_limited`…) junto al mensaje del SII tal cual. Un agente, un script o
  un sistema que embebe el núcleo decide por `type` y no por el texto. Funciona igual en la
  CLI, el MCP y la librería ([Uso autónomo](#uso-autónomo-agentes-cron-ci)).
- **Una sesión muerta se detecta como muerta.** Sin navegador, el SII podía cerrar la sesión
  sin que se notara, y `login` respondía «ya autenticado» sin volver a entrar. Ahora una
  sesión solo cuenta como viva si Mi SII devuelve tu identidad.

**Novedades en 0.14.0:** **lo que otros informaron de ti** (`f22 terceros`).
- **Qué es:** lo que tus empleadores, bancos, AFP, AGF y corredoras declararon al SII sobre ti,
  DJ por DJ. Es la información con que el SII arma tu propuesta de Renta y contra la que revisa
  una observación como la B102. Antes solo se veía en el portal.
- **Cómo se pide:**
  - sin `--dj`, el resumen por DJ con sus totales, en **una** consulta al SII;
  - con `--dj <código>`, las filas de esa DJ: folio, declarante, fecha, el `estado` que el SII
    marca en cada fila y las columnas propias de esa DJ.
- **Tus datos y los de terceros:** tu propio RUT y tu nombre se omiten de las filas. Los datos
  del declarante, que puede ser una persona natural, sí aparecen.
- **También en 0.14.0:** `operate --list` muestra el nombre de tu cuenta, no tu RUT (tras un
  nuevo login).

**Novedades en 0.15.0:** **lo que el SII no te avisa** (`alertas`) y **presentar el F29**
(`f29 submit`).
- **`alertas`:** en una sola sesión, las observaciones del F22 de los últimos 3 años, los F29
  guardados sin enviar, rechazados o sin declarar pasado su vencimiento (últimos 12 meses), y
  el último estado de cada petición administrativa.
  - Cada alerta trae un `id` estable: una rutina diaria avisa solo de lo nuevo, sin que la CLI
    guarde nada. `--desde` filtra por fecha y `--fuentes` limita las ~20 consultas al SII.
  - Un mes sin F29 solo cuenta dentro de tu ventana de obligación, que se lee de Mi SII: desde
    el inicio de actividades, con el día de vencimiento de tu régimen. Una empresa Pro Pyme General la
    recibe aunque nunca haya presentado; una cuenta que no declara F29 ve `no_declarante`.
- **`f29 submit`:** `sii f29 submit <periodo>` muestra la propuesta del SII, los códigos que
  calculan sus fórmulas y el TOTAL A PAGAR; `--confirm <total>` la presenta tal cual.
  - Se niega antes de presentar si el SII calcula otro total o si el borrador validado no
    coincide con la propuesta: que el SII diga «no presenta errores» no basta.
  - No paga. Una respuesta perdida tras el envío se informa como sin confirmar y nunca se
    reenvía, porque un segundo envío es una rectificatoria.
  - Verificado byte a byte contra el navegador en capturas reales; la primera presentación en
    vivo de una propuesta por la CLI está pendiente (#162). Revisa la propuesta antes de
    confirmar: puede venir incompleta (PPM, retenciones, documentos fuera del RCV).
- **Cambio para clientes MCP:** `auth_login`, `auth_status`, `auth_logout` y `operate`
  devuelven el mismo JSON que `sii <cmd> --json`, en vez de texto.

**Novedades en 0.19.0:** **un mes sin movimiento** (`f29 submit --sin-movimiento`) y **tus
bienes raíces** (`bienes-raices list`).
- **`f29 submit --sin-movimiento`:** presenta el F29 de un mes sin movimiento por la ruta
  «Declarar sin movimiento» del SII, que no es la de la propuesta. Vista previa primero (no
  guarda nada en el SII); `--sin-movimiento --confirm 0` lo presenta.
  - Tú afirmas que el mes no tuvo movimiento: una propuesta vacía no lo prueba.
  - Se niega si el SII tiene propuesta, si valida algún código con valor, si el mes no ha
    terminado o si el mes anterior no está presentado (su remanente de crédito pasaría a este).
    Los meses atrasados van en orden; una multa por atraso, si la hay, la calcula y cobra el SII.
  - Verificado byte a byte contra el navegador y validado en vivo: el SII aceptó una
    presentación sin movimiento hecha por la CLI.
  - **¿Te toca presentar F29?** Solo los contribuyentes de IVA lo presentan todos los meses,
    aunque sea sin movimiento. Un contribuyente de segunda categoría (honorarios) no está
    obligado a presentarlo sin movimiento
    ([FAQ SII](https://www.sii.cl/preguntas_frecuentes/impuestos_mensuales/001_130_1154.htm)):
    solo en los meses con boletas emitidas con retención del emisor.
- **`bienes-raices list`:** los predios cuyas contribuciones pagas, con las cuotas por pagar
  (vencidas o vigentes, vencimiento y total), leídos de Mi SII. `alertas` suma la fuente
  `bienes_raices`: cuotas vencidas y por vencer en 30 días.

Checklist completo en [`docs/ROADMAP.md`](docs/ROADMAP.md); el historial de
versiones, en [`CHANGELOG.md`](CHANGELOG.md).

## Estructura

```text
packages/
  core/   @albertomarturelo/sii-core   Núcleo de dominio (librería Node). Las superficies llaman solo a sus tasks.
  cli/    @albertomarturelo/sii-cli     CLI humana (terminal). También lo que Claude Code corre vía Bash.
  mcp/    @albertomarturelo/sii-mcp     Servidor MCP (stdio). El punto de integración para Claude Code y Claude Desktop.
docs/                  Capa de contexto CFD (ARCHITECTURE, CONVENTIONS, ADRs…).
```

Un solo núcleo (`@albertomarturelo/sii-core`) respalda ambas superficies, así que todos los
guardrails legales y operativos (throttling, auditoría, manejo de credenciales,
el modelo de identidad operate-céntrico) aplican sin importar la superficie.
Las dependencias externas (driver del portal, secretos, sesión, auditoría,
reloj) viven detrás de *seams* inyectables para que los tests no toquen el SII
real. Ver [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Cómo se usa con Claude

- **Claude Desktop** — conecta el servidor MCP (`sii-mcp`, stdio) vía
  `claude_desktop_config.json`.
- **Claude Code** — conecta el mismo MCP (`.mcp.json` / `claude mcp add`), y/o
  deja que Claude Code use la CLI directamente por Bash.
- **Otros agentes, cron o CI** — usan la CLI con la Clave desde una variable de entorno;
  ver [Uso autónomo](#uso-autónomo-agentes-cron-ci). El MCP no sirve para eso a propósito:
  ningún tool recibe la Clave.

La Clave Tributaria nunca llega a disco en texto plano y ningún tool de MCP recibe
contraseña: el `auth_login` del MCP abre tu navegador en la página real del SII
(cookies-only). Ver
[ADR-006](docs/decisions/006-auth-posture-browser-cookies-host-secrets.md).

## Instalación y uso

Para **usarlo** (sin clonar el repo). Requiere **Node ≥ 20**. Para desarrollar,
ver [Desarrollo](#desarrollo).

```bash
# 1) Instala la CLI y el servidor MCP
npm i -g @albertomarturelo/sii-cli @albertomarturelo/sii-mcp

# 2) Solo si usarás el login del MCP, `bte list` o `sii dte` (Portal MIPYME):
#    el navegador que ejecuta el JS del SII (una sola vez, ~100–150 MB)
npx playwright install chromium

# 3) Inicia sesión: RUT + Clave oculta en la terminal, sin navegador.
#    Se guardan solo cookies; la Clave nunca llega a disco.
sii auth login

#    Alternativa sin tipear: guarda la Clave en el llavero del sistema y usa --keyring
#    secret-tool store --label='SII' service sii username <tu-rut>       # Linux
#    security add-generic-password -s sii -a <tu-rut> -w                  # macOS
#    sii auth login --keyring --rut <tu-rut>                         # un intento, sin re-login automático
#    Desatendido (cron / agentes): la Clave desde una variable que NOMBRAS (ADR-028)
#    sii auth login --rut <tu-rut> --clave-env SII_CLAVE

# 4) Úsalo desde la terminal
sii alertas                    # lo que el SII tiene pendiente contigo y no te avisa
sii peticiones list            # ¿tengo trámites detenidos ("en espera de Antecedentes")?
sii bienes-raices list         # ¿debo cuotas de contribuciones?
sii whoami --human             # ¿con qué cuenta estoy y en qué régimen tributario me tiene el SII?
sii profile                    # ¿qué domicilio tengo registrado?
sii rcv summary 2026-05        # resumen del RCV de compras
sii f29 overview 2026          # posición de IVA mes a mes
sii f29 pdf 2026-05            # descarga el PDF del F29 de mayo
sii dte emitidos --empresa <rut>   # documentos emitidos por el Portal MIPYME
```

### Conectar el MCP a Claude

El servidor es **stdio** (no requiere hosting): Claude lo lanza como un proceso.

**Claude Desktop** — añade a `claude_desktop_config.json` y reinicia la app
(macOS: `~/Library/Application Support/Claude/`; Windows: `%APPDATA%\Claude\`):

```json
{
  "mcpServers": {
    "sii": { "command": "sii-mcp" }
  }
}
```

**Claude Code** — un comando:

```bash
claude mcp add sii -- sii-mcp
```

Luego pídele en lenguaje natural (p. ej. «¿cuál es el estado de mi sesión?» o
«muéstrame el RCV de compras de 2026-05»). Si aún no iniciaste sesión, corre
`sii auth login` primero (o pídele a Claude la herramienta `auth_login`, que abre
tu navegador). Los tools de lectura no cambian nada; emitir una BHE exige
confirmación explícita.

> **Playwright** es la única dependencia con peso, y ya no es obligatoria
> ([ADR-027](docs/decisions/027-http-portal-driver.md)). El login de la CLI y casi todas
> las lecturas van por HTTP, `bte list` incluido. Chromium solo hace falta para el login
> del MCP y el Portal MIPYME (`sii dte`), donde debe correr el JS del propio SII. El paquete
> npm no descarga navegadores automáticamente.

## Cómo funciona el login

Tres reglas para la CLI. Todo lo demás es detalle. (El `auth_login` del MCP sigue la
regla 2 sin elegir RUT, porque tecleas la Clave en la página del SII, y un login exitoso
ahí levanta el bloqueo de la regla 3.)

1. **`login` crea una sesión a partir de la Clave**, y de dónde sale la Clave se dice
   siempre en el comando (consola, `--keyring`, `--clave-env`, `--clave-stdin`). En disco
   quedan solo cookies.
2. **Si ya hay sesión viva para ese RUT, `login` no envía nada.** Si la sesión viva es de
   otro RUT, es un error: cambiar de cuenta es `logout` y luego `login`. «Viva» significa que
   Mi SII devuelve tu identidad. Una sesión que el SII ya cerró cuenta como muerta, aunque el
   SII lo indique solo con JavaScript, y entonces `login` sí vuelve a entrar.
3. **Si el SII rechaza la Clave, los logins sin persona dejan de intentar.** Se escribe un
   bloqueo local (`~/.sii/login-blocked.json`, o bajo `SII_HOME`; por RUT, sin ningún
   secreto) y desde ahí `--clave-env`, `--clave-stdin` y `--keyring` se niegan **sin
   contactar al SII**. Lo
   levanta una persona, después de corregir la Clave: con un login por consola exitoso o
   con `sii auth unblock` (que se niega sin terminal). Un rechazo nunca se reintenta solo,
   porque cada intento fallido acerca la cuenta al bloqueo del SII.

`sii auth status` muestra las dos cosas que importan: si hay sesión y si hay bloqueo.

| `auth status` dice | Qué significa | Qué hacer |
|---|---|---|
| `authenticated: true` | Hay sesión guardada (`--refresh` la comprueba en el portal) | Operar. |
| `authenticated: false`, `loginBlocked: []` | No hay sesión y la Clave no ha sido rechazada | `sii auth login`. |
| `loginBlocked: [{rut, at, codigo}]` | El SII rechazó la Clave de ese RUT en la fecha `at` | Una persona corrige la Clave y levanta el bloqueo. Hasta entonces el login desatendido de ese RUT se niega. |

Las decisiones detrás: [ADR-027](docs/decisions/027-http-portal-driver.md) (login sin
navegador) y [ADR-028](docs/decisions/028-non-interactive-login.md) (fuentes
desatendidas y bloqueo).

## Uso autónomo (agentes, cron, CI)

Un agente (o un cron) puede iniciar sesión y operar la cuenta sin nadie al teclado,
usando la **CLI**. El MCP no sirve para esto a propósito: ningún tool recibe la Clave.

```bash
npm i -g @albertomarturelo/sii-cli                      # ≥ 0.12.0 (errores con `type`)
# Provisiona SII_CLAVE desde el campo de secretos de la plataforma (enmascarado).
sii auth login --rut 11111111-1 --clave-env SII_CLAVE   # regla 2: con sesión viva no envía nada
sii f29 overview 2026                                   # JSON en STDOUT
```

Un agente listo para usar: el [contador bot](docs/integrations/contador-bot/README.md) (para Grok
Bot, o cualquier agente con terminal, rutinas y memoria). Avisa antes de cada vencimiento del
F29, prepara el borrador del mes y guía la entrega de la Clave sin que pase por el chat.

El ciclo del agente, en cada ejecución:

1. `sii auth status`. Si `loginBlocked` incluye su RUT, **se detiene y avisa a una
   persona**; no intenta nada más.
2. Corre el comando que necesita. Si falla con `session_expired` o `not_authenticated`,
   hace el `auth login` de arriba y reintenta el comando **una vez**.
3. Ante cualquier otro error, **se detiene y avisa**. Ningún error de login se reintenta.

Los errores van por STDERR como un objeto JSON. El agente decide por `type`, nunca por el
texto del mensaje:

```json
{ "error": "<mensaje del SII, tal cual>", "type": "login_rejected", "exitCode": 3,
  "reason": "wrong-clave", "codigo": "<código del SII>" }
```

| `type` | Qué pasó | Salida | El agente |
| --- | --- | --- | --- |
| `not_authenticated` / `session_expired` | No hay sesión, o murió | 2 | `auth login` y reintenta una vez |
| `www2_session_required` | Falta la sesión www2, que solo abre el MCP | 2 | Se detiene: un agente no puede abrirla |
| `login_rejected` | El SII rechazó la Clave; el bloqueo quedó puesto | 3 | Se detiene y avisa: hay que corregir la Clave |
| `login_blocked` | El bloqueo negó el login sin contactar al SII | 3 | Se detiene y avisa; **nunca** `auth unblock` |
| `login_queued` | Sala de espera del SII; la Clave no se evaluó | 3 | Se detiene; lo intentará la próxima ejecución |
| `login_failed` | Otro fallo de login: la variable no existe, Clave vacía, timeout | 3 | Se detiene y avisa |
| `rate_limited` | Límite o bloqueo del SII | 4 | Se detiene; nunca reintenta |
| `validation`, `credential_not_found`, `browser_required` | El comando o la máquina están mal configurados | 1 | Se detiene y avisa |
| `sii_error`, `unexpected_response`, `unexpected` | El SII rechazó la operación, o algo cambió | 1 | Se detiene y avisa |

`reason` y `codigo` solo vienen en los `login_*` (`codigo` es `null` si el SII no imprimió
ninguno). Un `type` desconocido se trata como `unexpected`. Los tipos no cambian de nombre;
la lista completa está en [ADR-012](docs/decisions/012-json-default-output.md).

El mismo contrato vale fuera de la CLI:
- **MCP:** una herramienta que falla devuelve el mismo objeto, sin `exitCode`, con
  `isError: true`.
- **Librería:** quien embebe el núcleo clasifica cualquier error con la misma tabla.

```ts
import { classifyError } from '@albertomarturelo/sii-core';

try {
  await f29Overview(runtime, { anio: '2026' });
} catch (e) {
  const { type, reason, codigo } = classifyError(e); // p. ej. { type: 'session_expired' }
}
```

- **Persiste el directorio de estado** entre ejecuciones: ahí viven la sesión, el puntero
  `operate`, el bloqueo, el registro de auditoría y los documentos descargados. Por defecto
  es `~/.sii/`. Si la plataforma solo conserva una ruta (Grok Bot guarda `/workspace`),
  apúntalo ahí: `export SII_HOME=/workspace/.sii`. Tiene que ser una ruta absoluta: una
  relativa o con `~` se rechaza con `validation`, porque un cron cambia de directorio de
  trabajo. Si el estado se pierde, el agente hace un login nuevo en cada ejecución y, peor,
  olvida el bloqueo: podría reintentar una Clave que el SII ya rechazó. Quien levante el
  bloqueo usa el mismo `SII_HOME` (`SII_HOME=/workspace/.sii sii auth unblock`).
- **Prohíbele `sii auth unblock` en sus instrucciones.** El comando se niega sin terminal,
  lo que frena a un cron o a un agente que corre comandos por tuberías. Pero muchos
  agentes corren sus comandos en una pseudo-terminal, y ahí la verificación no los frena.
- **Nunca** hagas `echo` de la variable ni teclees la Clave en el chat del agente.
- **Lo que un agente no puede usar:** la Carpeta Tributaria (su sesión www2 exige
  reCAPTCHA en un navegador) y el login del MCP. `bte list` y `sii dte` necesitan
  Chromium instalado en la máquina del agente.
- **Riesgo residual, que aceptas tú:** un agente con control de su máquina puede leer
  cualquier secreto de su proceso. Quien lo comprometa (o le inyecte instrucciones)
  obtiene la Clave Tributaria completa. Úsalo solo con tu propia cuenta.

## Decisiones de 0.11.0

Qué cambió en esta versión y por qué, en corto. El detalle está en
[ADR-027](docs/decisions/027-http-portal-driver.md) y
[ADR-028](docs/decisions/028-non-interactive-login.md).

- **La CLI no usa navegador.** El login es un POST directo al formulario real del SII.
  Una CLI que abre una ventana no sirve en un servidor ni para un agente. Chromium queda
  solo donde tiene que correr el JavaScript del propio SII (`bte list`, `sii dte` y el
  login del MCP).
- **Ningún comando de la CLI necesita a una persona frente a un navegador.** Por eso
  `sii auth login --www2` y `sii carpeta` pasaron al MCP: la sesión www2 exige reCAPTCHA.
  Es el principal cambio incompatible; la lista completa está en el [CHANGELOG](CHANGELOG.md).
- **La Clave sale siempre de una fuente nombrada en el comando, sin respaldo.** Nunca
  `--clave <valor>`, que quedaría en el historial del shell y en la transcripción del
  agente. Nunca una variable con nombre por defecto, que podría tomar un valor olvidado.
  Y `--keyring` nunca recurre a una variable si el llavero falla. La variable se borra del
  entorno apenas se lee.
- **No hay `--if-needed`.** Todo login ya revisaba si había una sesión viva y en ese caso
  no enviaba nada. Lo nuevo es que una sesión viva de **otro** RUT es un error, en vez de
  responder «ya autenticado» con la cuenta equivocada.
- **El bloqueo tras un rechazo lo activa cualquier página de error del SII con código**,
  desde cualquier fuente, también la consola, porque ese intento igual cuenta para el
  bloqueo de la cuenta. No lo activan la sala de espera del SII, un timeout ni un error de
  red: en esos casos el SII nunca evaluó la Clave. `auth status` lo muestra
  (`loginBlocked`), para que el agente lo vea antes de intentar.
- **`sii auth unblock` exige una terminal, y eso no basta.** Frena a un cron o a un agente
  que corre comandos por tuberías, pero no a uno que los corre en una pseudo-terminal.
  Por eso las instrucciones del agente deben prohibírselo.
- **El MCP no gana ninguna fuente de Clave.** Las tareas nuevas viven en el subpath
  exclusivo de la CLI, y un test verifica que el MCP no puede alcanzarlas.
- **Riesgo aceptado:** un agente con control de su máquina puede leer cualquier secreto
  de su proceso, incluida la Clave. Lo que sí se protege es que la Clave no entre en la
  transcripción del agente, que un bucle con una Clave vieja no bloquee la cuenta, y que
  solo se haga login cuando la sesión murió.

## Capacidades

Ambas superficies exponen las mismas operaciones sobre el SII (un solo núcleo):
el **MCP** las ofrece como *tools* a Claude; la **CLI**, como comandos `sii …`.

### Vía MCP (Claude Desktop / Claude Code)

Claude ve las operaciones como herramientas con permiso configurable por
herramienta (lectura vs escritura). Las de **escritura** —iniciar/cerrar sesión,
operar como, guardar un borrador de factura, **emitir** una BHE y **presentar** el F29—
quedan controladas. Tres son `destructive` y exigen confirmación explícita: `bte_emit` y
`f29_submit` (irreversibles y con validez legal, más el monto en eco) y
`dte_borrador_delete` (borrar un borrador no se deshace). `f29_submit_preview` no presenta,
pero deja un borrador «Guardada» en el SII, así que tampoco es de solo lectura. Guardar un borrador **no** lo es: es
reversible y sin efecto legal, así que no pide ceremonia
([ADR-023](docs/decisions/023-factura-borradores-only.md)). **Emitir** una factura
no está expuesto en ninguna herramienta.

Las herramientas que **descargan documentos** (`f29_pdf`, `bte_pdf`, `dte_pdf`, `dte_preview_pdf`, `erut_pdf`) escriben el archivo en tu
disco y devuelven **solo su ruta y tamaño, nunca el contenido**: un F29 lleva razón
social, domicilio y tu posición financiera completa, así que el documento no entra
en la conversación — lo abres tú desde la ruta que indica.

![Herramientas del conector `sii` en Claude Desktop — 13 de lectura + 4 de escritura/borrado](docs/assets/mcp-tools-claude-desktop.png)

**Ejemplos de prompts** (lenguaje natural; Claude elige la herramienta):

- «¿Cuál es el estado de mi sesión y a nombre de qué RUT estoy operando?» → `auth_status`
- «Muéstrame el resumen del RCV de **compras** del período 2026-05.» → `rcv_summary`
- «Lista el detalle de ventas del RCV de 2026-05.» → `rcv_list`
- «Dame **todos** los documentos del RCV de compras de 2026-05 en una sola tabla.» → `rcv_all`
- «¿Cómo quedó mi declaración de renta (F22) del año tributario 2025?» → `f22_status` / `f22_formulario`
- «¿Tengo observaciones en el F22 de 2025?» → `f22_observaciones`
- «Tengo la observación B102: ¿qué informaron las corredoras y fondos sobre mí en la Renta 2026?» → `f22_terceros` (resumen, luego `dj`)
- «¿Cuál es mi posición de IVA mes a mes en el F29 durante 2026?» → `f29_overview`
- «Dame la propuesta del F29 de mayo 2026, agrupada por línea.» → `f29_formulario`
- «¿Qué declaré en el F29 de marzo? ¿De dónde sale el remanente?» → `f29_formulario` (`fuente: "presentada"`)
- «Descárgame el PDF del F29 de mayo 2026 con su comprobante de pago.» → `f29_pdf`
- «¿Qué documentos tributarios está autorizado a emitir el RUT 77.777.777-7?» → `dte_authorized` (público, sin login)
- «Prepara un borrador de factura a mi cliente por $1.000.000 y muéstrame el PDF de vista previa.» → `dte_borrador_save` + `dte_preview_pdf` (nunca emite)
- «¿Qué documentos emití en agosto por el portal MIPYME? Bájame el PDF del folio 7.» → `dte_emitidos` + `dte_pdf`
- «Lista las boletas de honorarios que **recibí** en junio 2026.» → `bte_list`
- «¿Tengo peticiones administrativas detenidas ante el SII (en espera de antecedentes)?» → `peticiones_list`
- «¿Qué materia elijo en el SII para pedir un cambio de sujeto de IVA?» → `peticiones_materias`
- «¿A nombre de quién estoy registrado — razón social y correo?» → `whoami`
- «¿En qué régimen tributario me tiene registrado el SII?» → `whoami` (`regimen.regimenes`)
- «¿Qué domicilio y qué actividades económicas tengo registradas en el SII?» → `profile`
- «¿Tengo cuotas de contribuciones vencidas?» → `bienes_raices_list`
- «Descarga mi e-RUT vigente.» → `erut_pdf`
- «¿Qué tengo pendiente con el SII que no me hayan avisado?» → `alertas`
- «Prepárame el F29 de mayo 2026 con la propuesta del SII y muéstrame el total.» → `f29_submit_preview` (luego `f29_submit` solo con tu aprobación)
- «Septiembre no tuvo movimiento: prepárame el F29 sin movimiento.» → `f29_submit_preview` con `sinMovimiento` (luego `f29_submit` con `sinMovimiento` y total 0, solo con tu aprobación)
- «Simula una boleta de honorarios de $500.000 a un cliente (sin emitir).» → `bte_emit_preview`
- «Cambia a operar como la empresa que represento.» → `operate`

> Emitir una BHE de verdad (`bte_emit`) o presentar el F29 (`f29_submit`) **no** ocurre por
> un prompt suelto: son herramientas `destructive` que piden confirmación explícita + el monto
> en eco (ADR-017, ADR-029). El login abre tu navegador en la página real del SII — la Clave nunca
> llega al modelo.

### Vía CLI (`sii`)

Salida **JSON por defecto** (pipeable a `jq`); `--human` para lectura. El header
`operando como …` va a STDERR.

| Comando | Qué hace |
|---|---|
| `sii auth login [--console\|--keyring\|--clave-env <VAR>\|--clave-stdin]` | Inicia sesión cookies-only, sin navegador (por defecto pide RUT + Clave oculta por terminal; `--keyring` la lee del llavero del SO; `--clave-env` / `--clave-stdin` para uso desatendido, ADR-028) |
| `sii auth unblock [--rut <rut>]` | Levanta el bloqueo de login desatendido tras un rechazo de Clave (local, no contacta al SII; solo desde una terminal) |
| `sii auth status [--refresh]` | Quién soy / a nombre de quién opero / si hay bloqueo de login (`--refresh` lee del portal) |
| `sii auth logout` | Cierra sesión (cierre server best-effort + wipe local) |
| `sii operate <rut> \| --self \| --list` | Elige el RUT a nombre del cual actuar / lista el set operable |
| `sii rcv summary <periodo> [--venta\|--seccion <s>] [--rut]` | Resumen del Registro de Compras y Ventas |
| `sii rcv list <periodo> --tipo <código> [--venta\|--seccion <s>] [--rut]` | Detalle de documentos de UN tipo del RCV |
| `sii rcv all <periodo> [--venta\|--seccion <s>] [--rut]` | Detalle de TODOS los tipos del RCV en una tabla plana (una sola sesión) |

`--seccion` elige la sección del Registro de **Compras**: `registro` (por defecto),
`pendiente` (facturas recibidas aún sin acuse ni reclamo), `no-incluir` o `reclamado`.
VENTAS no tiene secciones.
| `sii f22 status [año]` | Estado de la Renta anual (F22); sin año → overview multi-año |
| `sii f22 formulario <año>` | Formulario F22 completo, agrupado (ingresos/deducciones/retenciones/resultado) |
| `sii f22 observaciones <año> [--folio]` | Observaciones/inconsistencias del F22 |
| `sii f22 historial <año> [--folio]` | Línea de tiempo de eventos del F22 (devoluciones, giros, rectificatorias) |
| `sii f22 terceros <año> [--dj <código>] [--pagina <n> \| [--desde-pagina <n>] [--hasta-pagina <n>]]` | Lo que informaron sobre ti tus agentes retenedores e informantes (DJ): sin `--dj`, el resumen por DJ (una consulta); con `--dj`, sus filas |
| `sii f29 formulario <periodo> [--presentada] [--folio]` | Propuesta de IVA (F29) etiquetada + agrupada; con `--presentada`, el formulario presentado, por folio |
| `sii f29 overview <desde> <hasta> \| <año>` | Posición de IVA mes a mes en un rango |
| `sii f29 status <periodo>` | Estado del F29 de un mes |
| `sii f29 pdf <periodo> [--tipo] [--out]` | Descarga el PDF del F29 presentado (y su comprobante de pago) |
| `sii f29 submit <periodo>` (`--confirm <total>`) | Presenta el F29 con la propuesta del SII — por defecto vista previa (deja un borrador «Guardada»); la presentación real exige `--confirm` con el TOTAL A PAGAR |
| `sii f29 submit <periodo> --sin-movimiento` (`--confirm 0`) | Declara un mes sin movimiento por la ruta « Declarar sin movimiento » del SII: sin propuesta, todo en cero; tú afirmas que el mes no tuvo movimiento. La vista previa no guarda nada |
| `sii bte list <periodo> [--recibidas\|--emitidas]` | Boletas de honorarios de un mes |
| `sii bte pdf <periodo> <folio> \| --codigo <codBarras>` (`--recibidas`, `--emisor <rut>`, `--out`) | Descarga el PDF de una boleta emitida o recibida (también una anulada) |
| `sii bte emit …` (`--confirm <monto>`) | Emite una BHE — por defecto vista previa; la emisión real exige `--confirm` |
| `sii dte authorized <rut>` | Consulta pública: qué DTE puede emitir un RUT (sin login) |
| `sii dte empresas` | Empresas del Portal MIPYME para las que estás autorizado a facturar |
| `sii dte borrador list\|save\|delete …` | Borradores de factura (33/34) en el Portal MIPYME — crea, actualiza, lista, elimina; **nunca emite** |
| `sii dte preview <json> [--out]` | PDF de vista previa del documento sin emitir ("DOCUMENTO NO VÁLIDO", sin folio) |
| `sii dte emitidos --empresa <rut> [filtros]` | Documentos ya emitidos vía el Portal MIPYME (todos los tipos), con filtros y paginación |
| `sii dte pdf <folio> --empresa <rut> [--out]` | Descarga el PDF de un documento emitido |
| `sii peticiones list [--rut]` | Peticiones administrativas (SISPAD) + su timeline de estados |
| `sii peticiones materias` | Las materias que ofrece el formulario del SII para ingresar una petición (código y glosa). Solo lectura: no la ingresa |
| `sii whoami [--atributos]` | Razón social/nombre + correo de la cuenta autenticada, y lo que el SII registra de ella: el régimen tributario con el nombre que le da el SII (p. ej. Pro Pyme General), inicio de actividades, desde cuándo debe F29, si es segunda categoría y el día de vencimiento del F29. Lo que el SII no dice sale como desconocido, nunca supuesto |
| `sii profile` | Tus direcciones registradas en el SII (casa matriz y sucursales) y tus actividades económicas (código, giro, categoría, IVA, inicio y término). Expone tu domicilio |
| `sii bienes-raices list` | Predios por los que pagas contribuciones (Mi SII) y sus cuotas por pagar: vencidas, vigentes, vencimiento y total |
| `sii erut list` | Tus e-RUT (cédula RUT electrónica) registradas en el SII: serie, estado (vigente o invalidada, y por quién), fecha de emisión y la persona que puede usarla (nombre y RUT: datos personales) |
| `sii erut pdf [--serie <n>] [--out <dir>] [--open]` | Descarga el PDF de una e-RUT vigente; `--open` lo abre en el visor del sistema. El archivo contiene datos personales |
| `sii alertas [--fuentes f22,f29,peticiones,bienes_raices] [--desde <fecha>]` | Lo que el SII tiene pendiente contigo y no te avisa (F22, F29, peticiones, contribuciones), con `id` estable; ~20 consultas al SII |

Las superficies **session-keyed** (`f22`, `f29`, `bte`) leen siempre el principal
de la sesión (sin `--rut`); la **body-RUT** (`rcv`) acepta `--rut` / `operate`
para llegar a una empresa representada (ADR-005); la **empresa-keyed** (`dte` vía Portal MIPYME)
valida `--empresa` contra la lista del propio portal (ADR-023). Cada `--help` abre con su modo
de autenticación (ADR-024).

## Modelo de identidad

Una sola cuenta activa a la vez (cambiar de cuenta = `logout` → `login`). Dentro
de la sesión, una cuenta **persona** usa el puntero `operate` para elegir a
nombre de qué RUT actúa (sí misma por defecto, o una empresa que representa). Las
cuentas **empresa** no representan a nadie. Ver
[ADR-005](docs/decisions/005-single-account-operate-centric-identity.md).

## Desarrollo

```bash
pnpm install         # instalar dependencias
pnpm build           # tsc -b (typecheck + build de todos los paquetes)
pnpm test            # vitest
pnpm lint            # eslint
pnpm format          # prettier
```

Requiere Node `>=20` y el pnpm fijado en `packageManager` (`package.json`).

## Metodología

El repo corre bajo **Context-First Development (CFD)**: decisiones-antes-de-código
(ADRs), una capa de contexto que cada sesión lee primero, y los procedimientos como
Agent Skills en `.agents/skills/` (`/session-start`, `/session-close`, `/new-decision`,
`/issue-new`, `/issue-start`, `/review-pr`, `/validate-context`). Ver
[ADR-001](docs/decisions/001-adopt-cfd-methodology.md).

## Seguridad

Nunca subas secretos ni PII real (RUT, Clave, cookies, nombres, montos). Para
reportar una vulnerabilidad y ver la postura de seguridad, lee
[`SECURITY.md`](SECURITY.md).

## Contribuir

Las contribuciones son bienvenidas — parte por [`CONTRIBUTING.md`](CONTRIBUTING.md)
y la capa de contexto en [`docs/`](docs/).

## Licencia

[MIT](LICENSE) © 2026 Alberto Marturelo Lorenzo. Ver
[ADR-018](docs/decisions/018-public-release-mit-license.md).
