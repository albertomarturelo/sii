# Wire contract — RCV (Registro de Compras y Ventas)

Ported from the proven Python `sii-cli` (`portal/rcv.py`) — first-hand
observation, no third-party library (ADR-004). Endpoints/payloads cited from cURL
captured **2026-06-07** (issue #7 spike report; resumen) + Angular bundle
inspection **2026-06-07** (`app.full.min.js?2026428195.js`; detalle). Response
field names: resumen observed in the issue #9 smoke (**2026-06-07**, empresa VENTA
2026-05); detalle in the issue #12 capture (**2026-06-07**, empresa COMPRA 2026-06).
All values below are **synthetic / redacted** — folios, RUTs, razón social and
montos are PII/taxpayer data and MUST NOT land here. **Live-validated from the
TypeScript port 2026-06-28** (persona-natural session, read-only): `getResumen`
COMPRA returned curated rows with the alias keys below matching real data, and
`getDetalle` parsed folios / canonical emisor RUT / ISO dates. See "Live findings".

Surface: `@albertomarturelo/sii-core` `portal/rcv.ts` (`fetchRcvResumen`, `fetchRcvDetalle`), called
by the `rcvSummary` / `rcvList` tasks under `withSession`. Uses the
`PortalSession.requestJson` seam (authenticated JSON POST). The RCV portal is the
Angular SPA at `https://www4.sii.cl/consdcvinternetui/`.

**Body-RUT (ADR-005).** The request body's `rutEmisor`/`dvEmisor` selects which RUT
to query; a session can address any RUT it legally represents. `operate`/`--rut`
feeds this — RCV reaches a represented empresa under the persona's own session.

## Endpoints

| op | endpoint (`POST`, under `…/consdcvinternetui/services/data/facadeService/`) | namespace suffix |
| --- | --- | --- |
| resumen | `getResumen` | `…FacadeService/getResumen` |
| detalle compra | `getDetalleCompra` | `…FacadeService/getDetalleCompra` |
| detalle venta | `getDetalleVenta` | `…FacadeService/getDetalleVenta` |

Namespace prefix: `cl.sii.sdi.lob.diii.consdcv.data.api.interfaces.`. GET → 405.

### Headers (same as the sibling representación facade)

`Content-Type: application/json`, `Origin: https://www4.sii.cl`,
`Referer: https://www4.sii.cl/consdcvinternetui/`, `Accept: application/json, text/plain, */*`.

### Request body — resumen

```json
{
  "metaData": {
    "namespace": "…/getResumen",
    "conversationId": "<TOKEN cookie on www4.sii.cl, empty accepted>",
    "transactionId": "<fresh uuid v4>",
    "page": null
  },
  "data": {
    "rutEmisor": "<operating RUT digits>",
    "dvEmisor": "<operating RUT DV>",
    "ptributario": "<YYYYMM>",
    "estadoContab": "REGISTRO | PENDIENTE | NO_INCLUIR | RECLAMADO",
    "operacion": "COMPRA | VENTA",
    "busquedaInicial": true
  }
}
```

`busquedaInicial` goes on Registro's resumen only; the other three sections send none (see
« Secciones del Registro de Compras »).

### Request body — detalle

Same as resumen plus three fields in `data`: `codTipoDoc` (the DTE type from a prior
resumen), `accionRecaptcha` (`RCV_DETC` compra / `RCV_DETV` venta), `tokenRecaptcha`.

**reCAPTCHA (observation, not spec).** The SPA's `recaptchaService.pedirToken`
(bundle 2026-06-07) is a **no-op** returning the literal sentinel `"t-o-k-e-n-web"`;
the bundle never loads Google's reCAPTCHA SDK and SII's backend accepts the sentinel.
Smoke-test before relying on this — SII may tighten the contract.

## Response

Rows under `data[]` (fallbacks `datos`). Envelope validated with **zod** (ADR-011);
per-row curated projection is **alias-tolerant** (observed name first) + `raw`
carries the full row (ADR-004 curated+raw).

