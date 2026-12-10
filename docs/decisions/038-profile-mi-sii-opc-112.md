# ADR-038: `profile` — the account's domicilio and actividades económicas, from Mi SII

## Status

Accepted — 2026-12-10

## Context

No surface reads where a taxpayer is registered (#321) or which actividades económicas it holds
(#320). Giro and acteco appear only as emisor fields of the emit forms. A probe of 2026-12-10
(structure only, over the HTTP driver) and SII's own client (`misii.min.js`, read 2026-12-10)
found the source:

- Mi SII paints every panel of its home (direcciones, actividades, socios, representantes) from
  one call, `call_cntr_data_contribuyente`: `POST misiir.sii.cl/cgi_misii/CViewCarta.cgi`, form
  `opc=112`, JSON. Its top keys: `contribuyente`, `actEcos[]`, `direcciones[]`, `representantes[]`,
  `socios[]`, `timbrajes[]`. The inline `DatosCntrNow` that `whoami` reads carries `direcciones[]`
  but no `actEcos`; the client's call to paint from it is commented out.
- The ended activities come from `opc=21&VIEW=1` (`listHistoricoGiros`, painted by
  `call_giros_out`); the deleted addresses from `opc=20` (`direccionesHistoricas`).
- Without cookies both `opc=112` and `opc=21` answer `200 {"codigoResp":-2,"glosaRespuesta":"Error:
  Autenticacion"}`, the answer `opc=34` gives (ADR-032, #236).
- The request carries no RUT: Mi SII answers for the session principal.

## Decision

- **Verb `sii profile` / MCP `profile`** (`readOnlyHint`): the « fuller whoami » ROADMAP already
  places under Session & identity. `whoami` stays one read of `DatosCntrNow`. Facade
  `portal/profile-misii.ts`, task `tasks/profile.ts`.
- **Session-keyed** (ADR-005): no `--rut`; a representing pointer is refused up front with
  `assertOperatingSelf`, as `bienes-raices` does, so nobody reads the principal's profile thinking
  it is the empresa's.
- **Transport:** `requestForm` to `HOSTS.miSiiCarta`, `JSON.parse`, a zod envelope `.loose()`.
  `codigoResp` -2 ⇒ `SessionExpiredError`; a body that is not JSON or does not parse ⇒ "scraper
  roto"; another non-zero `codigoResp` ⇒ SII's `glosaRespuesta` verbatim. A dead jar bounced by
  redirect is caught by the seam (#139).
- **`direcciones[]`** (#321), in SII's order by `codigo`, as `completarDatosDirecciones` paints
  them: `{ codigo, tipo: { codigo, descripcion }, calle, numero, bloque, departamento,
  villaPoblacion, ciudad, comuna: { codigo, nombre }, region: { codigo, nombre }, desde }`. Text is
  SII's, trimmed, never normalised; `desde` is `fechaModiRegistro` (`YYYY-MM-DD HH:MM:SS.S`
  observed) as `YYYY-MM-DD`, else `null`. Casa matriz and sucursal are NOT split by us: SII's page
  lists every address with its « Código Sucursal » and `tipoDomicilioDescripcion`, and only
  `1 / DOMICILIO` was observed. A consumer reads `tipo`; a new type is listed, never guessed. An
  entry with no `codigo` and no address field is dropped: SII's own client does so (« el backend
  puede mandar 1 elemento con todos los campos vacíos »).
- **`actividades`** (#320): the vigentes from `actEcos[]` (`codigo`, `descripcion`,
  `categoriaTributaria`, `afectoIva`, `fechaInicio` `DD-MM-YYYY`, all observed) and the ended ones
  from `opc=21` (`tacnCodigo`, `tacnDesc`, `categoriaTributaria`, `afectaIva`, `fechaInicio`,
  `fechaTermino`: from the renderer, not observed, ADR-034). Each: `{ codigo, descripcion,
  categoria, afectaIva, fechaInicio, fechaTermino }`. `categoria` stays SII's string; `afectaIva`
  is `S` ⇒ `true`, `N` ⇒ `false`, else `null`. A single `actEcos` entry with `codigoError` 1 is
  « no registra », as SII's client reads it. Also `glosaActividad` from `contribuyente`. A row of
  `opc=21` lacking the renderer's fields is an error, never an empty list.
- **Curated, NO `raw`.** Dropped: `rutPropietario`/`dvPropietario`, `manzana`/`predio`, `canon`,
  `tipoPropiedad*`, every teléfono/fax/correo field, `fuente`, and the whole of `representantes`,
  `socios` and `timbrajes` (third parties, out of scope). The domicilio of a persona natural is the
  user's own PII: the CLI help and the MCP description say so; the audit records the RUT and
  counts only.
- **Two paced calls** once the actividades land (#320), `opc=112` then `opc=21`. A failed `opc=21`
  leaves `actividades.terminadas` `null` (unknown, with `errorTerminadas`), never `[]`; a dead
  session aborts the read.
- **Delivery:** #321 ships the verb with `direcciones` and this ADR; #320 adds `actividades`.
  Each facade's tests cover the ADR-036 read states (`con-datos`, `vacio`, `inesperado`,
  `sesion-muerta`); they move into `testing.scenarios` when that catalog lands.

## Alternatives Considered

1. **Flags on `whoami`** (`--domicilio`, `--actividades`, like `--atributos`). Rejected: each flag
   adds a second request to what is today one read, and the identity read every login depends on
   would carry two more failure modes.
2. **Two verbs, `domicilio` and `actividades`.** Rejected: two reads of the same `opc=112`, two
   verbs outside ROADMAP's table, for one page of SII's.
3. **`DatosCntrNow.direcciones` for the domicilio.** Rejected: it has no `actEcos`, so #320 needs
   `opc=112` anyway, and SII's own client paints the panel from `opc=112`.
4. **The public « Situación tributaria de terceros ».** Rejected: a consulta about another RUT,
   not the principal's registration, and not probed; `opc=112` already answers both issues with
   the session we hold.
5. **Deleted addresses (`opc=20`) now.** Deferred: #321 does not ask for them, and their rows use
   another shape (`dir`, `cmna`, `histfechaevento`). They can join `profile` later.

## Consequences

- Easier: one browser-free verb answers « where am I registered, and for which activities », with
  SII's own words.
- Second JSON CGI over `requestForm` with the in-band `-2`: ADR-032 asked that this pattern go into
  `conventions/sii-wire.md` when a second one appeared; it goes there with #321.
- Risk: a sucursal and an ended activity were not observed live. Both rest on SII's client code;
  a mismatch is an error, not a guess. The wire contract marks them « from the renderer, not
  observed » until a live read confirms them.
