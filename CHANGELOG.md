# Changelog

Release history of the **sii** monorepo. The three published packages —
[`@albertomarturelo/sii-core`](packages/core), [`@albertomarturelo/sii-cli`](packages/cli)
and [`@albertomarturelo/sii-mcp`](packages/mcp) — move in **lockstep**: one version, one
tag, one npm publish (ADR-021). This file is the release-level view; the per-package
detail lives in each package's own changelog:

- [core](packages/core/CHANGELOG.md) — the domain engine (tasks, seams, portal facades)
- [cli](packages/cli/CHANGELOG.md) — the `sii …` terminal surface
- [mcp](packages/mcp/CHANGELOG.md) — the stdio MCP server

The project is pre-1.0, so MINOR bumps may carry breaking changes (pin, or use `~`).
Every decision behind a release is recorded as an ADR under
[`docs/decisions/`](docs/decisions/_index.md); the surface checklist is
[`docs/ROADMAP.md`](docs/ROADMAP.md).

## Unreleased

<!-- One line per user-visible PR, written in that PR (CONVENTIONS, ADR-021 amendment). Start
     a breaking one with **Breaking**. Any Added / Removed / Breaking line makes the next
     release a MINOR. The release commit turns this list into the version's sections here and
     in each package's changelog, and leaves only this comment; release.yml refuses a tag
     while an entry remains. -->

## 0.34.0 — 2026-12-29 — De un tirón

A minor release: a long declaración jurada de terceros is read by ranges of pages, not page by page.

