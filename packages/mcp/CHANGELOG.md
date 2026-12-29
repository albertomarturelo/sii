# Changelog

All notable changes to `@albertomarturelo/sii-mcp` are documented here. The format is
loosely based on [Keep a Changelog](https://keepachangelog.com/); the package is
pre-1.0, so MINOR bumps may carry breaking changes.

Versions move in **lockstep** with `@albertomarturelo/sii-core` and
`@albertomarturelo/sii-cli` (ADR-021). Every tool is a thin call into a core task
(ADR-003), so the domain detail behind each entry lives in the
[core changelog](../core/CHANGELOG.md).

## 0.34.0 — 2026-12-29

### Added

- **`f22_terceros` takes `desdePagina` / `hastaPagina`** (#310): a range of pages in one call, at most
  30, with `dj`. The result carries `siguientePagina`, the page to go on from, or `null`.

## 0.33.0 — 2026-12-28

### Added

- **`peticiones_materias`** (#191): código and glosa of the materias SII's form offers for a new
  petición, to recommend one from that list only. Read only, no arguments, no taxpayer data.

### Fixed

- `peticiones_list` and the peticiones of `alertas` recover when SII redeploys the app behind them
  (#351).

## 0.32.0 — 2026-12-28

### Breaking

- **`peticiones_list`** (#191): `numero` is the petición's own id, not the id of its latest estado.
  In `alertas`, `peticion` and the `peticion:<numero>:<fecha>` ids change with it, once.

### Added

- **`peticiones_list`** (#191): each petición carries `folio`, the one SII shows on screen.
- **`alertas`** (#349): a `peticion_estado` alerta carries `timeline`, every step newest first.
  SII's notes are free text that reaches the assistant and may name a functionary or a third party:
  both tools' descriptions say so.

### Fixed

- A petición that arrives without its id is a `sii_error`, not skipped.

## 0.31.0 — 2026-12-25

### Added

- **`erut_list`** (#346): each cédula carries `usuarioNombre` and `usuarioRut`, the person who may use
  it (`null` when SII sends none or what it sends is not valid). Personal data, possibly a third
  party's, that reaches the assistant: the tool's description says so.

## 0.30.0 — 2026-12-24

### Added

- **`erut_list`** (#343): the account's e-RUT cédulas and their estado.
- **`erut_pdf`** (#343): saves the PDF of a vigente e-RUT (`serie`, `directorio`, both optional) and
  returns its path, never its content.

### Fixed

- A request bounced to SII's login on `zeus.sii.cl` is reported as `session_expired`.

## 0.29.0 — 2026-12-16

### Added

- **`rcv_summary` / `rcv_list` / `rcv_all`** (#337) take `seccion` (`REGISTRO`, `PENDIENTE`,
  `NO_INCLUIR`, `RECLAMADO`): the Registro de Compras' section. With `venta: true`, a section
  other than `REGISTRO` is a `validation` error.

## 0.28.0 — 2026-12-16

### Added

- **`f29_formulario`** (#333) takes `fuente: "presentada"` and `folio`: the filed F29, by folio.
  `fuente: "propuesta"` with a `folio` is a `validation` error.
- **`alertas`** (#330): a `peticion_estado` alerta carries `materia`.

## 0.27.0 — 2026-12-10

### Added

- **`whoami`** (#319) returns `regimen.regimenes`: `codigo`, SII's `glosa`, `fechaInicio`,
  `activo` and a typed `id` (`null` for a code not observed yet: read `glosa`).

## 0.26.0 — 2026-12-10

### Added

- **`profile`** (#321, #320, `readOnly`): the account's registered `direcciones` and its
  `actividades` (`glosa`, `vigentes`, `terminadas`). Session-keyed, two SII calls; the
  description declares the user's own domicilio as personal data.

### Changed

- **`whoami`'s `regimen.segundaCategoria` is `null` when no `SGPE` is in force** (#318), no longer
  `false`.

## 0.25.0 — 2026-12-07

### Added

- **`whoami` takes `atributos: true`** (#314) to add the curated SII atributos the regime comes
  from (`codigo`, `fechaInicio`, `activo`, `valor` for `SGPE`). Without it the result is unchanged.

### Changed

- **`whoami`'s `regimen.segundaCategoria` is `false` when SII's atributos say so** (#314), and
  `null` only when they could not be read or `SGPE` does not state the category.

## 0.24.1 — 2026-12-07

### Fixed

- **`f22_terceros` returns the « Compra de vehículos » monto (ítem 40) with the decimals SII prints**
  (#311), `123456.78` instead of the truncated `123456` of 0.24.0.

## 0.24.0 — 2026-12-07

### Added

- **Handshake `instructions` and a new resource, `sii://issues/guide`** (#304, ADR-037). The
  server tells a model, in three lines, which error kinds are likely bugs and where to read how
  to draft an issue; the resource serves `issue-guide.md` from the installed package (now in
  `files`). The model only drafts, without the user's data; the user publishes.

### Fixed

- **`f22_terceros` returns the « Compra de vehículos » monto (ítem 40) as a number** (#307), integer CLP
  (`123456`), instead of the text SII prints (`"123456.78"`).
- **`f22_terceros` reads the DJ 1922** (#308), which failed with « Scraper roto » in some años.

## 0.23.1 — 2026-11-20

### Fixed

- **`f29_submit_preview` and `f29_submit` with `sinMovimiento` no longer refuse a nil month over
  código 8813** (#298). SII's validation fills it with `1` (a condonación percentage, not a
  monto), which read as a `sobra` desacuerdo. Any other value still refuses.

## 0.23.0 — 2026-11-18

### Added

- **`whoami` returns `regimen` (#257)**; its description tells the model what each field means and
  that `null` is unknown, never to be assumed.

### Fixed

- **`f22_terceros` (with or without `dj`) drops the own name on any session (#259)**, reading it
  from Mi SII when no login cached it.

## 0.22.1 — 2026-11-18

### Fixed

- **`f29_submit_preview` and `f29_submit` on an expired session answer `session_expired`**, not
  `sii_error` (#291). Most visible here: the server keeps SII's form code cached, so its call meets
  the dead session. A session that dies on the filing call itself is still « could not confirm »
  (ADR-029).

## 0.22.0 — 2026-11-18

### Added

- **`f22_historial`**: each `foliosConError` entry carries `motivo` (`sii_no_entrega_historial` /
  `sii_error`), `vigente`, `estado` and `tipoImpugnado` (#288). The tool description says so.

### Fixed

- **`peticiones_list` on an expired session answers `session_expired`**, not `sii_error`
  (#287). So does `alertas` with the `peticiones` source.

## 0.21.0 — 2026-11-16

### Added

- **`bte_pdf`** (#282): a boleta's PDF by `periodo` + `folio` (+ `emisor`) or `codBarras`,
  `recibidas` for a received one; returns the file's path, never its contents.
  `readOnlyHint: false`, like `dte_pdf`, since it writes a local file. `bte_list` rows carry
  `codBarras`.

### Fixed

- **`bte_emit`'s `pdfUrl` opens the issued boleta (#284).**

## 0.20.0 — 2026-11-13

No change to the tools. Released in lockstep with the core, which adds the `repairMojibake`
export (#279).

## 0.19.3 — 2026-11-10

### Fixed

- **The `f22_*` tools and `dte_borrador_list` return capital accents as SII meant them (#271).**
  « LIQUIDACIÃ“N » reads « LIQUIDACIÓN ». The repair is the core's; the tools' inputs and results
  are unchanged.

## 0.19.2 — 2026-11-09

### Fixed

- **`f22_status` and `f22_formulario` return the códigos' accents as SII meant them (#267).** The
  repair is the core's; the tools' inputs and results are unchanged.

## 0.19.1 — 2026-11-09

### Changed

- **`alertas` reads a segunda categoría account's F29 month by month (#245).** The rule is the
  core's; the tool's description states its cost. Inputs and results are unchanged.

### Fixed

- **`f22_status`, `f22_observaciones` and `f22_historial` return accents as SII meant them
  (#264).** The repair is the core's; the tools' inputs and results are unchanged.

## 0.19.0 — 2026-10-29

### Added

- **`sinMovimiento`** on `f29_submit_preview` and `f29_submit` (#221), described with the same
  caveats as the CLI; annotations unchanged.
- **`bienes_raices_list`** (#236, `readOnlyHint`), and the `bienes_raices` source in `alertas`.

## 0.18.1 — 2026-10-28

### Fixed

- **`f29_submit_preview` / `f29_submit` no longer break on código 922, and refuse a late período
  with the reason (#235).** The fix is the core's; the tools' inputs and results are unchanged.

## 0.18.0 — 2026-10-26

No change of its own: the version moves in lockstep with the core, whose `bteList` deadline
(#230) no tool passes.

## 0.17.0 — 2026-10-26

### Changed

- **`bte_list` no longer needs Chromium (#222).** It reads the report over HTTP; the result is
  unchanged.

### Fixed

- **`bte_emit_preview` / `bte_emit` keep SII's accents (#224).** Its messages and names no
  longer come back with `�`.
- **`auth_login`, `whoami` and `auth_status` (`refresh`) survive an unexpected `DatosCntrNow`
  field type (#214).**

## 0.16.0 — 2026-10-23

### Added

- **The error kind `network` (#215)** in a failed tool call's `{ error, type }`, when SII never
  answered; `error` names the host and Node's cause. It was `unexpected`.

## 0.15.0 — 2026-10-23

### Added

- **`alertas` (#195, #208)** (`fuentes`, `desde`; `readOnlyHint`). The description states the
  cost and the PII the alertas carry.
- **`f29_submit_preview` (#161)** (`periodo`; no `readOnlyHint`, it leaves a borrador « Guardada »)
  and **`f29_submit`** (`periodo`, `confirmar: true`, `total`; `destructiveHint`). The description
  says it files a legal declaration and tells the model to file only on the user's approval.

### Changed

- **Breaking: `auth_login`, `auth_status`, `auth_logout` and `operate` return JSON (#198).** The
  same object as `sii <cmd> --json`, including the no-session shapes, instead of Spanish text. A
  client that read the text should `JSON.parse` it. The hints the text carried moved into the
  tool descriptions; errors are unchanged.

## 0.14.0 — 2026-10-21

### Added

- **`f22_terceros` (#183)** (`anio`, optional `dj`, `pagina`; `readOnlyHint`). Without `dj`: the
  per-DJ resumen, one SII call. With `dj`: that DJ's rows. The description declares the
  third-party PII the rows carry, and `pagina` without `dj` is rejected.

### Fixed

- **The `operate` tool's `list` shows the account's own name (#186)** after the next login.

## 0.13.0 — 2026-10-19

### Added

- **`SII_HOME` moves the server's state (#164)**, including the default `directorio` of
  `f29_pdf`, `dte_pdf` and `dte_preview_pdf`. A relative or `~` value stops the server at startup
  with the message on STDERR. The `directorio` descriptions name it; the `dte` ones said
  `documentos/factura`, and the folder is `documentos/dte`.

## 0.12.2 — 2026-10-19

### Fixed

- **`auth_logout` no longer reports a www2 session as closed when SII kept it valid (#146).** It
  says until when it stays valid at SII instead.
- **A missing www2 session (`carpeta_instituciones`) names the right fix (#151):** `auth_login`
  with `www2: true`, instead of the removed `sii auth login --www2` and a stale « pendiente ».

## 0.12.1 — 2026-10-18

### Fixed

- **`auth_logout` answers « Sesión cerrada (servidor y local). » when SII really closed the
  session (#135).** Over the browser-free driver it always said « (local) ».

## 0.12.0 — 2026-10-18

### Changed

- **A failed tool call's text is a JSON object (#134):** `{ "error", "type", "reason"?,
  "codigo"? }`, still with `isError: true`. Before, it was the bare message. It is the CLI's
  JSON error without `exitCode`, with the same stable `type`. The verbatim SII message is still
  in `error`. A client that parsed the bare text must read `error` instead.

### Fixed

- **A session SII has closed is reported as expired (#139):** `whoami` and `auth_status` with
  `refresh` answer `session_expired`. Before, they failed with "DatosCntrNow ausente".

## 0.11.0 — 2026-10-18

### Changed

- **`auth_status` and the `sii://session` resource report the CLI's rejection latch**
  (`loginBlocked`, ADR-028), so the model can tell the user that unattended logins for a RUT
  are blocked after a rejected Clave. The MCP reports it and never lifts it; lifting it is a
  person's act in the terminal.
- Runs on the browser-free core driver for every read (ADR-027). The MCP's own `auth_login`
  still opens SII's real page in a browser, so the MCP keeps needing Chromium for login.

### Security

- **No Clave source was added to the MCP.** The new env/stdin login tasks live in the
  CLI-only subpath, and a test asserts the main barrel the MCP imports lacks them.

## 0.10.0 — 2026-09-12

### Added

- **`carpeta_instituciones`** (`readOnlyHint`) — SII's live list of destination institutions
  for the Carpeta Tributaria Regular. Its description tells the model the codes drift, so a
  remembered one must be re-checked here rather than reused. A **public catalog**: the rows
  are registered entities (banks, cooperatives), not taxpayer data. Session-keyed, no
  arguments.
- **`auth_login` gains `www2` (boolean, optional)** — mints the second cookies-only layer the
  `carpeta_*` tools need. It still takes **no password**: the tool opens SII's own OAuth page
  and the user types the Clave there (ADR-006 / ADR-026). `auth_status` reports the layer and
  `auth_logout` closes it.

### Note

- A www2 tool called without that layer fails with an actionable message naming the login,
  never a silent retry — the classic session can be alive while the layer is missing.

## 0.9.0 — 2026-09-09

### Security

- **No keyring on the MCP runtime, by construction (ADR-025).** This release adds a keyring
  login path to the CLI. The MCP server gains **nothing** from it — no tool, no argument, no
  keyring read — and, more to the point, the runtime it is built from carries **no
  `SecretStore` at all**: the keyring adapter is wired by the CLI's composition root alone,
  never as a `createNodeRuntime` default, and `main.test.ts` pins `secrets` as `undefined`.
  Keeping the Clave-handling tasks off the main barrel controls which *task* the model can
  reach; this controls which *seam* the process holds, so "the MCP never reads the keyring"
  is true because the keyring is not there — not because no code happens to call it. The
  Clave still never crosses an MCP tool argument (ADR-006).

## 0.8.0 — 2026-09-09

### Added

- **The Portal MIPYME DTE tools (#90, #91, ADR-023)** — `dte_empresas`,
  `dte_borrador_list`, `dte_borrador_save`, `dte_borrador_delete`, `dte_preview_pdf`,
  `dte_emitidos` and `dte_pdf`. They cover preparing a factura on SII's free facturación
  portal and reading what an empresa has already emitted. **Empresa-keyed:** `empresa` is
  validated against the portal's own authorized list, not the operate pointer.
- **The emission step is not exposed, by design (ADR-023).** Signing on this portal is
  server-side and needs no certificate, so a Clave alone would be enough to issue a legally
  binding document. No tool reaches it — the model can prepare and preview a factura, and
  the irreversible click stays with a human in SII's own UI.
- **`dte_borrador_delete` carries `destructiveHint` and an explicit `confirmar`.** Saving a
  borrador does not: it is reversible and legally inert, so it needs no confirm ceremony
  (ADR-023). Deleting one is irreversible, so it gets the gate.
- **`dte_preview_pdf` and `dte_pdf` return only a path and a size**, never the document
  (ADR-022 / ADR-006) — the file holds counterparty identity and amounts, so its contents
  stay out of the model's context. Both tool descriptions say so.

### Changed

- **The MIPYME tools are prefixed `dte_`, not `factura_` (ADR-024).** The prefix is the SII
  artifact, and a factura is DTE 33. The `factura_` spelling was never published, so no
  released tool was renamed.

## 0.7.0 — 2026-08-31

### Added

- **`f29_pdf` tool** (`periodo`, `tipo`, `directorio`, `folio`; `readOnlyHint`) —
  downloads the filed F29 as a local PDF (#80, ADR-022). It returns **only** the file's
  path and size: the document holds tax PII (razón social, domicilio, full financial
  position), so its contents are deliberately kept out of the model's context (ADR-006).
  The tool description says so explicitly, and points the reader at the path instead.

## 0.6.0 — 2026-07-04

### Added

- **`rcv_all` tool** — every RCV document of a período+lado in one session, flattened and
  tagged by document type, with `incomplete` + `rejectedTypes` when a type is rejected (#77).

## 0.5.0 — 2026-07-03

First published release — the MCP stdio server became publishable to public npm alongside
the CLI (ADR-021, #76). It carries the resources (`sii://session`, `sii://operating`,
`sii://operable`, `sii://config`) and the tools built up to that point: `auth_login` (no
password argument), `auth_logout`, `auth_status`, `operate`, `whoami`, `rcv_*`, `f22_*`,
`f29_*`, `bte_list`, `bte_emit` + `bte_emit_preview`, `dte_authorized` and
`peticiones_list`.