### Resumen row — `rsmn*` (counts/amounts) + `dcv*` (type metadata) prefixes

| logical field | observed key (aliases) |
| --- | --- |
| código tipo doc | `rsmnTipoDocInteger` (`codTipoDoc`, `codigoTipoDoc`, `tipoDoc`) |
| descripción | `dcvNombreTipoDoc` (`descTipoDoc`, `glosaTipoDoc`) |
| total documentos | `rsmnTotDoc` (`totDoctos`, `totalDoctos`) |
| monto exento | `rsmnMntExe` (`mntExento`) |
| monto neto | `rsmnMntNeto` (`mntNeto`) |
| monto IVA | `rsmnMntIVA` (`mntIVA`, `montoIVA`) |
| monto total | `rsmnMntTotal` (`mntTotal`) |

Envelope-level `totDocRes` (int) = total document count; no aggregate monto totals at
envelope level (the UI sums rows client-side).

### Detalle row — `det*` prefix

| logical field | observed key (aliases) | notes |
| --- | --- | --- |
| folio | `detNroDoc` (`nroDoc`) | |
| RUT emisor body / DV | `detRutDoc` / `detDvDoc` | canonicalised to `<body>-<DV>` |
| razón social | `detRznSoc` (`rznSoc`) | PII |
| fecha emisión | `detFchDoc` | `DD/MM/YYYY` → ISO `YYYY-MM-DD` |
| fecha recepción | `detFecRecepcion` | `DD/MM/YYYY HH:MM:SS` → ISO |
| fecha acuse | `detFecAcuse` | from SII's renderer (bundle 2026-12-16), not yet observed filled; same normalisation |
| fecha reclamo | `detFecReclamado` | from SII's renderer (bundle 2026-12-16), not yet observed filled; same normalisation |
| montos exento/neto/IVA/total | `detMntExe` / `detMntNeto` / `detMntIVA` / `detMntTotal` | |
| evento receptor (+ leyenda) | `detEventoReceptor` / `detEventoReceptorLeyenda` | |

Tax-special fields (activo fijo, IVA uso común, Ley 18211, tabaco, vehículos, …) are
NOT curated — they remain in `raw`.

### Error envelope + status codes (observed live 2026-06-28)

Shared SDI envelope under `respEstado`. Codes observed:

| `codRespuesta` | meaning | handling |
| --- | --- | --- |
| `0` | OK | parse `data[]` rows |
| `3` | **consulta válida SIN MOVIMIENTOS** for that (RUT, período, lado) — `data` empty, `msgeRespuesta` null | **empty result, NOT an error** |
| other ≠ 0 | real rejection | message (`msgeRespuesta`, fallback `codError`) surfaced **verbatim** (`RcvError`, ADR-004); never retried |

Confirmed live: a persona's self VENTA and a represented empresa's COMPRA both returned
**code 3** (no rows); treating it as an error (the original bug) surfaced a misleading
"SII rechazó…". Empty `data[]` under code 0 is likewise a legitimate "no documents".

## Curated shapes

- `RcvResumen { rut, periodo, side, seccion, rows: RcvResumenRow[], totalDocumentos }`.
- `RcvDetalle { rut, periodo, side, seccion, codigoTipoDoc, docs: RcvDetalleDoc[] }`, each doc
  curated (~13 fields) + `raw`.

## Secciones del Registro de Compras (#337)

SII's FAQ 001.003.6972 names four sections of the Registro de Compras. The SPA selects one
with `estadoContab`.

**From the SPA's bundle** (`https://www4.sii.cl/consdcvinternetui/app.full.min.js`, served
without a session, read 2026-12-16):

- `Constantes`: `ESTADO_CONTAB_REGISTRO: "REGISTRO"`, `ESTADO_CONTAB_PENDIENTE: "PENDIENTE"`,
  `ESTADO_CONTAB_NO_INCLUIR: "NO_INCLUIR"`, `ESTADO_CONTAB_RECLAMADO: "RECLAMADO"`.
