# ADR-040: `erut` — list the principal's e-RUT cédulas with their estado, download and open one

## Status

Accepted — 2026-12-24 (#342, #343; amended 2026-12-25: `erut list` names the usuario de la cédula)

## Context

SII issues the e-RUT (« Cédula RUT electrónica »), a card third parties ask a taxpayer for. No
surface reads it. The spike of 2026-12-24 (`sii-contract/erut.md`) located it:

- `www4.sii.cl/crepInternet`, a GWT app (protocol 7) on the classic `.sii.cl` session. No www2 app
  session (ADR-026).
- Two calls: a listing gives each cédula's serie, estado, origen and fecha de emisión; `POST pdfGen` with `r`, `d`, `s`, `o` returns a one-page `application/pdf`.
- A RUT can hold several cédulas, one per serie, each with its own usuario. SII offers the PDF of a
  `VIGENTE` one only.
- The same app issues and invalidates cédulas.
- A dead session on `pdfGen` lands on `zeus.sii.cl`, while `requestBinary` recognises only
  `LOGIN_HOST` (`zeusr`).

`erut` is not in ROADMAP's « Where a new surface goes », so the verb needs this ADR (ADR-024).

## Decision

- **Verb `erut`, on both surfaces:** the e-RUT is a SII artifact of its own, and nothing here needs
  a browser (ADR-027). `sii erut list` / `erut_list` and `sii erut pdf` / `erut_pdf`, both
  `readOnlyHint`. Facade `portal/erut-crep.ts`, task `tasks/erut.ts`.
- **Read only, by construction.** The facade names `getDuplicadosCedulas` and `pdfGen`, and no other
  method of the service. Requesting, issuing or invalidating a cédula is out of scope, and
  would need its own ADR.
- **Session-keyed** (ADR-005): the task proves the session by reading the principal's identity, and
  sends that RUT. No `--rut`; a representing pointer is refused up front with
  `assertOperatingSelf`. An empresa's e-RUT is read by logging in as the empresa.
- **`erut list`** returns every cédula SII lists, whatever its estado: `{ rut, cedulas: [{ serie,
  estado, origen, fechaEmision, descargable }] }`. `estado` is `vigente`,
  `invalidada_por_contribuyente` or `invalidada_por_sii` (SII's enum); a new value is an error, not
  a guess. `descargable` is true for a vigente one, the only one SII offers the PDF of. It reads
  `getDuplicadosCedulas`, the call SII's own table paints its « Estado » column from, not the
  `…Vigentes` one. No cédula is an answer: `cedulas: []`.
- **`erut pdf [--serie <n>]`** (MCP `serie`) downloads one cédula. Without `--serie` it takes the
  only vigente one; with several it stops before `pdfGen` and points to `erut list`; with none it
  says so. A serie that is not listed, or not vigente, is refused locally with its estado.
- **`erut pdf --open`, CLI only,** opens the saved file in the system's PDF viewer (`open` on macOS,
  `xdg-open` on Linux), behind an injectable opener in the CLI package. The path is passed as an
  argument, never through a shell. A viewer that fails is a warning on STDERR: the file is saved and
  the JSON result stands. The MCP has no such option: it returns the path, and the user opens it.
- **Output (ADR-022):** `erut pdf` returns `{ rut, serie, origen, fechaEmision, path, archivo,
  bytes, contentType }`, never the bytes. File `erut-<rut>-<serie>.pdf`, mode `0600`, in
  `documentosDir()` unless `--out` / `directorio` says otherwise.
- **Curated, no `raw`.** The solicitante (name and RUT) and the address are dropped: they can belong
  to third parties, and the PDF already carries what the user needs. The usuario de la cédula was
  dropped too, until the amendment below.
  The CLI help and the MCP description say that the file holds personal data and that its content is
  not returned. The audit records the RUT, the estado counts and the result: no serie, no path.
- **Transport:** the listing through `requestText` and the protocol 7 codec of `portal/gwt.ts`, the
  policy and the CRCs read from the live permutation (ADR-020). The document through
  `requestBinary`, accepted by `isPdfBytes`. A changed layout is "scraper roto".
- **The login wall of a download covers `zeus` too:** a final URL on a host of `GWT_LOGIN_HOSTS`
  AND on the login path raises `SessionExpiredError` in the driver. Host and path together, so
  another page on `zeus` is never read as a dead session.
- **Scenarios (ADR-036):** `con-datos`, `vacio`, `inesperado`, `sesion-muerta`, synthetic only.

## Alternatives Considered

1. **`sii profile erut`.** Pro: no new verb, near the account's registration. Con: `profile` is a
   JSON read of one Mi SII CGI, and this is a document from another app with its own failure modes.
   ADR-024 names a surface by its artifact.
2. **Only `erut pdf`, downloading every vigente cédula.** Pro: one command. Con: the estado of an
   invalidated cédula would be nowhere, and the user asked to see it.
3. **An `erut ver` verb to view it.** Con: it would be `pdf` plus a viewer; a flag says that without
   a third command, and without a verb the MCP could not honour.
4. **Drive SII's page in the browser.** Con: both calls are plain HTTP, and the page has the
   « Invalidar » button next to the download.
5. **MCP-only, like `carpeta`.** Con: that limit exists for the www2 session, which is not needed.

## Consequences

- Easier: the estado and the document, without a visit to the portal.
- `--open` is new here. `f29 pdf` and `bte pdf` can take the same flag later, in their own PR.
- A second protocol 7 app joins `portal/gwt.ts`, with its own generated layout for `CedulaPapelTo`.
- The driver change reaches every `requestBinary` caller; the F29 and BTE PDFs get the same check
  and need a test for it.
- Not observed yet: a persona natural, a representada, a `COMPROBANTE` row, an empty listing from
  SII, and an invalidated cédula: that `getDuplicadosCedulas` returns those rests on SII's renderer. A mismatch is an error, not a guess.

## Amendment (2026-12-25): `erut list` names the usuario de la cédula

Supermarkets and restaurants must check the e-RUT's bearer against their cédula de identidad and
write that person's RUT on the factura (Res. Ex. SII 121 of 2024, resolutivo 4°). With several
cédulas, the user needs to know whose each one is, and `erut list` did not say it.

- Each cédula gains `usuarioNombre` and `usuarioRut`, both `string | null`. They can be a third
  party's: the user asked for them knowingly, and the CLI help and the MCP description say so.
- The name joins the three fields SII's table joins, as sent: SII upper-cases it, we do not. The RUT
  has `rut`'s format. What SII does not send, a RUT that fails Mod-11, or a name whose own object
  carries another RUT is `null`, never an error.
- `erut pdf`, the audit and the error messages carry neither. The solicitante stays dropped.
- **No opt-in, an exception to CONVENTIONS « PII hygiene »** (an explicit opt-in name for the user's
  own PII), confirmed by the owner: the person is part of what a cédula is, and a list without it
  cannot answer « which one is mine ». The exposure stays declared in the help and the MCP tool.
