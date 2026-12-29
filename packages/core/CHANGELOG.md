# Changelog

All notable changes to `@albertomarturelo/sii-core` are documented here. The format is
loosely based on [Keep a Changelog](https://keepachangelog.com/); the package is
pre-1.0, so MINOR bumps may carry breaking changes (pin or use `~` downstream).

## 0.34.0 — 2026-12-29

### Added

- **`f22TercerosDetalle` reads a range of pages** (#310): `desdePagina` / `hastaPagina`, inclusive,
  either one alone, at most 30 pages per call. With `pagina`, or inverted, it throws
  `ValidationError` before any SII call. The own identity is resolved once per call.
- **`F22TercerosDetalle.siguientePagina`** (`number | null`): the page to go on from when the
  30-page limit cut the read. It skips the pages in `paginasConError`.

## 0.33.0 — 2026-12-28

### Added

- **`peticionesMaterias(runtime)`** (#191, ADR-020 amendment): the materias of SII's form for a new
  petición, `{ materias: { codigo, glosa }[] }`, in SII's order. Needs a session, takes no RUT. An
  empty or incomplete catalog throws `PeticionesError`. New types `MateriaPeticion` and
  `MateriasResult`.

### Fixed

- `peticionesList` and the `peticiones` source of `alertas` (#351, ADR-020 amendment): a stale
  serialization policy is recognised by the `500` SISPAD really answers, the service's own policy is
  re-read from the permutation, and the read is resent once, only if the policy changed. Any other
  failure throws `PeticionesError` with SII's text.

## 0.32.0 — 2026-12-28

### Breaking

- **`Peticion.numero` is `petcId`, the petición's own id** (#191, ADR-020 amendment). It was
  `etptId`, the id of its latest estado, which changed on every transition. `Alerta.peticion` and
  the `peticion:<numero>:<fecha>` ids change with it, once; the root changelog says how to move
  stored ids over.

### Added

- **`Peticion.folio`** (#191), `string | null`: the folio SII shows on screen, trimmed.
- **`Alerta.timeline`** (#349, ADR-030 amendment), `readonly EstadoPeticion[] | null`: every step of
  the petición, newest first, `fecha` the full instant; `null` outside `peticion_estado`. Same read,
  outside the id, never in the audit. Two steps of one instant keep SII's order.

### Fixed

- `peticionesList` throws `PeticionesError` on a petición without its id; it dropped the row.

## 0.31.0 — 2026-12-25

### Added

- **`CedulaErut.usuarioNombre` / `usuarioRut`** (#346, ADR-040 amendment), both `string | null`: who
  may use each cédula of `erutList`. The name keeps SII's casing and is returned only when the RUT
  inside the same object is the row's usuario; the RUT is canonical and Mod-11-checked. Anything
  else is `null`, never an error. Never in the audit; `erutPdf` is unchanged.

## 0.30.0 — 2026-12-24

### Added

- **`erutList` / `erutPdf`** (#343, ADR-040): the session principal's e-RUT cédulas with their
  estado, and the PDF of a vigente one written through `runtime.files` and returned as a
  descriptor. Session-keyed; curated, no `raw`. New types `CedulaErut`, `EstadoCedula`,
  `OrigenCedula`, `ErutListResult`, `ErutPdfArgs`, `ErutPdfDoc`, and `ErutError` (kind
  `sii_error`).

### Fixed

- `requestBinary`, `requestText` and `requestForm` raise `SessionExpiredError` on a landing on
  `zeus.sii.cl` at the login path, not only on `zeusr.sii.cl`.

## 0.29.0 — 2026-12-16

### Added

- **`seccion` on `rcvSummary` / `rcvList` / `rcvListAll` (#337)**: the Registro de Compras' section
  (`'REGISTRO' | 'PENDIENTE' | 'NO_INCLUIR' | 'RECLAMADO'`, `REGISTRO` by default, its bodies
  unchanged). COMPRA only: another section with VENTA throws `ValidationError` before any session.
  `RcvResumen`, `RcvDetalle` and `RcvDetalleAll` carry `seccion`; `RcvDetalleDoc` gains
  `fechaAcuse` / `fechaReclamo`. New exports `RCV_SECCIONES` and the type `RcvSeccion`.

## 0.28.0 — 2026-12-16

### Added

- **`f29Presentada` (#333, ADR-039)**: the filed F29 of a período, read by folio over rfiInternet's
  `findDeclaracionesByFolio` (`{ fuente: 'presentada', folio, estado, fechaPresentacion,
  corrigeFolio, total, folios, grupos }`). New exported types `F29Presentada`,
  `F29PresentadaArgs` and `FolioF29`.
- **`Alerta.materia` (#330)**: the petición's materia on a `peticion_estado` alerta, `null`
  otherwise.

## 0.27.0 — 2026-12-10

### Added

- **`regimenTributario().regimenes` (#319)**, also on `whoami`'s `regimen`: the atributos whose
  code Mi SII paints as « Régimen Tributario », each `{ codigo, id, glosa, fechaInicio, activo }`,
  in SII's order; `[]` when none, `null` when the atributos were not read. `id` is typed only for
  a code observed live (`14D1` → `pro_pyme_general`), else `null`. New exported types
  `RegimenDeclarado` and `RegimenId`.

## 0.26.0 — 2026-12-10

### Added

- **`profile(runtime, { signal? })` (#321, #320, ADR-038)** reads what Mi SII registers for the
  session principal: `{ rut, direcciones, actividades: { glosa, vigentes, terminadas,
  errorTerminadas? } }`. Two paced calls to `CViewCarta.cgi` (`opc=112`, `opc=21`), session-keyed,
  curated, no `raw`. `terminadas` is `null` when its call fails. A `signal` is checked between
  the calls (ADR-031). New exported types `ProfileResult`, `Direccion`, `Actividad`,
  `ActividadesEconomicas`, and the error class `ProfileError` (kind `sii_error`).

### Changed

- **`regimenTributario().segundaCategoria` is `null` when no `SGPE` is in force (#318):** an
  empty atributos list, or only an ended or deleted `SGPE`. It used to be `false`. `false` now
  needs a primera-categoría regime or an active `SGPE` naming another category.

## 0.25.0 — 2026-12-07

### Added

- **`whoami(runtime, { atributos: true })` returns the curated `atributos` (#314)** behind
  `regimen`: `{ codigo, fechaInicio, activo, valor? }` per atributo (`valor` for `SGPE` only,
  normalised as the category pattern reads it), `null` when not read. New exported types
  `AtributoCurado` and `WhoamiOptions`. Without the option the result is unchanged.

### Changed

- **`regimenTributario().segundaCategoria` is `false` when the atributos were read and say
  otherwise (#314):** no active `SGPE`, an `SGPE` naming another category, or a primera-categoría
  regime. `null` only when they were not read or the active `SGPE` does not state the category.

## 0.24.1 — 2026-12-07

### Fixed

- **The ítem 40 monto keeps the decimals SII prints (#311).** `fetchF22TercerosResumen` /
  `fetchF22TercerosDetalle` read « Monto en que se Compró el vehículo » / « Monto de la compra »
  as the number SII printed (`"123456.78"` ⇒ `123456.78`), no longer truncated (0.24.0). Observed,
  the value is the factura's total divided by 100, an SII-side error whose only evidence is those
  decimals; it is not rescaled. Every other column is unchanged.

## 0.24.0 — 2026-12-07

### Fixed

- **The ítem 40 monto of `fetchF22TercerosResumen` / `fetchF22TercerosDetalle` is a number
  (#307).** SII prints « Monto en que se Compró el vehículo » / « Monto de la compra » with a dot
  decimal (`"123456.78"` shape), which the es-CL rule did not match, so `valor` was a string.
  Those two columns, by exact header path, now read as integer CLP in either format. Every other
  column keeps what SII sent.
- **The DJ 1922 grids parse (#308).** Header cells are placed as an HTML table lays them out: a
  labelled cell skips a slot a rowspan above holds, a row that ends early is completed by those
  slots, and span parts past the grid are dropped. A row that misses a filler AND places a null
  cell on a free slot is « scraper roto », like any other width mismatch. A detalle grid without
  a `dato` row (DJ 1922's empty « SECCION C ») is skipped; two grids with rows still fail.

## 0.23.1 — 2026-11-20

### Fixed

- **A control código SII's validator fills itself is not movement on the sin movimiento route
  (#298).** `getBorradorRfiValidado` declares 8813 « Porcentaje de Condonación aplicado al
  Spread. » = `1` on its own (`ENTERO0`, not editable, no formula; the filled form leaves it
  `''`). `f29SubmitPreview` / `f29Submit` with `sinMovimiento` leave it out of the safety rule
  only at that pinned value (`sinCodigosDeControl`, internal to the portal); any other value, and
  every other código, still refuses. The validated borrador is saved unchanged. The propuesta
  route keeps the plain rule.

## 0.23.0 — 2026-11-18

### Added

- **`whoami` returns `regimen` (#257)**, a `RegimenTributario`: `inicioActividades`, `terminoGiro`,
  `obligadoF29Desde`, `segundaCategoria`, `diaF29`, from the `DatosCntrNow` it already reads. The
  derivation is `regimenTributario` (`auth/datos-cntr.ts`), which `alertas` now uses too; unknown is
  `null` there and `alertas` keeps its own defaults (day 20, not segunda categoría). Every function
  is total, so an odd value never fails the identity read (#214). The type is on the barrel.

### Fixed

- **`f22Terceros` / `f22TercerosDetalle` drop the own name on a restored session (#259).** The name
  came only from the operate state a login writes. Without it (or with the RUT stored in its
  place), the task reads it from Mi SII (`readPrincipalIdentity`, one paced GET) before the F22
  call, and refuses with `NotAuthenticatedError` when Mi SII's principal is not the stored
  session's RUT.

## 0.22.1 — 2026-11-18

### Fixed

- **rfiInternet's in-band login wall is a `SessionExpiredError` (#291).** A cookie-less call gets
  `200` and `//EX[…"302|https://zeusr.sii.cl/<login path>?…"…]`; `Gwt7Codec.decodeResponse` raised
  it through `fail`, so `callFormularioFacade` made it an `F29RechazoError`. Both GWT decoders now
  share the narrow match (exactly `302|<URL>` on a known login host and the login path), and the
  protocol-7 one raises `SessionExpiredError`, which is not an `F29Error`. `f29Submit` still
  reports a dead session on `inyectarBorradorRfi` as unconfirmed (ADR-029).

## 0.22.0 — 2026-11-18

### Added

- **`f22Historial`'s `foliosConError` says why (#288).** Each entry is an `F22FolioConError`:
  `folio`, `motivo` (`MotivoFolioConError`: `sii_no_entrega_historial` for SII's own
  `For input string` parse failure, `sii_error` otherwise), `error` (SII's message, verbatim) and
  the folio's `vigente` / `estado` / `tipoImpugnado` (null for a `folio` outside the año's
  declaraciones). Both types are exported. `motivo` is a per-item reason inside a successful
  result, not an ADR-012 error kind.

### Fixed

- **SISPAD's in-band login wall is a `SessionExpiredError` (#287).** A dead session gets `200`
  and `//EX[…"302|https://zeus.sii.cl/<login path>?…"…]`; the protocol-5 GWT decoder used to
  read it as `PeticionesError` « error de servicio ». It now matches a string-table entry that is
  exactly `302|<URL>` on a known login host and the login path. `peticionesList` and `alertas`
  therefore fail as `session_expired`.
- **`SessionExpiredError` has a default message**, « La sesión expiró. Ejecuta `sii auth login`. »,
  the one every dead-session detector shares.

## 0.21.0 — 2026-11-16

### Added

- **`btePdf` downloads a listed boleta de honorarios' PDF (#282).** Emitida or recibida, by
  `codBarras` (one GET) or by `periodo` + `folio` (the month's listing first, paced), with
  `emisor` to tell two recibidas apart that share a folio. It GETs `TMBCOT_ConsultaBoletaPdf.cgi`
  with the side's `origen` (`PROPIOS` / `RECIBIDOS`), decides success by content-type and the
  `%PDF` magic, writes through `runtime.files` and returns a descriptor (`path`, `archivo`,
  `bytes`, `codBarras`, `boleta`), never the bytes. SII's refusal page is a `BteError` with its
  message verbatim. The receipt carries rut, side, folio and bytes only.
- **`BteBoleta.codBarras`**: the listing row's código de barras, on both sides (null when absent).

### Fixed

- **`bteEmit`'s `pdfUrl` is the emitidas listing's link (#284).** With `txt_codigobarras` alone
  SII answers « origen nulo »; the link now carries `origen=PROPIOS`.

## 0.20.0 — 2026-11-13

### Added

- **`repairMojibake` is exported from the package index (#279).** The same function the F22 and
  mipyme DTE facades apply, so a consumer repairs text it stored before a fix with the code the
  package itself runs. Clean or legitimately accented text is returned unchanged; one call removes
  one layer of double encoding (SII's text has one, so a second call is a no-op). `repairedText`,
  the facades' wire-value helper, stays internal.

## 0.19.3 — 2026-11-10

### Fixed

- **`repairMojibake` repairs SII's Windows-1252 double encoding (#271).** A UTF-8 second byte in
  0x80–0x9F (the capitals « À »–« ß »: « Ó », « É », « Ñ », « Ú ») arrives as one of cp1252's
  characters above U+00FF, which the guard took for clean text, leaving the whole string broken
  (« LIQUIDACIÃ“N … deberÃ¡ »). They map back to their byte before the test and the round trip.
  Every text repaired since 0.19.1 gains it: the F22's estado, historial, observaciones, códigos
  and terceros, and the mipyme DTE borradores. Clean text with « “ », « – » or « € » is untouched.

## 0.19.2 — 2026-11-09

### Fixed

- **`f22Status` repairs double-encoded código glosas (#267).** `fetchF22Grid` (`f22Compacto`)
  returns each código's `glosa` through `repairedText`, as the estado, historial and
  observaciones do since 0.19.1 (« devoluciÃ³n » ⇒ « devolución »). Códigos, valores and the PII
  drop are unchanged.

## 0.19.1 — 2026-11-09

### Changed

- **`alertas` reads a segunda categoría account's F29 month by month (#245, ADR-030
  amendment).** For an account whose `SGPE` atributo says « Categoría Contribuyente = 2 » and
  no primera-categoría regime, a candidate período is « sin declarar » only when the BTE
  informe's `suma_retencion_emisor` for that month is > 0; none such in the window reads
  `no_declarante`. A BTE failure or a missing total ends the F29 source as `error`. Ids and the
  due day are unchanged. `fetchBteMensual` gains `soloTotales` (page 0 only; portal layer, not
  the main barrel).

### Fixed

- **The F22 estado, historial and observaciones repair double-encoded text (#264).**
  `f22Status`, `f22Overview`, `f22Observaciones` and `f22Historial` return the estado glosa,
  the event glosa and the observación's descripcion repaired when SII double-encodes them
  (« DeclaraciÃ³n » ⇒ « Declaración »). `repairMojibake` moves to `format/text.ts`; the F22
  terceros titles and the DTE borradores use it, unchanged.

## 0.19.0 — 2026-10-29

### Added

- **`f29SubmitPreview` / `f29Submit` take `sinMovimiento` (#221, ADR-029 amendment).** SII's
  « Declarar sin movimiento » route: `enviarDatosFlujo` alone with tipo `CUSTOMIZADO`, the
  primitiva layout (`findVersionFormularioPrimitivaByPeriodo`), Formulario tipo 1, the Periodo
  built from the flow, and the validated Borrador saved unchanged. It refuses a propuesta, a
  month not ended, and a month whose previous one is not Vigente (except the account's first,
  from Mi SII `DatosCntrNow`); any código validated with a value is a `sobra` desacuerdo. The
  receipt carries `ruta: "sinMovimiento"`. The interpreter now ports `wM`'s editability (the
  cell's `j` and the campo's editable flag) and the customizado screen (`HMb`, 8859 = "3").
- **`bienesRaicesList(runtime)` (#236, ADR-032)** with `BienesRaicesResult`, `Predio`,
  `CuotaContribucion` and `BienesRaicesError` (kind `sii_error`). Session-keyed; the audit holds
  the RUT and counts only. `alertas` gains the `bienes_raices` source (`contribuciones_vencida`,
  `contribuciones_por_vencer`, optional `contribucion` field).

### Changed

- **`F29SubmitPreview.borradorGuardado` is `boolean`** (was `true`): `false` on the sin
  movimiento route, which saves nothing at SII.

## 0.18.1 — 2026-10-28

### Fixed

- **`f29SubmitPreview` / `f29Submit` read a text código as text (#235).** The validated
  borrador's `D` values are read by their campo's layout type (`ENTERO*` / `DECIMAL*` as a
  monto, anything else as text); 922 and 915 are `STRING`, and a value there was « scraper
  roto ». `F29BorradorValidado` gains `textos`, `F29CampoValor` gains `numerico`, and
  `verificarBorradorF29` takes an optional `textos` (a text SII adds is `sobra`, one it changes
  `distinto`). These live in the portal layer, not the main barrel.
- **A late filing is refused before saving (ADR-029 amendment).** When SII's validated borrador
  declares any código of the recargo block (92, 93, 94, 795, 915, 922), both phases throw an
  `F29Error` (kind `sii_error`, audited `refused`) instead of reporting `sobra`. Filing late is
  #237.

## 0.18.0 — 2026-10-26

### Added

- **`bteList(runtime, { periodo, side, signal })` (#230, ADR-031).** An optional `AbortSignal`,
  checked before opening the session, before each page's request and before and after each
  pacing pause, never during a request (it never reaches `PortalSession`). An already-aborted
  signal opens no session. The audit receipt reads `result: "aborted"` with `paginas`.
- **`AbortedError` and the error kind `aborted` (ADR-012 amendment).** Thrown when the signal
  cuts a task; the signal's `reason` rides as `cause`. Not a `SiiError`: SII refused nothing.
  `classifyError` maps it to `aborted`.

## 0.17.0 — 2026-10-26

### Added

- **`testing.inlineMapsPage` and its `InlineMapValue` type (#222).** Builds a synthetic
  legacy-CGI page that declares inline JS maps and assigns their keys as literal statements, so
  a fake `bteList` runs with no browser engine.

### Changed

- **`bteList` runs on the HTTP engine (#222).** `portal/bte.ts` GETs the report CGI with
  `PortalSession.requestText` and replays its `xml_values` / `arr_informe_mensual` statements
  with the new internal `readInlineMap` (literal strings, `formatMiles("<n>")`, bare numbers,
  numeric `+=`, in document order; a statement it cannot evaluate removes the key). It used
  `withBrowserSession` + `goto`/`evaluate`. `BteMensual` is unchanged.

### Fixed

- **The Node drivers decode a page by its `<meta>` charset when the header has none (#224).**
  `loa.sii.cl` answers a bare `text/html` and declares `iso-8859-1` only in the HTML, so every
  non-ASCII byte became U+FFFD (`bteEmitPreview` / `bteEmit` messages and names). The header's
  charset still wins; a non-HTML body is never sniffed.
- **An unexpected type in a `DatosCntrNow` window field no longer fails the identity read
  (#214).** `fechaInicioActividades`, `fechaTerminoGiro` and `autorizadoDeclararDia20` carry
  `.catch(null)`, so the login, `whoami` and `auth status --refresh` still parse, and `alertas`
  reads the field as unknown.

## 0.16.0 — 2026-10-23

### Added

- **`NetworkError` and the error kind `network` (#215).** The HTTP driver (`fetchWithJar`,
  `requestPublic`) and the browser driver's `requestPublic` turn a transport failure of `fetch`
  (or of reading its body) into a `NetworkError` carrying `host` and `causa`, Node's cause code
  (`ECONNRESET`, `ENOTFOUND`, `TIMEOUT`…). `classifyError` maps it to `network`. It is not a
  `SiiError`: SII never answered.

### Changed

- **The facades let a `NetworkError` through (#215).** RCV, F29, F22, representación, Carpeta
  and DTE-public turned it into their own error (« no es JSON », `DteError`); `alertas` now
  aborts on it like any non-SII error.
- **A failed `auth_login` receipt records `rut`, `type` and, for a network failure, `host` and
  `causa` (#215).** It still never records the message or the Clave.

## 0.15.0 — 2026-10-23

### Added

- **`alertas(runtime, { fuentes?, desde? })` (#195, #208, ADR-030).** One `withSession` over the
  F22, F29 and peticiones facades, paced, with one audit receipt (rut, count, each source's
  estado). Returns `{ rut, alertas, fuentes, incompleto }`.
  - Each `Alerta` is `{ id, tipo, origen, periodo, anio, folio, peticion, codigo, estado, mensaje,
    url, fecha }` (+ `vencimiento` on `f29_sin_declarar`); the `id` is built from what the alerta
    is, so it is stable across runs, and an id change will be marked **Breaking**.
  - `fuentes` reports `ok` / `no_declarante` / `error` (with its `classifyError` kind) /
    `omitida`. `NotAuthenticated`, `SessionExpired` and SII's rate limit abort the read; a
    non-SII error propagates.
  - The F29 window and due day come from the account's `DatosCntrNow`
    (`fechaInicioActividades`, `fechaTerminoGiro`, `autorizadoDeclararDia20`). An active
    primera-categoría regime in `DatosCntrNow.atributos` (observed `14D1`) makes the F29 due
    from the later of inicio and the regime's start, with no earlier filing needed.
  - Session-keyed: refuses a representing `operate` pointer before any call.
- `FUENTES_ALERTAS` and the types `Alerta`, `AlertasArgs`, `AlertasResult`, `EstadoFuente`,
  `FuenteAlertas`, `FuenteResultado`, `TipoAlerta`.
- **`f29SubmitPreview` / `f29Submit` (#161, ADR-029).** The F29 write over the propuesta
  handoff (`guardarPropuesta`, `enviarDatosFlujo`) and the rfiInternet GWT chain, with the form
  interpreter filling the layout as SII's client does.
  - The preview returns `{ rut, periodo, propuesta, calculados, total, desacuerdos,
    listoParaPresentar, borradorGuardado }` and leaves a borrador « Guardada » at SII.
  - `f29Submit` re-runs the chain, refuses a total other than SII's (`validation`) or any
    disagreement between the validated FormularioRfi XML and the propuesta, saves once and files
    once. It returns `{ rut, periodo, folio, total, estado, pagoUrl }`; `pagoUrl` stays `null`
    until SII's payment link is observed.
  - Only SII's own `//EX` (`F29RechazoError`) proves the filing call had no effect. Any other
    failure after it was sent is reported as unconfirmed, after reading the estado, and never
    resent. The audit carries rut, period, duration and folio only.
  - Refuses a representing pointer, a Vigente período and a período without propuesta.
- Types `F29SubmitPreview`, `F29SubmitResult`, `F29Desacuerdo`, `F29MotivoDesacuerdo`, and the
  error class `F29RechazoError` (a `F29Error`, kind `sii_error`).

### Fixed

- **The protocol-7 GWT encoder shares cached boxes as the client JRE does (#161).** Equal
  `Boolean`s, and equal `Byte` / `Short` / `Integer` / `Character` in -128..127, are one object,
  written once and then back-referenced. Without it a rebuilt request carried the right values
  but not the browser's bytes.
- `parseDatosCntrNow` reads `atributos` (`atrCodigo`, `fechaInicio`, end markers); a changed
  shape degrades to `null` and never costs the identity read.

## 0.14.0 — 2026-10-21

### Added

- **`f22Terceros` / `f22TercerosDetalle` (#183).** The declaraciones juradas third parties filed
  about the taxpayer, from SII's `djconsultarentaui` facade (contract in
  `docs/sii-contract/f22.md` « Terceros »).
  - `f22Terceros({ anio })` makes one `getAgenteRetenedor` call and returns
    `{ rut, anio, declaraciones: [{ dj, titulo, filas }] }`, the per-DJ aggregate rows.
  - `f22TercerosDetalle({ anio, dj, pagina? })` returns `{ registros, paginas, paginasLeidas,
    filas, paginasConError, incompleto }`. It reads every page of 10, paced and capped at 30, or
    the one asked for.
  - A failed page lands in `paginasConError` and the others are kept.
  - Rows are mapped from SII's render grid by header path, as
    `{ folio, declaranteRut, declaranteNombre, fechaPresentacion, estado, origen, campos }`.
    A changed grid shape throws "Scraper roto" (`F22Error`, kind `sii_error`).
  - Both refuse a representing `operate` pointer before any call.
- Types `F22Terceros`, `F22TercerosDetalle`, `DeclaracionTercero`, `FilaTercero`,
  `CampoTercero`, `ValorTercero`.

### Fixed

- **The self entry of the operable set keeps the nombre from `DatosCntrNow` (#186).** On a
  persona login, `getDcvEmpresasAutorizadas` lists the account with no razón social, and that row
  replaced the name with the RUT. A represented empresa's entry is unchanged: SII sends no razón
  social for it either.

## 0.13.0 — 2026-10-19

### Added

- **`SII_HOME` (#164).** `siiDir()` returns `$SII_HOME` when it is set to an absolute path, and
  `~/.sii` when it is unset or empty. The fs store (session, `operate` pointer, rejection latch),
  `FileAuditSink` and `documentosDir()` all derive from it. A relative or `~` value throws a
  `ValidationError` (kind `validation`) naming the variable.

### Changed

- **Breaking (`./node` subpath): `SII_DIR` → `siiDir()`, `DOCUMENTOS_DIR` → `documentosDir()`.**
  Both read the environment when called, never at import, so a bad `SII_HOME` reaches the
  surface's error handler instead of crashing the import. The main barrel still reads no
  environment (ADR-016 amendment).
- **`createNodeRuntime` builds a default only for a seam not overridden.** Supplying your own
  `store` and `audit` no longer reads `SII_HOME` at all.

## 0.12.2 — 2026-10-19

### Fixed

- **`logout` reported a false `www2Closed: true` (#146).** `/app/session/close` answers `307` to
  Clave Única's logout, so the old landing-URL test read "closed". Yet the pre-close cookies
  still pass `/app/session/status`, after that close AND after `autTermino.cgi` (observed
  2026-10-19): SII does not revoke the www2 app session. `www2Closed` is now proven like
  `serverClosed` (#135): the pre-close cookies, restored into a fresh session, must be refused
  by the layer's own liveness read.
- **With a www2 layer, `logout` could not close the classic session (#146).** The www2 close
  deletes the classic cookies (`TOKEN`, `CSESSIONID`, `NETSCAPE_LIVEWIRE.*`), and the classic
  close ran on the same jar after it. Each close now runs in its own session restored from the
  pre-logout cookies.
- **`Www2SessionError` and the www2 OAuth-timeout message named `sii auth login --www2`**, which
  0.11.0 removed, and called the login "pendiente" (#151). They now name the MCP's `auth_login`
  with `www2: true`. The kind stays `www2_session_required`.

### Added

- **`AuthLogoutResult.www2ValidUntil`** (optional). It is set when a www2 layer was stored, its
  close is not proven, and its stored expiry is still ahead: the time the layer stops working.
- **`testing.seedSession(runtime, { www2 })`** also stores a www2 layer, for surface tests.

## 0.12.1 — 2026-10-18

### Fixed

- **`logout` reported `serverClosed: false` over the HTTP driver although SII closes the
  session (#135).** `autTermino.cgi` answers `200` on its own path and navigates by JS
  (observed 2026-10-19), so the old "left the logout path" test always read false. After the
  close GET, `logout` now restores the PRE-logout cookies into a fresh session and asks Mi
  SII. A login-wall landing proves the close. Still best-effort: the local wipe always runs.

### Changed

- **The `logout` audit receipt is `result: "ok"` only for a proven server close**, and
  `"local_only"` otherwise. A consumer that counted every logout as `ok` sees the new value.
- **`testing.FakePortalDriver`:** a session script accepts `gotoLanding(url)` to script
  per-URL landings, for server state that changes mid-test. It is additive and optional.

## 0.12.0 — 2026-10-18

### Added

- **`classifyError(error)` (ADR-012 amendment, #134)** returns an `ErrorInfo`:
  `{ type: ErrorKind, reason?, codigo? }`. The `type` is a stable kind name, never a class name:
  `login_rejected`, `login_blocked`, `login_queued`, `login_failed`, `not_authenticated`,
  `session_expired`, `www2_session_required`, `rate_limited`, `validation`,
  `credential_not_found`, `browser_required`, `unexpected_response`, `sii_error`,
  `unexpected`. `reason` / `codigo` ride on every `login_*` kind and no other.
  `login_rejected` uses the latch's own rule, so it always means "the latch is now set". Both
  surfaces build their error output from it, and a library consumer can branch on the same
  kinds.

### Fixed

- **A dead session read as live over the HTTP driver (#139).** Mi SII answers a dead jar with
  `200` and a page whose only content is a JavaScript `location.replace()` to the login, so the
  URL check never saw `LOGIN_HOST`. Every credential login's probe answered
  `already_authenticated` without minting, and an unattended caller could never recover.
  - `fetchWithJar` now recognises that page (`loginStubTarget`: a small 2xx HTML page holding
    nothing but one navigation, to `LOGIN_HOST`) and reports the login URL as the landing, so
    every primitive raises `SessionExpiredError`.
  - The login probe needs positive proof: a session is live only when Mi SII serves the
    principal's `DatosCntrNow`.

### Changed

- **`whoami` and `statusRefresh` raise different errors.**
  - A login landing raises `SessionExpiredError`, a subclass of `NotAuthenticatedError` (it was
    the parent class).
  - A Mi SII page without `DatosCntrNow` and without a bounce raises `UnexpectedResponseError`.
    It was `LoginFailedError`, which wrongly read as a failed login. `LoginFailedError` stays on
    the login path.
  - A consumer that caught `LoginFailedError` around `whoami` / `statusRefresh` must now catch
    the new class.

## 0.11.0 — 2026-10-18

### Added

- **`HttpPortalDriver` (ADR-027, #131)** — every `PortalSession` primitive over Node `fetch`
  and an in-house cookie jar, which (de)serialises to Playwright's `storageState` shape, so a
  session minted by either engine restores in the other. The login is the hand-built
  five-field POST that SII's page computes; success is decided by the session cookies plus the
  body's navigation off the login host, because SII answers `200` on both success and
  rejection. Queue-it's waiting room raises `LoginQueuedError` (never retried).
- **`Runtime.browser`** — the optional, lazy Playwright engine, used only by the tasks that
  run SII's own page JS (BTE `list`, the MIPYME/DTE tasks). `createNodeRuntime` wires it; a
  hand-built `Runtime` without it makes those tasks raise `BrowserRequiredError`, which names
  the install. Internally, the Mi SII identity is now parsed from the page's inline JSON literal
  (zod-validated) instead of `session.evaluate`, so it works on either engine.
- **Typed login failures (#129).** `LoginFailedError` carries `reason: 'wrong-clave' |
  'unknown'` and `codigo` (SII's message code). Only the observed wrong-Clave code classifies
  as `wrong-clave`; anything else is `unknown`, the safe direction.
- **Non-interactive login (ADR-028, #133).** `suppliedClaveLogin(runtime, {rut, clave,
  source: 'env' | 'stdin'})` and `unblockLogin(runtime, {rut?})`, both exported only from the
  CLI-only `@albertomarturelo/sii-core/cli` subpath (a test asserts the main barrel lacks them).
- **The rejection latch** (`auth/login-block.ts`, `~/.sii/login-blocked.json`, one `{rut, at,
  codigo}` entry per RUT, no secret). Any SII error page with a código trips it, from any Clave
  source; Queue-it, timeouts and network errors never do. While set, env/stdin/keyring logins
  for that RUT raise `LoginBlockedError` (a `LoginFailedError`) without contacting SII. A fresh
  console or browser login for that RUT clears it, as does `unblockLogin`.
- **`AuthStatusLocal.loginBlocked`** — the latch, reported by `authStatus`, so a caller checks
  it before deciding to log in.
- **`source` on every `auth_login` audit receipt** (`env | stdin | keyring | console |
  browser`), never the value; a latch refusal is `result: 'blocked'`.

### Changed

- **`createNodeRuntime().portal` defaults to `HttpPortalDriver`**; Playwright moved to
  `Runtime.browser`. A consumer that injects its own `portal` and expected it to run page JS
  must now also supply `browser`.
- **Every credential login is RUT-aware.** A live session for a different RUT raises
  `ValidationError` instead of answering `already_authenticated` as the wrong account.
- `AuthLoginResult.reason` gains `env_login` and `stdin_login`.

## 0.10.0 — 2026-09-12

### Added

- **The www2 APP SESSION — a second cookies-only layer (#116, ADR-026).** SII's newer apps
  on `www2.sii.cl/app/*` (and their `/app/<name>-api/*` JSON facades) are **not** authorized
  by the classic `.sii.cl` cookies this library has always captured — those reach www1, www3,
  www4 and loa, but every `cte-api` call answers a bare `401`. The layer is minted by an
  OAuth2 code flow at SII's own `oauthsii-v1` page, so `login(runtime, { www2: true })` runs
  it as a second **headed** login: the user types the Clave into SII's page (reCAPTCHA
  Enterprise gates it — there is no headless variant, by decision), and only cookies are kept.
  The classic jar is snapshotted **before** that step, because the OAuth page deletes the
  classic cookies from the browser context on mount, and merged with the www2 cookies
  (`name+domain+path`) into the same session file. Verified live 2026-09-12.
- **`portal/www2-session.ts` — the shared app-session read.** `readWww2Session(session, url)`
  replays the SPA's own liveness call (`GET /app/session/status`) and returns its `userId`,
  which keys every `/app/<name>-api/*` path **verbatim** (the canonical RUT, observed). Every
  www2 facade reads it first; a new www2 app reuses it instead of inventing a warm-up.
- **`Www2SessionError`** — a `NotAuthenticatedError` subclass, **distinct from
  `SessionExpiredError`**: the classic Mi SII session may be perfectly alive while the www2
  layer is missing, and the fix is a login (`sii auth login --www2`), never a retry.
- **Carpeta Tributaria — the live `instituciones` catalog (#110).** `carpetaInstituciones`
  returns SII's own list of destination institutions (the `enfinCodigo` the Regular carpeta's
  `/generar` demands): a bare JSON array validated with zod at the boundary, rows projected
  alias-tolerantly, all **8 observed keys** curated (`codigo`, `descripcion`, `abreviacion`,
  `tipo`, the institution's canonicalised `rut`, `vigenteDesde`, `vigenteHasta`). **No catalog
  is hardcoded** — the codes drift, and a hardcoded one had already gone stale. `codigo` stays
  a **string compared verbatim**: live, zero-padded (`"016"`) and unpadded (`"1005"`) codes
  coexist. `resolveInstitucion` validates a caller's choice against the live list and names the
  valid codes on a miss, before any `/generar` round trip. Session-keyed; 67 rows live 2026-09-12.
- **`UnexpectedResponseError` (#111/#112)** — an authenticated `requestJson` whose body is
  neither JSON nor the login wall now raises this instead of a misleading "session expired".
  It carries the endpoint, status, content-type and the first ~80 chars of the body verbatim,
  so a SII quirk is distinguishable from a dead session without a second round trip. Observed
  on the cte-api `obtenerValorParametro`, which answers `200 text/plain` to a LIVE session.
- **`assertOperatingSelf(runtime, mkError)`** (`auth/session.ts`) — the session-keyed guard
  that rejects a representing operate pointer before a session is opened, now shared: the
  surface supplies its own typed error and wording. `f29` and `bte` keep their private copies
  until their next touch.
- **`HOSTS.portalApp`** (`www2.sii.cl`) plus the app page and session-close constants.

### Changed

- **Additive fields on returned objects** (no consumer break): `AuthStatusLocal` gains
  `www2: { authenticated, expiresAt }`, decided locally from the layer's stored cookie expiry;
  `statusRefresh` now returns `AuthIdentityRefresh` (the identity plus the layer read **live**);
  `AuthLogoutResult` gains `www2Closed`. `login` takes an optional second argument
  (`LoginOptions`). `logout` best-effort closes the www2 session before the classic one.
- **The login receipt records the outcome, not the probe.** The warm-session check no longer
  audits: with `--www2` on a warm classic session that lacks the layer, the probe hits and the
  browser still opens, so the log used to carry a false `already_authenticated` receipt
  alongside the real `browser_login` one (ADR-004: the log records what happened).

### Fixed

- **The www2 layer's expiry is read from any `X-SII-STATE-*` cookie, not a fixed name.** The
  state cookie's suffix **varies** — a spike saw `X-SII-STATE-CT`, the first real login
  `X-SII-STATE-CL`, alongside the literal `X-SII-STATE-TYPE`. Keying on one name returned
  `null`, so the layer reported no expiry. The maximum expiry across them is used, so a
  session-scoped `-TYPE` cannot mask the dated one.

## 0.9.0 — 2026-09-09

### Breaking (type-level only)

- **`Runtime.secrets` is now a `SecretReader`** (`Pick<SecretStore, 'get'>`), no longer a
  full `SecretStore`. A consumer that *supplies* one is unaffected — a `SecretStore` is
  assignable to a `SecretReader`. A consumer that *called* `runtime.secrets.set(…)` or
  `.delete(…)` from a task no longer compiles, which is the point: storing the Clave is
  the user's own act with their own tool, so no task can write to the keyring even by
  mistake (ADR-025). `secrets` was never wired by any default runtime before this release,
  so no shipped code path changes.
- **`AuthLoginResult.reason` gains `'keyring_login'`.** An exhaustive `switch` over the
  union needs the new arm.

### Added

- **`keyringLogin` — the Clave from the OS keyring, for an explicit login only (#101,
  #105, ADR-025).** Resolves the `SecretStore` backend ADR-006 left open. Exported from
  the **CLI-only `@albertomarturelo/sii-core/cli` subpath**, never the main barrel — a test
  pins that neither Clave-handling task (`consoleLogin`, `keyringLogin`) is reachable from
  `@albertomarturelo/sii-core`, which is all the MCP server imports. Looks the entry up under
  service `sii` with the RUT as username, tried canonical → dotted → body-only (the keyring
  is populated by hand, so the code adapts to the human); SII always receives the canonical
  RUT. Mod-11 runs **before** the keyring is touched. Then it is `consoleLogin`'s flow:
  **ONE attempt, never retried** (a stale entry must not become a lockout, ADR-004), a
  cookies-only session, the Clave discarded with the frame. **No automatic re-login** — a
  task that meets `SessionExpiredError` still says "ejecuta `sii auth login`"; the
  alternative was considered and rejected in ADR-025 as the shape that turns one stale entry
  into a locked account.
- **Read last.** The credentials reach the shared `credentialLoginFlow` as a thunk, so the
  keyring is consulted only after the live-session probe misses — an already-authenticated
  user never triggers a keyring-unlock prompt for a value nobody will use. `consoleLogin`
  passes a resolved thunk; its behaviour is unchanged.
- **`KeyringSecretStore`** (`./node` subpath) over **`@napi-rs/keyring` `2.0.0`, pinned
  exactly** — Secret Service on Linux, Keychain on macOS, a prebuilt N-API binding imported
  LAZILY so composing a runtime loads no native module. It is **not a `createNodeRuntime`
  default**: the MCP server builds from that same function, so a default would have handed
  it a live keyring reader. The CLI's composition root wires it explicitly; `createNodeRuntime().secrets`
  is asserted `undefined`. A failed native import raises its own actionable error (naming
  `--console`) instead of collapsing into "no entry", which would have sent the user off to
  re-store a Clave they already stored; entry-level failures (missing, locked, no Secret
  Service) still read as `null`, so no wording about an entry leaks.
- **`testing.InMemorySecretStore`** — the keyring stand-in, so a test never reads the real
  one. **`CredentialNotFoundError`** now carries the exact `secret-tool` (Linux) and
  `security add-generic-password` (macOS) invocations that store the entry.

### Notes

- The audit receipt for a keyring login records `reason: 'keyring_login'` and the RUT —
  never the Clave (tested against the serialised receipt). The persisted session is
  cookies-only, exactly `{rut, cookies, savedAt}` (tested).
- `SecretReader` is referenced by the public `Runtime` type but not yet re-exported from
  the main barrel; a consumer typing an override by name should import `SecretStore`, which
  is assignable. Worth exporting in a follow-up.

## 0.8.0 — 2026-09-09

### Added

- **The Portal MIPYME DTE surface — borradores, preview and emitted documents (#90, #91,
  ADR-023).** SII's own FREE facturación portal (`Portal001` CGIs), reached with the Clave
  alone. New tasks: `dteEmpresas`, `dteBorradorList`, `dteBorradorSave`,
  `dteBorradorDelete`, `dtePreviewPdf`, `dteEmitidos`, `dtePdf`, plus `TIPOS_DTE` and
  `MAX_ITEMS`. DTE **33** and **34** wired; more types arrive as a `--tipo` parameter, not
  as new verbs (ADR-024).
- **BORRADORES ONLY — emission is deliberately out of scope (ADR-023).** Signing on this
  portal is SERVER-SIDE (`mipeGenXMLFirma.cgi`, no certificado digital required), so a
  Clave alone would be enough to issue a legally binding factura. `mipeGenXMLFirma.cgi` is
  never called from this codebase, and a test asserts its absence from the compiled output.
  Everything needed to *prepare* a document is automated; the one irreversible click stays
  with a human in SII's own UI, one navigation away from any borrador this writes.
- **A third authorization mode: EMPRESA-KEYED (ADR-023).** Besides body-RUT (RCV) and
  session-keyed (F22/F29/BTE), the MIPYME portal keeps its OWN authorized-empresa list
  (`mipeSelEmpresa.cgi` — the empresas that registered this user as *usuario autorizado*),
  which is neither the operate pointer's operable set nor the session principal. `empresa`
  is validated against that LIVE list and re-selected before every operation, since the
  choice scopes the form, the borrador CRUD and the listing. An unknown RUT fails with the
  available list.
- **Single-empresa accounts resolve instead of failing (#95).** Such an account gets no
  chooser at all — SII answers a JS launcher — so the empresa is read off the form's DTE
  header box and nothing is POSTed. `parseChooser` returns a `launcher` / `chooser` /
  `sinAutorizacion` shape rather than assuming a `<select>`.
- **SII's own validator judges the document, in-page, before anything is POSTed
  (ADR-023).** The factura form ships `validaFacEx()`; it is run via `evaluate` with
  `window.alert` captured, and its Spanish refusals surface VERBATIM (ADR-004). It produces
  exactly the refusals the server would bounce, so an invalid document never costs a round
  trip — posting past it was observed to redirect back to the form with the same alert.
- **A draft is a write, but not a destructive one (ADR-023).** `dteBorradorSave` is
  reversible and legally inert, so it carries no double-entry confirm and no
  `destructiveHint` — that ceremony (ADR-017) is for the irreversible step. The DELETE is
  gated instead.
- **The preview PDF and the emitted document follow the ADR-022 descriptor contract.**
  `mipePreView.cgi` (stamped "VISTA PREVIA · DOCUMENTO NO VALIDO", no folio) and
  `mipeDisplayPDF.cgi?DHDR_CODIGO=` are fetched with `requestBinary`, written through
  `FileSink`, and the task returns `{path, archivo, bytes, …}` — never the bytes. The local
  filename is composed here: SII's `Content-Disposition` carries only the RUT.
- **`PortalSession.requestForm`** now backs the borrador CRUD (`mipeGrabaBorrador` /
  `mipeEliminaBorrador`, `ES_BORR=TRUE`); the borradores listing is a bare JSON array on
  www4 with no SDI envelope, and the emitted listing is ISO-8859-1 HTML whose rows are
  MALFORMED — SII never closes the receptor cell — so it is parsed by anchor + `<td` split,
  never with a strict parser.
- **PII posture.** Curated rows, **NO `raw`** anywhere on this surface (a row is counterparty
  identity, ADR-004). The audit records the empresa RUT, the borrador id or folio and row
  counts — never the counterparty, the amounts or free text.

### Fixed

- **`parseEmitidas` no longer drops blank cells before mapping the row by index (#92).** A
  `PRV` (vista previa) document has no folio, so its folio cell comes back blank; filtering
  it slid every later column one place left — fecha into folio
  (`Number('2026-09-08')` ⇒ `NaN` ⇒ `null` once serialised), monto into fecha, estado into
  monto — producing a plausible row with the values under the wrong names and raising
  nothing. Cells now map positionally, a blank one reads as `null`, and a row whose cell
  count is not EXACTLY the observed seven raises "scraper roto" (exact rather than a
  minimum: a blank cell *before* the receptor RUT shifts the row just as badly). `cellText`
  folds `&nbsp;` into whitespace so a spacer-only cell is a blank cell. Shipped unreleased,
  so no published version carried the mislabelling.

### Changed

- **Surfaces are named by SII artifact (ADR-024).** The MIPYME work landed under a
  `factura` verb and was folded into `dte` before release: a factura is DTE 33, and the
  artifact already had a verb. `portal/factura.ts` → `portal/dte-mipyme.ts`,
  `tasks/factura.ts` → `tasks/dte.ts`. Nothing published ever exposed `factura`, so this
  breaks no consumer. `ROADMAP.md` § "Where a new surface goes" is now the placement table
  a new verb is checked against.

## 0.7.0 — 2026-08-31

### Breaking

- **`PortalSession` gains `requestBinary`.** A consumer that implements the
  `PortalSession` interface itself (rather than using the Node default driver) must add
  the method. The Node adapter, the fake session and both surfaces already do. Type-level
  only — no behaviour changed for consumers using `createNodeRuntime`.

### Added

- **`f29Pdf` — download the filed F29 as a local PDF (#80, ADR-022).** New task
  `f29Pdf(runtime, { periodo, tipo?, directorio, folio? })` returning `F29PdfResult`. Two
  artifacts, both plain authenticated GET servlets under `www4.sii.cl/rfiInternet/`:
  `compacto` (the form as SII prints it — and **the payment receipt** when the período was
  paid: its stamp reads "RECIBIDA Y PAGADA POR INTERNET", with banco / medio de pago /
  fecha), `solemne` (the Certificado de Declaración), or `ambos`. The `codInt` the servlet
  demands is the `codigo` field `getDeclaracionConEstados` already returned, so one
  existing JSON call yields both the folio and its authorization token — **no GWT-RPC and
  no SPA warm-up** (unlike Fase 2's `formCompleto`, which bounces a live session to the
  login wall). **Session-keyed** (ADR-005): no `--rut`; a representing operate pointer is
  rejected up front.
- **The document output contract (ADR-022, amends ADR-012).** The task writes the bytes to
  disk and returns a DESCRIPTOR — `{tipo, path, archivo, bytes, contentType}` — never the
  bytes and never base64: these PDFs are PII-dense (razón social, domicilio, full financial
  position) and their contents must stay out of the LLM's context (ADR-006). Success is
  decided by `content-type` + the `%PDF-` magic, **never by HTTP status** — SII answers 200
  for its own error page AND for the login-wall bounce. A per-artifact refusal is captured
  verbatim in `documentosConError` with `incompleto: true` and does not discard a sibling
  already written (CONVENTIONS' fan-out rule); only an all-artifacts failure throws. The
  audit receipt records rut / período / folio / tipos — not the destination path, not the
  contents.
- **`PortalSession.requestBinary` seam** — an authenticated request whose body is taken
  UNDECODED (`Uint8Array`, keeping the pure barrel Node-free). Text decoding would corrupt
  a PDF irreversibly, so this is a distinct primitive rather than a flag on `requestText`.
  Login-wall detection is URL-based, as in `requestForm`/`requestText`.
- **`FileSink` seam + `NodeFileSink`** — writes a produced document (`mkdir -p`, mode
  **0600**, leading `~` expanded). `Runtime.files` is **OPTIONAL** (like `secrets`), so an
  embedded consumer injecting its own seams (ADR-016) is not forced to supply one; a task
  that needs it and finds it missing raises an actionable error. `createNodeRuntime` always
  wires the default.
- **`DOCUMENTOS_DIR`** exported from the `./node` subpath (`~/.sii/documentos`) — the
  destination is a required task argument, since the pure core cannot know `$HOME`, and each
  surface applies the default.
- **`testing.InMemoryFileSink`** — records what would have been written, so tests touch no
  filesystem.
- Surfaced as `sii f29 pdf <periodo> [--tipo compacto|solemne|ambos] [--out <dir>]
  [--folio <n>]` and the MCP `f29_pdf` tool (`readOnly`), whose description states that the
  file holds tax PII and that its contents are deliberately not returned. The surface tipo
  list has one owner (`F29_PDF_TIPO_ARGS`) so the CLI option list and the MCP zod enum
  cannot drift.

## 0.6.0 — 2026-07-04

### Added

- **`rcvListAll` — single-session RCV detalle fan-out (#77).** New task
  `rcvListAll(runtime, { periodo, side, rut? })` returning `RcvDetalleAll`: every
  RCV document of a período+lado in ONE session — `fetchRcvResumen` enumerates the
  present DTE types, then `fetchRcvDetalle` per type, flattened (each
  `RcvDetalleAllDoc` carries its `codigoTipoDoc`). A consumer gets one flat "todos
  los documentos" table without opening N browser sessions (ADR-003). **Body-RUT**
  (`--rut`/operate selects a represented empresa, like `rcvList`), paced between
  POSTs (ADR-004). **Per-type resilience** (mirrors `f22Historial`): a per-type
  `RcvError` is captured in `rejectedTypes` and flips `incomplete: true` while the
  other types still return; a session-level error (`NotAuthenticated`/
  `SessionExpired`) still aborts. Never retries a rejected type. One audit receipt
  (`rcv_detalle_all`, rut/periodo/side/count — no PII).
- Surfaced as `sii rcv all <periodo> [--venta] [--rut]` and the MCP `rcv_all` tool
  (`readOnly`); the CLI human render tags each row with its `tipo` and prints a
  `⚠ Resultado incompleto` line listing the rejected types.

## 0.5.0 — 2026-07-03

### Added

- **`peticionesList` — peticiones administrativas via GWT-RPC (#74).** New task
  returning a taxpayer's SISPAD administrative requests with their state timeline
  (número, materia, estado actual, and per transition the fecha + SII's verbatim
  note). **Body-RUT** (operable-set gate, like RCV). The FIRST GWT-RPC surface: a
  cold authenticated POST to `www3.sii.cl/sispadinternet/peticion` decoded in-house
  (`portal/gwt.ts`, schema-directed — the field layout derived from the compiled
  permutation, `gwt-schema.ts`). PII: NO `raw`, tight allowlist; the audit records
  only the read (rut + count). Live-validated end-to-end (ADR-020).
- **`PortalSession.requestText` seam** — an authenticated raw-body GET/POST → text,
  the peer of `requestPublic`; the transport behind GWT-RPC read facades (ADR-020).

## 0.4.0 — 2026-07-03

### Added

- **`whoami` — the authenticated account's own identity (#70).** New task
  `whoami(runtime)` returning `AuthWhoami` (`rut`, `accountType`, `nombre` =
  razón social for an empresa / full name for a persona, `email`). Read live from
  the session principal's `DatosCntrNow` — **session-keyed** (ignores the operate
  pointer). The audit records only that a read happened (rut), never the razón
  social / email VALUES (PII off the receipt, ADR-006). Live-validated (CLI + MCP).
  Surfaced as `sii whoami` and the MCP `whoami` tool (whose description declares
  the PII exposure to the model). Domicilio (from `direcciones[]`) is a follow-up.

## 0.3.0 — 2026-07-02

First release on the **public npm registry** under `@albertomarturelo/sii-core`
(ADR-018 / ADR-019). Prior `0.1.0` / `0.2.0` were private on GitHub Packages.

> **Note on `bteEmit`:** the emission *preview* (`bteEmitPreview`) is live-validated;
> the final issue POST in `bteEmit` is coded to a real capture but **not yet
> live-validated end-to-end** and is guarded behind explicit confirmation — treat it
> as experimental until #62 lands.

### Changed

- **Renamed `@altumstack/sii-core` → `@albertomarturelo/sii-core`, now MIT-licensed
  and published to the public npm registry** (ADR-018, ADR-019). Consumers install
  with a plain `npm install @albertomarturelo/sii-core` — no GitHub Packages token or
  `.npmrc` scope mapping. The earlier `0.1.0` / `0.2.0` releases were private on GitHub
  Packages under the old scope (ADR-015; superseded).

### Added

- **BHE emission — the first WRITE surface (`bteEmit` / `bteEmitPreview`, ADR-017).**
  Issue a Boleta de Honorarios Electrónica: `bteEmitPreview` runs SII's flow to the
  confirmation step and returns the server-computed retención/líquido WITHOUT issuing;
  `bteEmit` issues and returns the código de barras (folio) + PDF URL, with an optional
  email send. Session-keyed (rejects a representing pointer); local validation (Mod-11
  receptor, positive monto, ±3-month date, region/comuna) before any session; the audit
  receipt carries the folio but never the receptor / monto / glosa. Retención is
  server-side (the emitter reads the vigente rate from the form, never a hardcoded table).
- **`PortalSession.requestForm`** — an authenticated `x-www-form-urlencoded` POST
  from the logged-in session (cookies ride along), returning the decoded text body.
  The primitive behind the legacy HTML write flows (BHE emission, ADR-017); the
  authenticated peer of `PublicRequest.form`. Login-wall detection is URL-based
  (landing on `LOGIN_HOST` → `SessionExpiredError`), since an HTML body is expected.
- **`portal/bte-comunas`** — the SII region/comuna code table (16 regiones / 346
  comunas), ported verbatim from `GLB_comunas.js`, for local region-comuna validation.

## 0.2.0 — 2026-07-02

### Breaking

- **`createNodeRuntime` moved to the `@altumstack/sii-core/node` subpath**
  (ADR-016). The main barrel is now statically pure — importing it evaluates
  no `node:*` module and no playwright, so tasks/primitives work in any
  bundled/sandboxed context. Update:
  `import { createNodeRuntime } from '@altumstack/sii-core/node'`.
- **`playwright` is now an OPTIONAL peer dependency** (was a hard dependency).
  Only the default `PortalDriver` needs it, and it is loaded lazily on first
  use. If you drive the default driver, install it yourself
  (`npm i playwright` + `npx playwright install chromium`); if you inject your
  own `PortalDriver`, you no longer need bundler stubs or
  `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD`.

### Fixed

- `f29Overview` with no arguments no longer fails with a cryptic
  `ValidationError` (the MCP `f29_overview` tool used to send empty strings):
  it now defaults to the current calendar year to date, resolved through the
  injected `Clock`.

### Changed

- **`f29Overview` owns the range policy** (`{ desde?, hasta?, anio? }`): `anio`
  — or a bare-`YYYY` `desde` — means the whole calendar year (an explicit
  `hasta` may narrow it); `desde` (YYYY-MM) alone means that single month;
  nothing means the current year to date. The CLI and MCP pass their raw
  arguments through, so both surfaces share one semantics. Existing
  `{ desde, hasta }` calls behave as before.

### Internal

- `portal/f22` split into per-view modules (`declaraciones` / `grid` /
  `observaciones` / `historial` over a `shared` wire layer); the module barrel
  re-exports the same names, so the public surface is unchanged.

### Added

- `createNodeRuntime(overrides?: Partial<Runtime>)` — any seam replaceable
  while keeping the other Node defaults.
- The Node default adapters are exported from `./node`: `SystemClock`,
  `FileKeyValueStore`, `FileAuditSink`, `PlaywrightPortalDriver`, `SII_DIR`.
- `sideEffects: false` — the package is tree-shakeable.
- **`format` helpers** — `formatMoney` (es-CL thousands, `—` for null) and
  `formatRut` (canonical → dotted display form), plus `describeOperating`
  (the shared `Operando como …` line, next to `formatOperableEntry`). The CLI
  and MCP consumed verbatim private copies of all three; now every consumer
  shares one rendering.

## 0.1.0 — 2026-06-30

Initial published release (private, GitHub Packages). Renamed from the in-repo
workspace package `@sii/core` (ADR-015).

### Added

- **auth** — browser cookies-only login, console login (`@altumstack/sii-core/cli`
  subpath), logout, local + refresh status; `withSession` session-acquisition
  primitive.
- **identity / operate** — single-account, operate-centric model (ADR-005):
  operating RUT resolution (`--rut` > pointer > self), operable set.
- **read surfaces** — `rcv` (summary/list, body-RUT), `f22`
  (status/formulario/observaciones/historial, session-keyed), `f29`
  (formulario/overview/status, Fase 1 SDI-JSON, session-keyed), `bte`
  (list, session-keyed), `dte` (authorized, public/login-free).
- **seams** — `PortalDriver` (+ `requestPublic`), `SecretStore`,
  `KeyValueStore`, `AuditSink`, `Clock`, with Node default adapters
  (`createNodeRuntime`) and in-memory fakes for tests.
- **primitives** — `rut` (Mod-11), `periodo` (YYYYMM) + `anio` (YYYY),
  `config` (prod hostnames + rate limits), append-only `audit`.