- One controller per section, all COMPRA: `CompraRegCtrl` (sección 1), `CompraPenCtrl` (2),
  `CompraNoInCtrl` (3), `CompraRecCtrl` (4). **VENTA has no sections**: `VentaCtrl` reads its
  resumen with `REGISTRO`. The core refuses another section with VENTA locally
  (`ValidationError`, kind `validation`) instead of sending a body SII's client never sends.
- Resumen body: Registro uses `getDataReg` (adds `busquedaInicial`); Pendientes, No incluir
  and Reclamados use `getData` (no `busquedaInicial`).
- Detalle body: `DetalleCtrl` sends the active section's `estadoContab` on `getDetalleCompra`.
  Its VENTA call sends `operacion: ""` and `estadoContab: ""`; ours keeps `VENTA` / `REGISTRO`,
  live-validated 2026-06-28, and is not changed.
- The detalle table's template, per section:

  | sección | dates painted | event label |
  | --- | --- | --- |
  | Registro (1), No incluir (3) | `detFecRecepcion`, `detFecAcuse` | `detEventoReceptor` (`C`, `A`, `P`, `G`, `I`), tooltip `detEventoReceptorLeyenda` |
  | Pendientes (2) | `detFecRecepcion` only | none; a « Dar Acuse de Recibo » button for tipos 33/34/43 (a write, out of scope) |
  | Reclamados (4) | `detFecRecepcion`, `detFecReclamado` | none |

  The VENTA template paints `detFecAcuse` with the label and `detFecReclamado` with `R`.

**Observed live 2026-12-16** (read only, `getResumen` COMPRA): SII accepts all four values.
An empty section answers `codRespuesta` 3 with `data` empty and the same envelope keys as
Registro (`data`, `totDocRes`, `tieneEmisorAgresivo`, `pDB`, `verF29`, `dataCabecera`,
`metaData`, `respEstado`), so it reads as an empty result.

**Still to observe** on an account with a factura received less than 8 days ago and no answer
(#337 was closed with these noted):

- which `ptributario` lists a pending document (the período of its emisión, or of its
  recepción);
- on a Pendientes row: whether `detFecRecepcion` is filled and is the date and time of
  reception at the SII, and what `detEventoReceptor` carries with no event and after an
  acceptance of the content alone;
- `detFecAcuse` / `detFecReclamado` filled, in the format the normalisation expects.

## Live findings (2026-06-28, persona-natural session, read-only)

- **Resumen + detalle field aliases CONFIRMED** against real COMPRA data: curated
  rows populated (`rsmnTipoDocInteger`, `dcvNombreTipoDoc`, `rsmnTotDoc`, `rsmnMntTotal`,
  envelope `totDocRes`; detalle `detNroDoc`, `detRutDoc`/`detDvDoc`, `detFchDoc`,
  `detMntTotal`). No new aliases needed.
- **`codRespuesta` 0 / 3** semantics (table above) — code 3 = sin movimientos.
- **RCV is BODY-RUT — `--rut`/operate reaches a represented empresa (ADR-005).**
  Under the persona's own session, `getResumen` for the represented empresa
  (`rutEmisor`/`dvEmisor` = the empresa) returned **code 0 + a VENTA row** — i.e. the
  operating-RUT override DOES reach the empresa's RCV. This confirms the ADR-005
  body-RUT assumption for RCV (partial answer to the operate-reach spike #15; the
  session-keyed surfaces F29/F22/BHE are still open).
- Extra envelope keys seen (kept in `raw` / ignored): `tieneEmisorAgresivo`, `pDB`,
  `verF29`, `dataCabecera`, `metaData`.

## TODO — remaining

The « Still to observe » list of the sections above. Observe the full `respEstado` code map (auth/expired, rate-limit, bad-params) and the
detalle response for a represented empresa; capture VENTA resumen field names against
non-empty data (only COMPRA had volume in the validated session).
