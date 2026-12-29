# Changelog

All notable changes to `@albertomarturelo/sii-cli` are documented here. The format is
loosely based on [Keep a Changelog](https://keepachangelog.com/); the package is
pre-1.0, so MINOR bumps may carry breaking changes.

Versions move in **lockstep** with `@albertomarturelo/sii-core` and
`@albertomarturelo/sii-mcp` (ADR-021). Every command is a thin call into a core task
(ADR-003), so the domain detail behind each entry lives in the
[core changelog](../core/CHANGELOG.md).

## 0.34.0 — 2026-12-29

### Added

- **`sii f22 terceros <año> --dj <código> --desde-pagina <n> --hasta-pagina <n>`** (#310): a range of
  pages in one call, at most 30; either flag works alone. The JSON carries `siguientePagina`, and
  `--human` prints the flags to go on with, also when a page failed.

## 0.33.0 — 2026-12-28

### Added

- **`sii peticiones materias`** (#191): código and glosa of the materias SII's form offers for a new
  petición. Read only; needs a session, no `--rut`.

### Fixed

- `sii peticiones list` and the peticiones of `sii alertas` recover when SII redeploys the app behind
  them (#351).
- `sii peticiones list --help` says which RUT it reads.

## 0.32.0 — 2026-12-28

### Breaking

- **`sii peticiones list`** (#191): `numero` is the petición's own id, not the id of its latest
  estado. In `sii alertas`, `peticion` and the `peticion:<numero>:<fecha>` ids change with it, once.

### Added

- **`sii peticiones list`** (#191): each petición carries `folio`, the one SII shows on screen.
  `--human` prints it as « Folio SII ».
- **`sii alertas`** (#349): a `peticion_estado` alerta carries `timeline`, every step newest first.
  `--human` prints the earlier ones. The notes may name a functionary or a third party: the help
  says so.

### Fixed

- A petición that arrives without its id is a `sii_error`, not skipped.

## 0.31.0 — 2026-12-25

### Added

- **`sii erut list`** (#346): each cédula carries `usuarioNombre` and `usuarioRut`, the person who may
  use it (`null` when SII sends none or what it sends is not valid). `--human` prints them. Personal
  data, possibly a third party's: the help says so.

## 0.30.0 — 2026-12-24

### Added

- **`sii erut list`** (#343): your e-RUT cédulas, with serie, estado and fecha de emisión.
- **`sii erut pdf [--serie <n>] [--out <dir>] [--open]`** (#343): saves the PDF of a vigente e-RUT
  and prints its path. `--open` opens it in the system's viewer (macOS and Linux); a viewer that
  fails is a warning on STDERR, and the result stands.

### Fixed

- A request bounced to SII's login on `zeus.sii.cl` is reported as `session_expired`.

## 0.29.0 — 2026-12-16

### Added

- **`sii rcv summary` / `list` / `all --seccion <s>`** (#337): `registro` (default), `pendiente`,
  `no-incluir` or `reclamado`, COMPRAS only (`--venta` with a section is a `validation` error).
  The JSON carries `seccion`; `--human` names it in the header when it is not Registro.

## 0.28.0 — 2026-12-16

### Added

- **`sii f29 formulario <periodo> --presentada [--folio <folio>]`** (#333): the filed F29, by folio,
  labeled and grouped like the propuesta; `--human` prints folio, estado, fecha, the folio it
  corrects, the groups and the total.
- **`sii alertas`** (#330): a `peticion_estado` alerta carries `materia`; `--human` prints it next
  to the petición number.

## 0.27.0 — 2026-12-10

### Added

- **`sii whoami`** (#319) returns `regimen.regimenes`, the régimen tributario as SII names it, and
  `--human` prints a « Régimen tributario » row with the ones in force (« ninguno » when none).

## 0.26.0 — 2026-12-10

### Added

- **`sii profile`** (#321, #320) lists the account's registered addresses (código de sucursal,
  tipo, address, desde) and its actividades económicas (vigentes and terminadas: código, giro,
  categoría, afecta IVA, inicio, término). Session-keyed, two SII calls; it shows your domicilio.

### Changed

- **`sii whoami`'s « Segunda categoría » reads « — » when no `SGPE` is in force** (#318), not
  « no »: SII states nothing there.

## 0.25.0 — 2026-12-07

### Added

- **`sii whoami --atributos`** (#314) lists the SII atributos the regime comes from: código,
  inicio, vigente and, for `SGPE` only, its text. The default output is unchanged.

### Changed

- **`sii whoami`'s « Segunda categoría » reads « no » when SII's atributos say so** (#314), and
  « — » only when they could not be read or `SGPE` does not state the category.

## 0.24.1 — 2026-12-07

### Fixed

- **`sii f22 terceros` returns the « Compra de vehículos » monto (ítem 40) with the decimals SII prints**
  (#311), `123456.78` instead of the truncated `123456` of 0.24.0.

## 0.24.0 — 2026-12-07

### Fixed

- **`sii f22 terceros` returns the « Compra de vehículos » monto (ítem 40) as a number** (#307), integer CLP
  (`123456`), instead of the text SII prints (`"123456.78"`).
- **`sii f22 terceros` reads the DJ 1922** (#308), which failed with « Scraper roto » in some años.

## 0.23.1 — 2026-11-20

### Fixed

- **`sii f29 submit <periodo> --sin-movimiento` no longer refuses a nil month over código 8813**
  (#298). SII's validation fills it with `1` (a condonación percentage, not a monto), which read
  as `{ codigo: "8813", motivo: "sobra" }`. Any other value still refuses.

## 0.23.0 — 2026-11-18

### Added

- **`sii whoami` shows the account's regime (#257):** inicio de actividades, término de giro, the
  month F29 is due every month from, segunda categoría and the F29 due day, in the JSON
  (`regimen`) and in `--human`, where unknown reads «—».

### Fixed

- **`sii f22 terceros` drops your own name on any session (#259)**, reading it from Mi SII when no
  login cached it, and refuses a session whose cookies answer for another RUT (exit 2).

## 0.22.1 — 2026-11-18

### Fixed

- **`sii f29 submit` on an expired session exits `2` with `session_expired`**, not `1` with
  `sii_error` « SII rechazó la operación (error de servicio) » (#291). With `--confirm`, a session
  that dies on the filing call itself is still « could not confirm » (ADR-029).

## 0.22.0 — 2026-11-18

### Added

- **`sii f22 historial`**: each `foliosConError` entry carries `motivo`, `vigente`, `estado` and
  `tipoImpugnado` (#288). The `--human` line names the declaración (« no vigente, Anulada… »)
  and, for SII's own failure on a folio no vigente, says SII's web fails the same way.

### Fixed

- **`sii peticiones list` on an expired session exits `2` with `session_expired`**, not `1` with
  `sii_error` « error de servicio » (#287). So does `sii alertas` with the `peticiones` source.

## 0.21.0 — 2026-11-16

### Added

- **`sii bte pdf <periodo> <folio>`** / **`--codigo <codBarras>`** (#282): downloads a boleta's
  PDF to `--out` (default `documentos/bte` under `$SII_HOME`, or `~/.sii`) and prints its path.
  `--recibidas` for a received one, `--emisor <rut>` when two emisores share the folio. `bte list`
  rows carry `codBarras`.

### Fixed

- **`sii bte emit`'s printed PDF link opens the boleta (#284).**

## 0.20.0 — 2026-11-13

No change to the commands. Released in lockstep with the core, which adds the `repairMojibake`
export (#279).

## 0.19.3 — 2026-11-10

### Fixed

- **`sii f22` and `sii dte borrador list` show capital accents as SII meant them (#271).**
  « LIQUIDACIÃ“N » reads « LIQUIDACIÓN ». The repair is the core's; the commands' flags and output
  are unchanged.

## 0.19.2 — 2026-11-09

### Fixed

- **`sii f22 status` and `sii f22 formulario` show the códigos' accents as SII meant them
  (#267).** The repair is the core's; the commands' flags and output are unchanged.

## 0.19.1 — 2026-11-09

### Changed

- **`sii alertas` reads a segunda categoría account's F29 month by month (#245).** The rule is
  the core's; `--help` states its cost (one more boletas read per candidate month, only for
  these accounts). Flags and output are unchanged.

### Fixed

- **`sii f22 status`, `observaciones` and `historial` show accents as SII meant them (#264).**
  The repair is the core's; the commands' flags and output are unchanged.

## 0.19.0 — 2026-10-29

### Added

- **`sii f29 submit <periodo> --sin-movimiento`** (#221): preview, then `--sin-movimiento
  --confirm 0` to file. Its help states that you assert the month had no movement, the
  refusals, and that a multa for a late month is SII's.
- **`sii bienes-raices list`** (#236): the predios and their unpaid cuotas, from Mi SII.
  `sii alertas` gains the `bienes_raices` source (in the default set).

## 0.18.1 — 2026-10-28

### Fixed

- **`sii f29 submit` no longer breaks on código 922, and refuses a late período with the
  reason (#235).** The fix is the core's; the command's flags and output are unchanged.

## 0.18.0 — 2026-10-26

### Changed

- **The exit-code table knows the core's new kind `aborted` (exit 1, #230).** No command passes
  a signal, so the CLI never emits it; the version moves in lockstep with the core.

## 0.17.0 — 2026-10-26

### Changed

- **`sii bte list` no longer needs Chromium (#222).** It reads the report over HTTP; the output
  is unchanged. Only the MIPYME `dte` commands still need `npx playwright install chromium`.

### Fixed

- **`sii bte emit` keeps SII's accents (#224).** Its messages and names no longer come back
  with `�`.
- **`sii auth login`, `whoami` and `auth status --refresh` survive an unexpected `DatosCntrNow`
  field type (#214).**

## 0.16.0 — 2026-10-23

### Added

- **The error kind `network` (#215).** `{ "type": "network", "exitCode": 1 }` when SII never
  answered; `error` names the host and Node's cause. It was `unexpected`, with the same exit code.

## 0.15.0 — 2026-10-23

### Added

- **`sii alertas [--fuentes f22,f29,peticiones] [--desde YYYY-MM-DD]` (#195, #208).** What SII
  holds against the account but does not push, in one session, each alerta with a stable `id`.
  `--help` states the cost (~20 paced SII calls for a full read). Session-keyed.
- **`sii f29 submit <periodo>` / `--confirm <total>` (#161).** Without `--confirm`, the preview
  (leaves a borrador « Guardada » at SII); with it, files SII's propuesta once, declare only.
  `--confirm` must repeat the TOTAL A PAGAR (91) of the preview. Session-keyed.

## 0.14.0 — 2026-10-21

### Added

- **`sii f22 terceros <año> [--dj <código>] [--pagina <n>]` (#183).** What third parties reported
  about you in their declaraciones juradas.
  - Without `--dj`: the per-DJ resumen with its totals, in one SII call.
  - With `--dj`: that DJ's rows, and `--pagina` reads one page of 10.
  - `--pagina` without `--dj` is a `validation` error.
  - Session-keyed: refused while `operate` points at an empresa.

### Fixed

- **`sii operate --list` shows the account's own name (#186)**, not its RUT, after the next login.

## 0.13.0 — 2026-10-19

### Added

- **`SII_HOME` moves every piece of state (#164):** session, `operate` pointer, rejection latch,
  `audit.jsonl` and the default `--out` of `f29 pdf` / `dte pdf` / `dte preview`. It must be an
  absolute path; otherwise every command fails with `type` `validation` and exit code 1. `--out`'s
  help names it, and its default shows the resolved folder.

## 0.12.2 — 2026-10-19

### Fixed

- **`sii auth logout` no longer reports a www2 session as closed when SII kept it valid
  (#146).** SII does not revoke it. The human output now says « La sesión www2 sigue válida en
  el SII hasta <hora> », and the JSON carries `www2ValidUntil`. With a www2 layer stored, the
  classic session is now really closed at SII too.

## 0.12.1 — 2026-10-18

### Fixed

- **`sii auth logout` reports `serverClosed: true` when SII really closed the session (#135).**
  Over the browser-free driver it always said `false` (« Sesión cerrada (local). »). The
  close is now proven by checking that the old cookies no longer get into Mi SII.

## 0.12.0 — 2026-10-18

### Changed

- **JSON errors carry a stable `type` (#134).** STDERR now holds
  `{ "error", "type", "exitCode", "reason"?, "codigo"? }`. Before, it held only `{ "error" }`.
  - `error` is the same verbatim message.
  - `type` is the kind an agent branches on (`session_expired`, `login_rejected`,
    `login_blocked`, …). The full table is in ADR-012.
  - The exit code is derived from `type`, with the same values as before.
  - `--human` output is unchanged.

### Fixed

- **`sii auth login` re-authenticates when SII has closed the session (#139).** Over the
  browser-free driver a dead session read as live, so every login answered
  `already_authenticated` and nothing recovered it.
- **`sii whoami` and `sii auth status --refresh` on a dead session** now answer
  `session_expired` (exit 2). Before, they failed with "DatosCntrNow ausente" and exit 3, which
  read like a login failure.

## 0.11.0 — 2026-10-18

### Added

- **`sii auth login --clave-env <VAR>`** — reads the Clave from the environment variable you
  name (no default) and deletes it from the environment right after. Built for cron, CI and
  agents (ADR-028). A bad name is refused without being echoed, because the likeliest mistake
  is passing the Clave itself.
- **`sii auth login --clave-stdin`** — reads one line from a pipe; refused on a terminal (that
  is `--console`) and on an empty value. Both new sources require `--rut`, and the four sources
  are mutually exclusive.
- **The rejection latch.** After SII rejects a Clave, `--clave-env`, `--clave-stdin` and
  `--keyring` refuse without contacting SII (exit 3) until a person fixes the Clave and runs
  `sii auth login --console` or **`sii auth unblock [--rut]`**. `unblock` refuses when stdin is
  not a terminal, so a cron cannot lift its own latch; an agent whose harness runs commands in
  a pseudo-terminal still passes that check, so forbid it in the agent's instructions.
- **`sii auth status`** reports the latch (`loginBlocked`).

### Changed

- **`sii auth login` no longer needs a browser (ADR-027).** It prompts for RUT and Clave in the
  terminal and POSTs SII's real form; `--console` remains as an explicit alias. Chromium is now
  needed only by `bte list` and `sii dte` (Portal MIPYME).
- **A login with a live session for a different RUT is an error** naming `sii auth logout`.

### Removed

- **`sii auth login --www2`** and **`sii carpeta`**. The www2 layer needs SII's OAuth page,
  where reCAPTCHA runs, and no CLI command may need a person at a browser window (ADR-027).
  Both remain available through the MCP server.

## 0.10.0 — 2026-09-12

### Added

- **`sii carpeta instituciones`** — SII's **live** list of destination institutions for the
  Carpeta Tributaria Regular: `[{codigo, descripcion, abreviacion, tipo, rut, vigenteDesde,
  vigenteHasta}]` as JSON by default, `--human` for a table. The `codigo` is the value the
  Regular carpeta will demand (#109); it is read from SII on every call because the codes
  drift, and **no catalog is bundled**. Session-keyed. Live-validated 2026-09-12 (67 rows).
- **`sii auth login --www2`** — mints the **second** cookies-only session that the Carpeta
  Tributaria (and the rest of `www2.sii.cl/app/*`) needs, on top of the classic one (ADR-026).
  After the classic login the same browser opens SII's OAuth page and **you** type the Clave
  there; only cookies are kept, and both layers live in the same session file. Refused with
  `--console` / `--keyring`: that page runs reCAPTCHA Enterprise, so there is no headless
  variant, by decision. **You will type the Clave twice**, because the headed browser opens
  without cookies — the single-prompt flow is tracked as #119.
- **`sii auth status`** now reports the www2 layer (`activa (hasta …)` from its own cookie
  expiry; `--refresh` checks it live), and **`sii auth logout`** closes it too.

## 0.9.0 — 2026-09-09

### Added

- **`sii auth login --keyring [--rut <rut>]`** — reads the Clave from the OS keyring
  instead of the terminal and mints the same cookies-only session as `--console` (#101,
  ADR-025). Service `sii`, username = your RUT; the entry is tried canonical → dotted →
  body-only. **Exactly one attempt**, SII's message verbatim on failure, **no automatic
  re-login** — an expired session still asks you to run the verb. Built for unattended use,
  so it **never prompts**: without `--rut` it takes the RUT of the last local session, and
  with neither it fails naming the flag. A missing entry errors with the exact command that
  stores one, on both platforms:

  ```sh
  secret-tool store --label='SII' service sii username <rut>     # Linux (Secret Service)
  security add-generic-password -s sii -a <rut> -w                # macOS (Keychain)
  ```

  The CLI **never writes** to the keyring; storing the Clave is your own act with your own
  tool. `@napi-rs/keyring` `2.0.0` (exact pin) is a dependency of this package only.

## 0.8.0 — 2026-09-09

### Added

- **`sii dte empresas`** — the empresas the Portal MIPYME lists this account as *usuario
  autorizado* for (#90, ADR-023). This is a **third auth mode, empresa-keyed**: the list is
  the portal's own, neither the `operate` pointer's operable set nor the session principal,
  and `--empresa` is validated against it live. `--tipo <n>` scopes the DTE type (33
  factura, 34 exenta).
- **`sii dte borrador list|save|delete`** — prepare a factura on SII's FREE facturación
  portal, **borradores only, never emission** (ADR-023). `save <json>` takes the document
  as a file or on STDIN, with `--empresa`, `--ciudad`, `--fecha` and `--borrador <id>` to
  update an existing draft; `delete <id>` is gated by `--confirm <id>` (double-entry of the
  id), since deleting is the irreversible half. SII's own `validaFacEx()` runs in-page
  first, so its Spanish refusals reach you verbatim before anything is sent.
- **`sii dte preview <json>`** — the preview PDF of a document that was never issued,
  stamped "VISTA PREVIA · DOCUMENTO NO VÁLIDO" and carrying no folio. `--out <dir>` chooses
  the destination; prints the path and size, never the contents.
- **`sii dte emitidos --empresa <rut>`** — the documents an empresa has already emitted
  through the portal (#91), with `--tipo-doc`, `--estado emitido|preview`, `--folio`,
  `--receptor`, `--desde` / `--hasta` and paging.
- **`sii dte pdf <folio> --empresa <rut>`** — the PDF of an emitted document, resolved by
  folio through the listing so a wrong one fails clearly. `--out <dir>` (default
  `~/.sii/documentos/dte`).

Every `--help` on this surface opens by declaring its auth mode (ADR-024), and none of
these commands can issue a document: the signing CGI is never called.

### Changed

- **The MIPYME commands live under `sii dte`, not `sii factura` (ADR-024).** The verb is
  the SII artifact, and a factura is DTE 33 — an artifact that already had a verb. The
  `factura` spelling was never published, so no released command changed.

## 0.7.0 — 2026-08-31

### Added

- **`sii f29 pdf <periodo>`** — downloads the filed F29 as a local PDF (#80, ADR-022).
  `--tipo compacto` (the form as SII prints it — and **the payment receipt** when the
  período was paid), `solemne` (the Certificado de Declaración) or `ambos`; `--out <dir>`
  chooses the destination (default `~/.sii/documentos/f29`); `--folio <n>` targets one
  declaración when a período holds several (default: the vigente one). Prints the path and
  size, never the document's contents. A per-artifact refusal is listed under the artifacts
  that did land, so a partial failure stays visible.

## 0.6.0 — 2026-07-04

### Added

- **`sii rcv all <periodo> [--venta] [--rut]`** — every RCV document of a período+lado in
  one session, as a flat table tagged by `tipo`; prints a `⚠ Resultado incompleto` line
  listing any rejected types (#77).

## 0.5.0 — 2026-07-03

First published release — the CLI became publishable to public npm alongside the MCP
server (ADR-021, #76). It carries every surface built up to that point: `auth`
(login/logout/status), `operate`, `whoami`, `rcv`, `f22`, `f29`, `bte` (list + emit),
`dte authorized` and `peticiones list`.
