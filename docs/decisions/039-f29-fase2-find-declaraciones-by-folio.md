# ADR-039: F29 Fase 2 — a filed F29's códigos from `findDeclaracionesByFolio`, cold over HTTP

## Status

Accepted — 2026-12-16. Settles the Fase 2 that ADR-013 deferred (spike #331). Builds on ADR-020
(GWT-RPC behind the seam), ADR-027 (HTTP driver), ADR-029 (the rfiInternet protocol-7 codec),
ADR-006 (PII), ADR-022 (the PDFs are never parsed into a model's context).

## Context

For a filed F29 the core gives its estado, folio, fecha and total, and its PDFs; its códigos are
the propuesta's only (`fuente: 'propuesta'`). ADR-013 put the filed form behind a browser-driven
PoC. Since then the submit replays `formularioFacade` cold (ADR-029), and the `formCompacto` PDF
prints a code grid (#80). The spike (2026-12-16, empresa session, read only) tried both on every
folio of every filed período in a two-year window, rejected folios included:

- **Route A (GWT):** `findDeclaracionesByFolio` answered `//OK` cold over the HTTP driver for every
  folio: no warm-up chain, no propuesta handoff, no flow token. Its XML holds every value the
  compacto's text holds, equal on all of them, plus many the text does not (77 remanente among
  them). Its total equals `f29 overview`'s on every vigente folio (91, or 94 on a filing with
  recargo), and its fecha de presentación (315) the compacto's.
- **Route B (PDF text):** a text layer exists and a `código glosa valor` line pairs, but the text
  omits códigos SII filed, SII's stamp is an image, and the payment band's columns lose their
  order. It also needs a PDF dependency.

## Decision

- **Route A.** `FormularioFacade.findDeclaracionesByFolio(java.lang.Long folio, java.lang.Integer 29)`
  on `rfiInternet/formularioFacade`, through `callFormularioFacade` (policy, signatures and
  permutation read live, self-healing; ADR-029). It is a `find*` read; the core never calls
  `registrarBitacora`, `guardarPropuesta` or anything of the submit chain for it.
- **Every folio by its own folio.** The folios of a período come from Fase 1's
  `getDeclaracionConEstados`. Cost: 1 SDI call per período + 1 GWT call per folio, paced; the
  permutation (`rfi.nocache.js` + one ~1.9 MB `.cache.html`) once per process, cached.
- **Where the data is.** The answer is `FormularioInterno[]`. Its element's field 4 is a
  `DeclaracionCnEstados`: field 16 the `FormularioRfi` XML, field 22 the estado label (`Vigente`,
  `Rechazada por pago inconcluso` observed; `Anulada por Rectificatoria` was seen only in a
  `DatosDeclaracionAnulada`). `FormularioInterno` field 18 is
  the folio itself. The XML's `<Codigos tipo>`: `M` monto, `N` count (and 07, the folio), `D`
  decimal (115; not in `f29-codigos.ts`, likely a rate), `F` date (315, fecha de presentación, `DDMMYYYY`), `P` período (15),
  `C` identity text (01 razón social, 06 dirección, 08 comuna, 55 email; also 922), `R` the RUT
  (03). Códigos without `tipo` (87xx–99xx) are SII-internal: 9902 (= 9908) is the folio a
  modificatoria corrects, 9920 the declarant's IP.
- **Curated, `fuente: 'presentada'`.** The códigos of tipo `M`, `N` (minus 07) and `D`, labelled and
  grouped by `f29-codigos.ts` (an unknown código goes to `otros`, never dropped); `folio`;
  `estado` verbatim; `fechaPresentacion` from 315; `corrigeFolio` from 9902 (`null` without it);
  `total` from the XML's `<Monto>`. **Never read:** tipo `C` and `R`, the untyped códigos other
  than 9902 (9920 is an IP), the RUT `DeclaracionCnEstados` carries. No `raw`.
- **No stamp field.** Neither route gives SII's stamp as text. Payment wording lives in SII's
  per-declaración events (`EventoFormInterno`); they are left out of the first cut, and the
  estado is never turned into « paid » / « unpaid ».
- **PII and MCP.** The curated códigos are the taxpayer's own tax figures, the class `f29
  formulario` and `f29 overview` already return over MCP; the identity, RUT and IP never leave the
  facade. So the presented form is exposed on the MCP like the propuesta, and its description
  says it carries the taxpayer's own tax data. The audit records action, result, período and
  count only. The PDFs stay unparsed (ADR-022 holds).
- **Rotations.** The permutation the layouts came from (`543D42AD…`, 2026-10-19) was gone on
  2026-12-16, replaced by six. Regenerated from one of them, the layouts are identical except
  `DatosConsultaTerceros` (unused), and the current `RFI_READ_LAYOUT` decodes the answer. The
  extractor needs the renamed stream functions passed by env (`sii-contract/f29.md` § Fase 2).

## Alternatives Considered

1. **Route B, the compacto's text.** Rejected: it misses códigos SII filed (77 among them), its
   stamp is an image, its band loses column order, and it adds a PDF dependency to the core.
2. **`findDeclaraciones(String rut, Formulario, Periodo)`.** Rejected for the first cut: it needs a
   `Formulario` from `findAllFormulario` and answers per período; by folio reads each folio
   directly, rejected and corrected ones included.
3. **A browser through the consulta app (ADR-013's plan).** Rejected: the cold call works over
   HTTP, and the CLI never needs a browser (ADR-027).

## Consequences

- Easier: `f29 formulario --presentada` (and its MCP tool) can show what a filed month is made of,
  per folio, with the remanente.
- Risk: a redeploy renames the permutation's functions and may change a layout; the self-heal
  covers policy and CRCs, a changed layout is « scraper roto » (ADR-020).
- Obligation: the identity códigos and the IP stay out by construction (read by tipo, never by
  « whatever is in the XML »); a new untyped código is never surfaced without its own decision.