**Added: a range of pages in `f22 terceros` (#310, PR #353).** A DJ comes in pages of 10 rows. A call
reads up to 30 of them, and what was past that had to be read one page per call.
- `--desde-pagina` / `--hasta-pagina` (`desdePagina` / `hastaPagina`) read a range, both ends
  included; either one works alone. At most 30 pages per call, counted from the start of the range.
- `siguientePagina` says where to go on when that limit cut the read, and is `null` otherwise. It
  never points at a page SII just failed: those are in `paginasConError`.
- On a session restored without a login, a range reads your own name from Mi SII once. A call per page
  read it every time, so 10 pages cost 11 requests instead of 20.
- `--human` now says which pages are left even when one of them failed.

A MINOR: one Added line. Nothing breaks: `--pagina` and the full read answer as before.

## 0.33.0 — 2026-12-28 — La materia

A minor release: the materias you can choose for a petición administrativa, and peticiones that keep
working after SII redeploys their app.

**Added: `peticiones materias` (#191, PR #351, ADR-020 amendment).** SII's form for a new petición
asks for a materia from a long list, and many common requests have no obvious one.
- `sii peticiones materias` / `peticiones_materias` / `peticionesMaterias` return that list, `codigo`
  and `glosa`, in SII's order, so an assistant can recommend one, or say that none fits.
- A public catalog, but SII serves it only to a session. It is about no RUT: there is no `--rut`.
- Read only: it does not file a petición.

**Fixed: `peticiones list` and the peticiones of `alertas` recover from a SII redeploy (PR #351,
ADR-020 amendment).** SII identifies its service with a key that changes when it redeploys the app.
The code meant to re-read that key waited for an answer SII does not send, so it could not run, and
both would have failed until a new version. Now the key is re-read from SII's own page and the read is
sent once more, only when the key changed. When the failure is SII's, you get SII's message instead
of « scraper roto ».

A MINOR: one Added line. Nothing breaks.

## 0.32.0 — 2026-12-28 — El mismo número

A minor release: a petición administrativa keeps one number through its whole life, and `alertas`
tells its whole history.

**Breaking: `numero` is the petición's own id (#191, PR #348, ADR-020 amendment).** It was the id of
the petición's latest estado, so it changed on every transition and one petición looked like several.
- `sii peticiones list` / `peticiones_list` / `peticionesList` return SII's id of the petición in
  `numero`. `alertas`' `peticion` is the same number.
- The `peticion:<numero>:<fecha>` ids of `peticion_estado` alertas change with it, once. The format
  and the `<fecha>` part are the same.

**If you store alerta ids or numbers**, on the first run after upgrading:
- a stored `<fecha>` equal to the new alerta's is the same alerta: replace the id, report nothing;
- a stored `<fecha>` that is an older step of the alerta's `timeline` is the same petición, moved
  on: report it, and replace the old record;
- anything else is new.

**Added.**
- `folio` on each petición of `peticiones list`: the one SII shows on screen (`null` when SII sends
  none).
- `timeline` on each `peticion_estado` alerta (PR #349, ADR-030 amendment): every step, newest first,
  with its full instant and SII's note, as `peticiones list` gives it; `null` on every other alerta.
  No request added. `--human` prints the earlier steps. The notes are SII's free text and may name a
  functionary or a third party: they never go to the audit log.

**Fixed.** A petición that arrives without its id is an error. It was skipped, which could read as
« no peticiones ».

A MINOR: one Breaking change and two Added lines.

## 0.31.0 — 2026-12-25 — Quién la usa

A minor release: `erut list` says who may use each e-RUT.

**The usuario de la cédula (PR #346, ADR-040 amendment).** Supermarkets and restaurants check the
e-RUT's bearer against their cédula de identidad and write that person's RUT on the factura (Res.
Ex. SII 121 of 2024, resolutivo 4°). With several cédulas, the list did not say whose each one was.
- `sii erut list` / `erut_list` / `erutList`: each cédula carries `usuarioNombre`, as SII writes it,
  and `usuarioRut`. `--human` prints them too.
- `null` means that SII sent none or that what it sent is not valid (a RUT with a wrong DV, a name
  whose own RUT is another), not that the cédula has no usuario. It never fails the list.
- It is personal data and can be a third party's: over the MCP it reaches the assistant. It never
  goes to the audit log or an error message. `erut pdf` is unchanged.

A MINOR: one Added line. Nothing breaks.

## 0.30.0 — 2026-12-24 — La cédula

A minor release: your e-RUT (cédula RUT electrónica), listed, downloaded and opened.

**`erut` (#343, PR #344, ADR-040).** Until now, getting your e-RUT meant a visit to SII's portal.
- `sii erut list` / `erut_list`: every cédula SII lists for the account, with serie, `estado`
  (`vigente`, `invalidada_por_contribuyente`, `invalidada_por_sii`), origen and fecha de emisión.
- `sii erut pdf` / `erut_pdf`: saves the PDF of a vigente one and returns its path, never its
  content. `--serie` picks one when there are several, `--out` (MCP `directorio`) the folder, and
  `--open` (CLI only) opens it in the system's viewer.
- The account's own e-RUT only: for an empresa, log in as the empresa. Read only: it never
  requests or invalidates a cédula.
- Core: `erutList`, `erutPdf` and their types, and `ErutError`.

**Fixed.** A request that SII bounces to its login on `zeus.sii.cl` is reported as
`session_expired`, as one bounced to `zeusr` already was.

A MINOR: one Added line. Nothing breaks.

## 0.29.0 — 2026-12-16 — Lo pendiente

A minor release: the Registro de Compras' other sections.

**`rcv --seccion` (#337, PR #339).** `rcv` read only the Registro section of the Registro de
Compras, so a factura still waiting for your acuse (Pendientes) was missing from it.
- `--seccion registro|pendiente|no-incluir|reclamado` on `rcv summary`, `list` and `all`;
  `registro` stays the default and its requests are unchanged.
- COMPRAS only: VENTAS has no sections in SII, and `--venta` with a section is a `validation`
  error, refused before contacting SII.
- The result names the section read (`seccion`), and each document carries `fechaAcuse` /
  `fechaReclamo`.
- MCP: `rcv_summary` / `rcv_list` / `rcv_all` take `seccion`. Core: `seccion` on `rcvSummary` /
  `rcvList` / `rcvListAll`, plus `RCV_SECCIONES` and the type `RcvSeccion`.

A MINOR: one Added line. Nothing breaks.

## 0.28.0 — 2026-12-16 — Lo presentado

A minor release: the F29 you filed, read back from SII, and the materia of a petición.

**`f29 formulario --presentada` (#333, ADR-039).** Until now `f29 formulario` gave SII's propuesta
only. With `--presentada` it reads the F29 as filed, from SII, by folio, over HTTP (no browser).
- Same shape as the propuesta: the códigos labeled and grouped, the remanente (77) included, an
  unknown código in `otros`.
- Plus SII's `estado` verbatim, `fechaPresentacion`, `corrigeFolio` (the folio a rectificatoria
  corrects), `total`, and `folios`: every folio of the período. `--folio` reads any of them,
  rejected ones included; the default is the vigente.
- It never reads the declarant's identity, RUT or IP, and never says whether it was paid.
- MCP: `f29_formulario` with `fuente: "presentada"` / `folio`. Core: `f29Presentada`.

**`alertas`: the petición's `materia` (#330).** A `peticion_estado` alerta carries SII's glosa of
the petición's materia (`null` when SII sends none, and on every other alerta), from the same read.

A MINOR: two Added lines. Nothing breaks.

## 0.27.0 — 2026-12-10 — El régimen

A minor release: `whoami` names the régimen tributario the way SII states it (#319).

**`regimen.regimenes`.** One entry per atributo whose code Mi SII itself paints as « Régimen
Tributario » (`R14A`, `S14B`, `CRRP`, `CS14`, `14D1`, `14TT`, `M14A`, `M14G`, from its own page
code), in SII's order, ended ones included.
- Each entry: `codigo`, SII's own `glosa`, `fechaInicio`, `activo` and a typed `id`.
- The `id` is set only where the code was observed live: `14D1` → `pro_pyme_general`. Every other
  code reads `id: null` and keeps its code and SII's label; nothing is guessed from the code.
- `[]` when the atributos were read and none is a régimen code; `null` when they were not read.
- `sii whoami --human` prints a « Régimen tributario » row with the régimenes in force.
- The F29 obligation (`obligadoF29Desde`) and `alertas` are unchanged.

A MINOR: one new result field (an Added). Nothing breaks.

## 0.26.0 — 2026-12-10 — El perfil

A minor release: a new verb, `profile`, reads what Mi SII registers for the account (#321, #320,
ADR-038), and `segundaCategoria` no longer reads « no » where SII states nothing (#318).

**`sii profile` (MCP `profile`).** The account's registration as Mi SII's home paints it, from
`CViewCarta.cgi` `opc=112` and, for the ended activities, `opc=21`: two paced SII calls,
browser-free.
- `direcciones`: each with its código de sucursal, SII's own `tipo` (code and label), calle,
  número, bloque, depto, villa, ciudad, comuna, región and `desde`, in SII's order. Casa matriz and
  sucursal are not told apart beyond SII's `tipo`, which is listed verbatim.
- `actividades`: SII's `glosa`, the `vigentes` and the `terminadas`, each with `codigo`,
  `descripcion` (the giro), `categoria` (SII's own), `afectaIva`, `fechaInicio` and `fechaTermino`.
  `terminadas` is `null`, with `errorTerminadas`, when its call fails: unknown, never « none ».
- Session-keyed: no `--rut`, and refused while operating as a represented empresa. Curated, with
  no `raw`: the owner's RUT, the rol, phones, mails and every third party (socios,
  representantes) stay out. It exposes the user's own domicilio, as its help and tool description
  say. Library callers may bound it with a `signal` (ADR-031).
- Checked live on an empresa and a persona account. A sucursal row and an ended activity row have
  not been observed yet: their shape comes from SII's own page code, and a mismatch is an error,
  never a guess.

**`regimen.segundaCategoria` is `null` when no `SGPE` is in force.** 0.25.0 answered `false` for an
empty atributos list and for an account whose only `SGPE` had ended; neither was ever observed, and
nothing there states the category. `false` now needs the read to state it: a primera-categoría
regime, or an active `SGPE` naming another category. A consumer that stored `false` from 0.25.0
for such an account should read it again. `alertas` is unchanged.

A MINOR: one new verb and tool (an Added) and one change of value. Nothing breaks.

## 0.25.0 — 2026-12-07 — Los atributos

A minor release: `whoami` shows what its `regimen` is derived from, and `segundaCategoria` tells
« no » from « could not read » (#314).

**`whoami --atributos`.** `sii whoami --atributos` (MCP `whoami` with `atributos: true`) adds
`atributos`: the registrations SII holds for the account (`DatosCntrNow.atributos`), curated to
`codigo`, `fechaInicio`, `activo` and, for `SGPE` only, its `valor`, which is where SII states the
category. No other field leaves the core: each entry repeats the own RUT, and `NOTI`'s `valor` is
the email. `null` when they were not read. Same read, no extra request, and the default output is
unchanged. It explains a `null` in `regimen`: a regime code not observed yet is listed, never
guessed.

**`regimen.segundaCategoria` is `false` when SII says otherwise.** It used to be `null` in every
case but a primera-categoría regime. It is now `true` for an active `SGPE` saying « = 2 »; `false`
when the atributos were read and show no active `SGPE`, another category (« = 1 y 2 ») or a
primera-categoría regime; and `null` only when they could not be read, or when the active `SGPE`
does not state the category (observed live: its `valor` can be just « PERSONA »). A consumer that
stored `true` can clear it on a `false`. `alertas` is unchanged.

A MINOR: one addition (the option and its field) and one change of value. Nothing breaks.

## 0.24.1 — 2026-12-07 — Los centavos

A patch for one fix (#311).

**The « Compra de vehículos » monto keeps its decimals.** 0.24.0 read the dot-decimal monto of
SII's internal ítem 40 (`"123456.78"` shape) as integer CLP, dropping the fraction. A check against
the factura showed that value is the factura's total, IVA included, divided by 100, while the
factura itself validates at SII with the right total: an error on SII's side, whose only evidence is
those two digits. `sii f22 terceros <año>`, `--dj 40` and MCP `f22_terceros` now return the number
SII printed, decimals included (`123456.78`). The value is not rescaled either: a guessed ×100 would
read 100 times too big the day SII starts printing `.00`. Every other column is unchanged.

A PATCH: a fix only. Nothing is added and nothing breaks.

## 0.24.0 — 2026-12-07 — La grilla

A minor release: the MCP server now tells a model how to draft an issue (#304, #306), and two
fixes to `f22 terceros`, both found by checking its output against SII's own page (#307, #308).

**The MCP server points a model to `sii://issues/guide`.** At the handshake it sends three lines
of `instructions`, and it serves a new resource, `sii://issues/guide`: when an error or a missing
capability is worth an issue on the repo, and how to draft one without the user's data. The model
only drafts; the user publishes (ADR-037, #304).

**The « Compra de vehículos » monto is a number.** SII prints the monto of its internal ítem 40
with a dot decimal and no grouping (`"123456.78"` shape), unlike every other monto, and its own
page shows it the same way. `sii f22 terceros <año>` and `--dj 40` (MCP `f22_terceros`) returned
it as text. Its two columns, « Monto en que se Compró el vehículo » and « Monto de la compra »,
now read as integer CLP: CLP has no decimals, so the fraction is dropped. Every other column keeps
what SII sent, so a foreign-currency or UF monto keeps its decimals (#307).

**DJ 1922 reads.** In some años, `sii f22 terceros <año>` failed with « Scraper roto: un
encabezado de 53 posiciones en una grilla de 52 », and `--dj 1922` with « el detalle trae 2
grillas ». SII emits that DJ's resumen headers one slot off (a filler missing under a rowspan, a
colspan one column too wide) and adds an empty « SECCION C » grid to the detalle. The headers are
now laid out the way a browser lays out SII's table, and a grid without rows is skipped. Any other
mismatch is still « scraper roto », including a row that misses a filler and adds one (#308).

A MINOR: one addition (the MCP resource and handshake `instructions`) and two fixes. Nothing
breaks.

## 0.23.1 — 2026-11-20 — La condonación

A patch for one fix (#298).

**`f29 submit --sin-movimiento` files a nil month again.** `sii f29 submit <periodo>
--sin-movimiento` and the MCP tools `f29_submit_preview` / `f29_submit` with `sinMovimiento`
refused a month without movement with one desacuerdo, `{ codigo: "8813", motivo: "sobra" }`, so
`listoParaPresentar` was `false`. Observed on nil months past their due day. SII's own
validation fills 8813 « Porcentaje de Condonación aplicado al Spread » with `1`: a condonación
percentage, not a monto the taxpayer declares, and nothing in the form computes it. That value is
no longer movement. Any other value of 8813 still refuses, and so does every interest or
condonación monto beside it. The borrador is saved exactly as SII validated it (ADR-029
amendment).

A PATCH: a fix only. Nothing is added and nothing breaks.

## 0.23.0 — 2026-11-18 — El régimen

A minor for one read that adds what SII registers about the account (#257) and one fix to keep
the taxpayer's own name out of a read (#259).

**`whoami` says what kind of taxpayer the account is.** `sii whoami` and the MCP tool `whoami`
return `regimen`, from the same Mi SII read they already made: `inicioActividades`, `terminoGiro`,
`obligadoF29Desde` (the month F29 is due every month from, until the término de giro when set),
`segundaCategoria` and `diaF29` (12 or 20). Unknown is `null`, never an assumed value:
`segundaCategoria` is `false` only with a primera-categoría regime in force and `true` only with
SII's segunda categoría registration. `alertas` now derives its F29 window from the same function,
so the two cannot disagree; its results do not change. Core exports the `RegimenTributario` type.

**`f22 terceros` drops the own name on any session.** `sii f22 terceros` and the MCP tool
`f22_terceros` drop the taxpayer's own name from the rows by value. The name came from what a
login caches, so a session restored without a login (a worker on a stored session) kept it. When no
login cached it, the read now takes it from Mi SII first (one more paced request), and it refuses a
session whose cookies answer for another RUT than the stored one (`not_authenticated`).

A MINOR: a result field is added (ADR-021 amendment). Nothing breaks.

## 0.22.1 — 2026-11-18 — El muro

A patch for one fix (#291), the F29 side of 0.22.0's peticiones fix.

**An expired session in `f29 submit` asks for a login.** `sii f29 submit` and the MCP tools
`f29_submit_preview` and `f29_submit` could report a dead session as `sii_error` « SII rechazó la
operación (error de servicio) », as if SII had refused the F29. SII's F29 form app refuses a call
without a session inside a `200` GWT answer that names the login page, like SISPAD in 0.22.0. That
answer is now `session_expired` (exit 2). It mostly showed in the MCP, which keeps SII's form code
cached between calls.

**The filing call keeps its rule.** If the session dies on the call that files, the result is still
« could not confirm, do not resend, check `f29 status` », never « not filed »: SII's own refusal
remains the only proof that nothing was filed (ADR-029).

A PATCH: a fix only. Nothing is added and nothing breaks.

## 0.22.0 — 2026-11-18 — Los motivos

A minor for two reads that hid the real reason behind a failure (#288, #287).

**Why a folio has no historial.** `sii f22 historial` and the MCP tool `f22_historial` list a
folio SII cannot serve in `foliosConError`. Each entry now carries a stable `motivo` and the
folio's declaración (`vigente`, `estado`, `tipoImpugnado`), and SII's message stays verbatim in
`error`. `sii_no_entrega_historial` is SII's own `For input string` failure, seen on a folio
anulado by a rectificatoria. Our request is well formed and SII's own web fails the same way, so
nothing on this side can fetch it. Any other message is `sii_error`. The human output names the
declaración, and says SII's web fails too only for a folio no vigente, where that was observed.

**An expired session in `peticiones` asks for a login.** `sii peticiones list`, the MCP tool
`peticiones_list` and the `peticiones` source of `alertas` reported a dead session as
`sii_error` « error de servicio » (exit 1), so an agent following the session loop never asked
for a login. SISPAD does not redirect a dead session: it answers `200` with a GWT error that
names SII's login page on `zeus.sii.cl`. That answer is now `session_expired` (exit 2), and in
`alertas` it aborts the read like every other dead session.

A MINOR: a result field is added (ADR-021 amendment). Nothing breaks.

## 0.21.0 — 2026-11-16 — La boleta

A minor for one new surface (#282) and the fix it uncovered (#284).

**The PDF of any boleta de honorarios you can list.** `sii bte pdf`, the MCP tool `bte_pdf` and the
core task `btePdf` download a boleta that `bte list` returns, emitida or recibida (an anulada
too), by período + folio or by its código de barras, now carried by every `bte list` row as
`codBarras`. The result is the file's path, never its contents. On recibidas two emisores can
share a folio: then pass the emisor's RUT, or the código. SII's PDF CGI needs the listing's own
`origen` parameters; without them it answers a `200` page, « origen nulo », which the task
surfaces verbatim instead of saving.

**`bte emit`'s `pdfUrl` opens the issued boleta.** It carried the código alone, the shape SII
refuses; it is now the link SII's emitidas listing builds (#284).

A MINOR: a CLI verb, an MCP tool, a core export and a result field are added (ADR-021 amendment).
Nothing breaks.

## 0.20.0 — 2026-11-13 — La reparación

A minor for one export (#279).

**`repairMojibake` is exported from `@albertomarturelo/sii-core`.** It is the function the facades
use to repair SII's double-encoded text (« DeclaraciÃ³n » → « Declaración »), so text a consumer
stored before 0.19.3 can be repaired in place and match a fresh read byte for byte. Clean or
accented text comes back unchanged, and one call removes one layer of SII's double encoding, so a
second call on its result changes nothing. The CLI and the MCP server are unchanged.

A MINOR: a core export is added (ADR-021 amendment). Nothing breaks.

## 0.19.3 — 2026-11-10 — Las mayúsculas

A patch for the accents 0.19.1 and 0.19.2 still missed (#271).

**Capital accents in SII's double-encoded text read as SII meant them.** SII's double encoding is
Windows-1252, not Latin-1: a capital « Ó », « É », « Ñ » or « Ú » arrived as a pair the repair did
not recognise, so the whole string was left broken, its other accents too (F22 código 305's
« LIQUIDACIÃ“N … deberÃ¡ »). Those strings are now repaired; clean text, including text with
« “ », « – » or « € », is unchanged.

A PATCH: a fix. Nothing breaks, nothing is added.

## 0.19.2 — 2026-11-09 — Las glosas

A patch for the F22's accents (#267), the rest of 0.19.1's fix.

**The F22's código glosas read their accents as SII meant them.** 0.19.1 repaired the estado,
the historial and the observaciones, but SII double-encodes some of the form's código glosas too,
so `f22Status`' códigos (and, with `full`, its grupos) could still read « devoluciÃ³n » or
« deberÃ¡ ». They are now repaired the same way; clean text, códigos and valores are unchanged.

A PATCH: a fix. Nothing breaks, nothing is added.

## 0.19.1 — 2026-11-09 — Honorarios y tildes

A patch for `alertas` on a segunda categoría account (#245) and for the F22's accents (#264).

**`alertas` reads a segunda categoría account's F29 month by month.** A taxpayer SII registers in
segunda categoría only owes no F29 « sin movimiento »: it owes the F29 of a month whose issued
boletas carry retención del emisor. A month without F29 is now « sin declarar » only then, read
from the BTE informe's month total (one paced read per candidate month, only for these
accounts). Before, one filed month made every other month « sin declarar », and none filed hid
the months that were owed. The alerta ids are unchanged; a BTE failure marks the F29 source
`error` instead of guessing (ADR-030 amendment).

**The F22 reads its accents as SII meant them.** SII serves some F22 glosas double-encoded, so
the estado, the historial and the observaciones could read « DeclaraciÃ³n » or « TesorerÃ­a ».
They are now repaired as the terceros titles and the DTE borradores already were; clean text is
unchanged.

A PATCH: a non-breaking change and a fix. Nothing breaks, nothing is added.

## 0.19.0 — 2026-10-29 — Sin movimiento

A month without movement can now be filed from the CLI, and your predios and their
contribuciones join the reads and `alertas`.

**`f29 submit --sin-movimiento` (#221, ADR-029 amendment).** Files the F29 of a month without
IVA movement through SII's own « Declarar sin movimiento » route, which is not the propuesta's:
the core reproduces SII's client byte for byte, the save included. It is opt-in and strict:
- no propuesta is needed, and one makes it refuse (it never files zeros over SII's data);
- every código SII validates must be zero, and the filing is confirmed with `--confirm 0`;
- a month that has not ended is refused, and so is one whose previous month is not filed yet
  (its remanente de crédito would pass to this month), so overdue months go oldest first;
- a late month can be filed; a multa, if SII applies one, is SII's to compute and charge.

You assert the month had no movement: an empty propuesta does not prove it. The preview saves
nothing at SII on this route. MCP: `sinMovimiento` on `f29_submit_preview` and `f29_submit`.

**Bienes raíces (#236, ADR-032).** `sii bienes-raices list` (MCP `bienes_raices_list`) reads
from Mi SII the predios whose contribuciones you pay, with the unpaid cuotas (vencida or
vigente, due date, total). `alertas` gains the `bienes_raices` source: cuotas vencidas and
those due within 30 days, with an optional `contribucion` field. Session-keyed.

A MINOR: a new flag, verb, tool, `alertas` source and core exports (ADR-021 amendment). Nothing
breaks; the preview's `borradorGuardado` widens from `true` to `boolean`.

## 0.18.1 — 2026-10-28 — Dentro del plazo

A patch for `f29 submit` (#235).

**The preview no longer breaks on a text código.** It failed with « scraper roto: el valor del
código 922 »: SII's validated borrador lists every declared código in the same kind of block,
and the core read each value as an amount. SII's form defines 922 and 915 as text, so they are
now read by the type SII gives each field, and still checked by the safety rule: a text SII adds
or changes on its own blocks the submit, like any amount.

**A late período is refused, with the reason.** 922 and 915 belong to the block SII adds to a
filing past the due date: 92 (IPC), 93 (intereses y multas), 795 (condonación) and 94, the
TOTAL A PAGAR CON RECARGO. `f29 submit` files only within the plazo, where the total you confirm
is 91 (ADR-029 amendment), so when SII's validation carries that block, both the preview and
`--confirm` stop before saving anything and tell you to file the período at SII. Filing late
from the CLI is #237.

A PATCH: a fix and a new refusal of an unsupported case. Nothing breaks, nothing is added.

## 0.18.0 — 2026-10-26 — Con plazo

A library consumer with a time limit can now stop a boletas read between SII calls.

**A deadline for `bteList` (#230, ADR-031).** `bteList` takes an optional `signal`
(`AbortSignal`). Pass `AbortSignal.timeout(ms)` and the month's page walk starts no SII call
after the deadline: the signal is checked before opening the session, before each request and
around each pacing pause, never during a request. A cut throws the new `AbortedError`, error
kind `aborted`, and returns nothing partial, so a serverless worker never stores half a month.
The worst overrun is the step in progress: one request or one pause. The audit receipt reads
`aborted` with the pages read.

The same shape is now the rule for any multi-call read (ADR-031); other tasks adopt it when a
caller needs it. Writes never take a signal. The CLI and the MCP are unchanged.

A MINOR: a new option, error class and error kind (ADR-021 amendment). Nothing breaks.

## 0.17.0 — 2026-10-26 — Boletas sin navegador

The boletas de honorarios report no longer needs Chromium. Besides the MCP's headed login, only
the MIPYME `dte` commands still drive a browser.

**`bte list` no longer needs Chromium (#222).** The report writes its data into the HTML as
literal JavaScript statements, so it is read from the page over the same HTTP connection as every
other read, instead of running the page in a browser. `sii bte list` and the MCP's `bte_list` work
on a machine with no browser installed (a serverless worker, a container). The result is
unchanged; a statement the reader cannot evaluate leaves its field `null`, never a guess.

**Accents in SII's legacy pages no longer come back as `�` (#224).** The boletas de honorarios
pages declare their charset only inside the HTML, which the browser-free driver ignored, so a
name or an SII message with ñ or an accent came back garbled in `bte emit` (and would have in
`bte list`). The driver now reads that declaration, as a browser does.

**A `DatosCntrNow` field of an unexpected type no longer breaks the login (#214).** If Mi SII
serves `fechaInicioActividades`, `fechaTerminoGiro` or `autorizadoDeclararDia20` as something other
than text, `auth login`, `whoami` and `auth status --refresh` still read the identity, and
`alertas` reads that field as unknown.

A MINOR, not a patch: the core gains a test helper for library consumers,
`testing.inlineMapsPage` (ADR-021 amendment). Nothing breaks.

## 0.16.0 — 2026-10-23 — Dónde se cortó la red

When SII never answers, the CLI and the MCP say which host failed and why, instead of a bare
`fetch failed`.

**A network failure names the host and the cause (#215).** Node's `fetch` reports every
transport failure as `fetch failed` and keeps the reason in a field nothing showed. An egress
proxy that reset the TLS handshake to one SII host (`misiir.sii.cl`) while letting the login host
through read as `unexpected`, and it took a separate diagnosis to find.
- The error is now the kind `network`, with exit 1 as before: a consumer that does not know the
  kind reads it as `unexpected`, which is what it was. Its message names the SII host and Node's
  cause (`ECONNRESET`, `ENOTFOUND`, `TIMEOUT`…); never the path, the query or the request body.
- RCV, F29, F22, representación, Carpeta and the public DTE consulta reported it as « Respuesta
  inesperada de SII (no es JSON) » or a DTE error. They now let it through. `alertas` stops on
  it instead of reporting a source error.
- A failed login's audit receipt records the RUT, the kind and, for a network failure, the host
  and the cause. Never the message or the Clave; a network failure does not set the latch.
- The contador bot's skill documents the kind: stop and notify, never retry a login in the same
  run, and the machine's network must let every `*.sii.cl` host through.

## 0.15.0 — 2026-10-23 — Lo que SII no te avisa

The CLI and the MCP read in one call what SII holds against you but never pushes, and they can
file the F29.

**`alertas` (#195, #208).** SII does not notify an F22 observación, a petición waiting for
antecedentes, or a month without F29.
- `sii alertas` reads them in ONE session and returns one list: the F22 observaciones of the
  last 3 años tributarios, the F29 « Guardada » never sent, « Rechazada por pago inconcluso »,
  unobserved estados and months not filed past their due date (last 12 períodos), and each
  petición's latest state.
- Every alerta has a stable `id`, so a routine reports only what is new without the CLI storing
  anything. `--desde` filters by date; `--fuentes f22,f29,peticiones` limits the ~20 paced SII
  calls of a full read.
- A missing F29 is only reported inside the account's own obligation window, read from Mi SII:
  from the inicio de actividades to the término de giro, with the due day (12 or 20) of its
  regime. An account SII holds in a primera-categoría regime (Pro Pyme General) gets it even
  before its first filing; an account that does not file F29 reads `no_declarante`.
- A source that fails is reported in `fuentes` / `incompleto` and the others still return; a
  dead session or SII's rate limit stops the read. The MCP's `alertas` does the same.

**`f29 submit` (#161, ADR-029).** The F29 is filed from SII's propuesta, as SII proposes it.
- `sii f29 submit <periodo>` is the preview: SII validates the borrador, and the result shows the
  propuesta, the códigos SII's formulas compute and the TOTAL A PAGAR (91). It files nothing,
  but leaves a borrador « Guardada » at SII.
- `--confirm <total>` files it, and must repeat that total. It refuses before filing when SII
  computes another total, when the validated borrador disagrees with the propuesta (SII's "no
  presenta errores" is not taken as proof), for a período already Vigente and for one without
  propuesta.
- It declares only and never pays. An answer that is lost after the filing call is reported as
  unconfirmed and never resent: a second filing is a rectificatoria.
- The MCP's `f29_submit_preview` and `f29_submit` (`destructiveHint`, `confirmar` + `total`) do
  the same. The contador bot's skill files only on the user's typed approval.
- Checked byte for byte against the browser's real requests on two private captures. The first
  live filing through the CLI is still pending (#162).

**Breaking (MCP): the session tools answer JSON (#198).** `auth_login`, `auth_status`,
`auth_logout` and `operate` returned Spanish text. They now return the same object as
`sii <cmd> --json`, like every other tool. A client that read their text should `JSON.parse` it;
errors are unchanged.

## 0.14.0 — 2026-10-21 — Lo que otros informaron de ti

The CLI and the MCP read what third parties reported about you to SII, the data an F22
observación is checked against.

**`f22 terceros` (#183).** Employers, banks, AFP, AGF and corredoras file declaraciones juradas
about the taxpayer every year, and the F22 propuesta is built from them. When the F22 gets an
observación such as B102, the question is who reported what, and until now the answer was in
the portal only.
- `sii f22 terceros <año>` returns the per-DJ resumen with its totals, in ONE call to SII.
- `--dj <código>` returns that DJ's rows (folio, declarante, fecha, SII's per-row `estado`, and
  the DJ's own columns), every page of 10 up to 30; `--pagina <n>` reads one page.
- The MCP's `f22_terceros` does the same, and its description declares that the rows carry
  third-party data: the declarante's RUT and name, possibly a persona natural.
- The taxpayer's own identity is kept off the rows. SII had the informante's spelling of the
  name, which differed from Mi SII's, so the partícipe/aportante columns go by label as well as
  the RUT and name by value.
- Session-keyed, like the rest of F22. It refuses while `operate` points at an empresa.
- SII ships no F22 código per column and no link from an observación to a DJ, so neither is
  invented. The contador bot's skill lists the command.

**The account's own name survives the login (#186).** A persona login stored the RUT as the
account's own name, because SII's list of operable RUTs carries no name for the account itself.
`sii operate --list` now shows the name; log in again to pick it up.

**On the way to `f29 submit` (#159, #160).** The core gained the protocol-7 GWT-RPC codec of
SII's F29 form app and an interpreter of the form's own formula metadata, both checked byte
for byte against real captures. Nothing user-facing yet; the command is #161.

## 0.13.0 — 2026-10-19 — El estado donde lo guarde tu agente

The CLI and the MCP keep their state wherever you point them, and `f29 submit` has its decision.

**`SII_HOME` moves the state directory (#164).** Session, `operate` pointer, rejection latch,
audit log and downloaded documents lived in a fixed `~/.sii`. Some agent hosts keep only one
path: Grok Bot keeps `/workspace` and may replace the home directory. There, losing `~/.sii`
meant a fresh login on every run and, worse, a lost rejection latch, so an unattended agent
could retry a Clave SII had already rejected. Now `SII_HOME=/workspace/.sii` keeps all of it
there.
- Unset or empty means `~/.sii`, exactly as before.
- It must be an absolute path. A relative or `~` value is refused as a `validation` error that
  names the variable, never resolved against the working directory (a cron's moves).
- Whoever lifts the latch uses the same value: `SII_HOME=/workspace/.sii sii auth unblock`.
- The contador bot's skills now set it, and drop the `~/.sii` symlink they needed before. An
  existing link points at the same folder and is harmless.

**`f29 submit` is decided (#158).** ADR-029 and its amendment are on `main`, from the live
capture of the filing flow (#138). The submit replays SII's own form app without a browser,
fills the form with an in-house interpreter of SII's formula metadata, and refuses to file
when what SII validated disagrees with the propuesta: SII's "no presenta errores" passed a
form missing the remanente. Nothing is implemented yet; the plan is #159–#162.

**Breaking, for library consumers of `@albertomarturelo/sii-core/node` only:** the constants
`SII_DIR` and `DOCUMENTOS_DIR` are replaced by the functions `siiDir()` and `documentosDir()`.
A constant is computed at import, and validating `SII_HOME` there would crash the import
before any error handler runs. `createNodeRuntime` now builds a default only for a seam you
did not override. The CLI and MCP are unaffected.

## 0.12.2 — 2026-10-19 — Un contador para tu agente

The logout tells the truth about the www2 session, and the first agent integration ships.

**`sii auth logout` (and the MCP's `auth_logout`) no longer claim the www2 session was closed
(#146).** Observed live: SII does not revoke the www2 app session. Neither its own close nor
`autTermino.cgi` ends it, so it stays valid until it expires (~100 min). The old check read the
close's redirect as "closed". `www2Closed` is now proven like `serverClosed`, and is `false`
today. The result gains `www2ValidUntil`, and both surfaces say until when the session stays
valid at SII; its cookies are deleted from the machine. The same capture found a worse bug:
the www2 close deleted the classic cookies from the shared jar, so with a www2 layer the
classic close went out without them. Each close now runs in its own session.

**www2 errors name the right login (#151).** They pointed at `sii auth login --www2`, which
0.11.0 removed, and said the login was "pendiente". They now name the MCP's `auth_login` with
`www2: true`. The error `type` is unchanged.

**A contador bot for your agent** ([`docs/integrations/contador-bot/`](docs/integrations/contador-bot/README.md),
#155). It is written for Grok Bot and works with any agent that has a shell, a scheduler and
memory.
- A prompt to paste, plus two skills (initialization, and the CLI knowledge base).
- It reminds you before each F29 is due and prepares the month's borrador from SII's propuesta
  and the RCV.
- It gets each Clave onto the agent's computer without it passing through the chat.
- Filing stays manual until `sii f29 submit` exists. The approval protocol for it is already
  written.

The release workflow now waits until npm serves all three packages before it creates the
GitHub release (#123).

No breaking changes. For library consumers:
- `AuthLogoutResult.www2ValidUntil` is new and optional;
- `www2Closed` now reads `false` where it read a false `true`;
- `testing.seedSession` takes an optional `www2` layer.

## 0.12.1 — 2026-10-18

A patch for the logout over the browser-free driver (#135).

**`sii auth logout` (and the MCP's `auth_logout`) now say when SII really closed the
session.** Over HTTP, SII's `autTermino.cgi` answers `200` on its own path and navigates by
JavaScript, so the old check ("did we leave the logout page?") always reported
`serverClosed: false`, although SII does close the session. The close is now proven: the old
cookies, restored into a fresh session, no longer get into Mi SII. The audit receipt reads
`result: "ok"` only for a proven close, and `"local_only"` otherwise.

No breaking changes. For library consumers: the `logout` receipt's new `"local_only"` value,
and an optional `gotoLanding(url)` on `testing.FakePortalDriver` session scripts.

## 0.12.0 — 2026-10-18 — Errores que un agente entiende

0.11.0 let an agent log in and operate without a browser or a keyboard. This release lets it
**recover on its own**.

**Every error now says what kind it is** (#134, ADR-012 amendment). The CLI's JSON error on
STDERR is `{ "error", "type", "exitCode", "reason"?, "codigo"? }`, and the MCP's tool error is
the same object without `exitCode`. `error` is still SII's message, verbatim. `type` is a
stable name an agent branches on instead of parsing Spanish:
- `session_expired` / `not_authenticated`: log in again and retry once.
- `login_rejected`: SII rejected the Clave, and the latch is now set.
- `login_blocked`: the latch refused without contacting SII.
- `login_queued`: SII's waiting room.
- `rate_limited` and the rest: stop and alert a person.

Kinds are never renamed. The table lives in ADR-012, and the README's « Uso autónomo » turns it
into the agent's loop.

**A dead session is detected as dead** (#139). Without a browser, a session SII had already
closed looked alive: Mi SII answers it `200` with a page that only redirects to the login in
JavaScript. Every login then answered "already authenticated" and nothing recovered it. The
driver now recognises that page as the login wall, and a session counts as live only when Mi SII
returns your identity.

**Breaking changes:**

- **MCP:** a failed tool call's text is a JSON object instead of the bare message. The message
  is still in `error`.
- **CLI:** the JSON error gains fields (`type`, `exitCode`, and `reason` / `codigo` on login
  failures). Exit codes are unchanged, except `whoami` / `auth status --refresh` on a dead
  session, which now exit `2` (`session_expired`) instead of `3`.

**For library consumers:**
- `classifyError(error)` is exported from `@albertomarturelo/sii-core` and returns the same
  `{ type, reason?, codigo? }`.
- `whoami` / `statusRefresh` raise `SessionExpiredError` on a login landing.
- A Mi SII page without identity raises `UnexpectedResponseError` instead of `LoginFailedError`.

## 0.11.0 — 2026-10-18 — Sin navegador y sin teclado

**The CLI no longer needs a browser** (ADR-027). `sii auth login` is now a plain HTTP POST to
SII's real login form: you type RUT and Clave in the terminal, only cookies are kept, and
Playwright is no longer installed or launched for it. Almost every read runs over the same
browser-free driver: RCV, F22, F29, whoami, operate, peticiones (GWT-RPC) and the public DTE
consulta, all live-validated 2026-10-18. Chromium is now needed only where SII's own page
JavaScript must run: `bte list`, the Portal MIPYME (`sii dte`) and the MCP's login.

**And it no longer needs a keyboard** (ADR-028). For cron, CI and agents, the Clave can come
from an environment variable you **name** on the command line (`--clave-env SII_CLAVE`, deleted
from the environment after the read) or from stdin (`--clave-stdin`). Three rules govern every
login, and the README now states them once, in « Cómo funciona el login »:

1. The Clave's source is always named in the command. There is no fallback from one source to
   another.
2. A live session for that RUT means nothing is sent. A live session for **another** RUT is
   now an error instead of a silent "already authenticated" as the wrong account.
3. After SII rejects a Clave, a local **latch** makes every unattended login refuse **without
   contacting SII**, so a stale Clave in a loop cannot lock your account. A person lifts it
   after fixing the Clave, with a `--console` login or `sii auth unblock`. `sii auth status`
   reports the latch as `loginBlocked`.

The README's new « Uso autónomo » section is the guide for running this from an agent: the
exit-code loop, persisting `~/.sii/`, and the residual risk you accept by giving an agent your
Clave.

**Breaking changes (CLI):**

- `sii auth login` no longer opens a browser; it prompts in the terminal. `--console` remains
  as an explicit alias.
- `sii auth login --www2` and `sii carpeta …` left the CLI. The www2 layer needs SII's OAuth
  page, where reCAPTCHA runs, and no CLI command may need a person at a browser window. Both
  live on in the MCP (`auth_login` with `www2`, `carpeta_instituciones`).
- A credential login with a live session for a different RUT fails with an error naming
  `logout` → `login`.

**For library consumers:** `createNodeRuntime().portal` is now the `HttpPortalDriver`, and
Playwright moved to the optional `Runtime.browser`, which `createNodeRuntime` wires for you. A
consumer that builds its own `Runtime` must supply `browser` for `bteList` and the MIPYME `dte`
tasks, or they raise `BrowserRequiredError`. `AuthLoginResult.reason` gains `env_login` and
`stdin_login`, and `AuthStatusLocal` gains `loginBlocked`. `LoginFailedError` now carries a
typed `reason` and SII's `codigo` (#129), so no consumer has to parse the Spanish message.

## 0.10.0 — 2026-09-12 — Carpeta Tributaria y la segunda sesión del SII

`sii carpeta instituciones` reads SII's **live** list of destination institutions for the
Carpeta Tributaria Regular — the `enfinCodigo` its `/generar` demands. No catalog ships with
the tool: the codes drift, and a hardcoded one had already gone stale. Live-validated with 67
rows; `codigo` stays a string compared verbatim, because zero-padded (`"016"`) and unpadded
(`"1005"`) codes coexist in SII's own list.

Getting there uncovered the release's real finding: **`www2.sii.cl/app/*` has its own session
layer.** The classic cookies-only session reaches www1, www3, www4 and loa, but every
`cte-api` call answers a bare `401` until an OAuth2 flow at SII's `oauthsii-v1` page mints a
second cookie pair. So `sii auth login --www2` adds that layer the same way the project has
always handled the Clave: **the user types it into SII's own page**, headed, cookies only —
never headless, because reCAPTCHA Enterprise gates it and an automated Clave submit is how
accounts get locked (ADR-026). Both layers live in one session file; `auth status` reports
them and `auth logout` closes both.

Two things worth knowing before upgrading. With a warm classic session `--www2` asks for the
Clave **twice**, since the headed browser opens without cookies — the one-prompt flow is
tracked as #119. And `carpeta regular`, the PDF itself (#109), is **not** in this release; the
catalog and the session layer are what it was blocked on.

Also in: `UnexpectedResponseError` (#112), so an authenticated JSON call that gets a non-JSON
body no longer reads as an expired session — it names the endpoint, status, content-type and
the body's first characters verbatim. The SII surface that prompted it answers `200
text/plain` to a perfectly live session.

**No breaking changes.** Core's returned objects gain fields (`AuthStatusLocal.www2`,
`AuthLogoutResult.www2Closed`, `statusRefresh` → `AuthIdentityRefresh`) and `login` gains an
optional argument; all additive.

## 0.9.0 — 2026-09-09 — Login desde el llavero del sistema

`sii auth login --keyring`: the Clave is read from the OS keyring (Secret Service on Linux,
Keychain on macOS) instead of being typed, minting the same cookies-only session as
`--console`. Built for unattended use — one attempt, never a retry, never a prompt, and
**no automatic re-login**: an expired session still asks you to run the verb, because the
alternative is the shape that turns one stale entry into a locked account (ADR-025).

This resolves the `SecretStore` backend that ADR-006 left open, and it is **more
conservative than ADR-006 allowed**: the CLI never *writes* the Clave — storing it is your
own act with your own tool — and `Runtime.secrets` is typed read-only so no task can, even
by mistake.

**The MCP server gains nothing and holds no keyring.** The adapter is wired by the CLI's
composition root alone, never as a runtime default, so the MCP process carries no
`SecretStore` at all — asserted in both packages. The Clave still never crosses an MCP tool
argument.

`@napi-rs/keyring` `2.0.0`, pinned exactly: a native module that reads the OS credential
store must not roll a new major forward on a plain `pnpm install`.

**Breaking (core, type-level):** `Runtime.secrets` is now a `SecretReader` (`get` only), and
`AuthLoginResult.reason` gains `'keyring_login'`. Nothing shipped ever wired `secrets`, so no
runtime behaviour changes.

0.8.0 already shipped an outside contribution (#90); this is the first one taken through
the full review cycle `CONTRIBUTING.md` documents — issue, request-changes, fix, approve
(#101 → #105).

## 0.8.0 — 2026-09-09 — Facturación por el Portal MIPYME (borradores)

`sii dte empresas` / `borrador list|save|delete` / `preview` / `emitidos` / `pdf`: SII's own
**free** facturación portal, driven with the Clave alone — no certificado digital. Prepare a
factura (DTE 33/34), save and update it as a **borrador**, get the preview PDF, and read the
documents an empresa has already emitted, with their PDFs.

**Borradores only — emission is deliberately not implemented (ADR-023).** Signing on this
portal happens SERVER-SIDE, so a Clave alone would be enough to issue a legally binding
document. That one irreversible step stays with a human in SII's own UI; the signing CGI is
never called from this codebase, and a test asserts its absence from the build. Everything
that *prepares* a document is automated.

A **third authorization mode** joins body-RUT and session-keyed: **empresa-keyed**. The
portal keeps its own list of the empresas that registered you as *usuario autorizado*, which
is neither the `operate` pointer's operable set nor the session principal — so `--empresa` is
validated against that live list before every operation.

Surfaces are now named by **SII artifact** (ADR-024): the verb is `dte`, not the portal
(`mipyme`) or the transport, and document types are parameters (`--tipo 61`), not verbs.
`docs/ROADMAP.md` § "Where a new surface goes" is the placement table a new verb is checked
against. This work landed under a `factura` verb and was folded into `dte` before release,
so no published command or tool was renamed.

Also in this release: `CONTRIBUTING.md` now carries the CFD ceremony, the PR checklist in a
form a contributor without Claude Code can walk by hand, and what CI does **not** check on a
fork PR.

## 0.7.0 — 2026-08-31 — F29 document downloads

The first **document-download** surface: `sii f29 pdf` / `f29_pdf` saves the filed F29 of
a período to a local file — the form as SII prints it (which doubles as the **payment
receipt** when the período was paid) and/or the Certificado de Declaración.

The download needed no new SII reverse-engineering: the authorization token the PDF
servlet demands turned out to be a field the F29 estado facade already returned, so no
GWT-RPC and no SPA warm-up (ADR-022).

Two new seams: `PortalSession.requestBinary` (an undecoded response body — text decoding
corrupts a PDF) and `FileSink` (writing, mode 0600). A document-producing task returns a
DESCRIPTOR (path, size) and never the bytes: these PDFs are PII-dense, so their contents
stay out of the LLM's context (ADR-006).

**Breaking (core):** `PortalSession` gains `requestBinary` — only affects a consumer that
implements that interface itself.

## 0.6.0 — 2026-07-04 — RCV fan-out

`sii rcv all` / `rcv_all`: every RCV document of a período+lado in ONE session, flattened
and tagged by document type, with per-type resilience (a rejected type is surfaced, the
rest still return).

## 0.5.0 — 2026-07-03 — Peticiones administrativas; CLI + MCP on npm

`sii peticiones list` / `peticiones_list`: SISPAD administrative requests with their state
timeline, including SII's verbatim note on what is pending. The first **GWT-RPC** surface,
decoded in-house with a schema derived from the compiled permutation (ADR-020).

Also the first npm release of the **CLI and MCP** packages (ADR-021) — previously only the
core was published.

## 0.4.0 — 2026-07-03 — whoami

`sii whoami` / `whoami`: the authenticated account's own razón social (or full name) and
email, read live from the session principal. The audit records that the read happened,
never the values (ADR-006).

## 0.3.0 — 2026-07-02 — Public npm, MIT, and the first write surface

Renamed to `@albertomarturelo/sii-core`, relicensed **MIT** and published to the **public**
npm registry (ADR-018, ADR-019); `0.1.0`/`0.2.0` had been private on GitHub Packages.

First **write** surface: `bte emit` — issuing a Boleta de Honorarios Electrónica, two-phase
(preview vs issue) and confirm-gated (ADR-017).

## 0.2.0 — 2026-07-02 — Embeddable core

The core became embeddable: a pure main barrel (no `node:*` or Playwright evaluated at
import time) with a `./node` composition subpath, and Playwright as an OPTIONAL peer
(ADR-016). A consumer injecting its own seams never installs a browser.

## 0.1.0 — 2026-06-30 — First release

The read surfaces built up to that point — `auth`, `operate`, `rcv`, `f22`, `f29` (Fase 1),
`bte list`, `dte authorized` — on the shared core, behind injectable seams (ADR-003),
published privately to GitHub Packages (ADR-015, later superseded).
