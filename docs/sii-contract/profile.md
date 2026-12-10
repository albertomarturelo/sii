# Wire contract — Profile (Mi SII « datos del contribuyente »)

First-hand observation, no third-party library (ADR-004). Located 2026-12-10 (#321): a
structure-only probe over the HTTP driver with a cookies-only session (key names and value shapes,
never a value; categorical labels shown only after a mask proved them free of identity), and
SII's own client code. Decision: ADR-038. Every value below is **synthetic**: addresses, comunas,
codes and dates are taxpayer data and never land here.

**Account types.** The same shape was observed on an empresa and on a persona account
(2026-12-10, structure only, through `sii profile`): the same `direcciones` and `actEcos` fields,
dates in the formats below, `opc=21` parsed, no U+FFFD in the output. Still to be observed live:
a sucursal row and an ended activity row; both rest on SII's renderer until then.

Surface: `@albertomarturelo/sii-core` `portal/profile-misii.ts`, called by the `profile` task
(`sii profile` / MCP `profile`) under `withSession`: `opc=112`, a pause, then `opc=21`.

## Transport — the Mi SII JSON CGI, form-POST

| | |
| --- | --- |
| endpoint | `POST https://misiir.sii.cl/cgi_misii/CViewCarta.cgi` (`HOSTS.miSiiCarta`) |
| request | `application/x-www-form-urlencoded`: `opc=112` |
| response | `200 application/json` |
| seam | `PortalSession.requestForm` + `JSON.parse`, as `bienes-raices` (`opc=34`) |
| browser | not needed |

Source of the call: Mi SII's `call_cntr_data_contribuyente()` in
`https://misiir.sii.cl/misii/js/misii.min.js` (read 2026-12-10), run by the home's
`carga_inicial()`. Its success handler hands the whole answer to `completarPaneles`, which paints
« Direcciones » (`completarDatosDirecciones(response.direcciones)`), « Actividades económicas »
(`completarDatosActividadesEconomicas`, from `actEcos`), socios and representantes. Decoded as
UTF-8 by the driver: an accented value read back intact live (no U+FFFD).

## Auth — session-keyed (ADR-005)

The request carries no RUT: Mi SII answers for the session principal. The task takes no `--rut`
and refuses a representing pointer before contacting SII. Without cookies the CGI answers
`200 {"codigoResp":-2, "glosaRespuesta":"Error: Autenticacion"}` (observed 2026-12-10, for `opc=112`
and `opc=21`): the facade raises `SessionExpiredError`, never « no address ».

## Response shape (observed 2026-12-10, types only)

Top level:

| key | type | read |
| --- | --- | --- |
| `codigoError` | number | `0` on success; another value ⇒ `descripcionError` verbatim |
| `descripcionError` | string | |
| `sysdate` | null | |
| `contribuyente` | object | required as proof of shape; not curated here (`whoami` reads the identity) |
| `actEcos` | array | ✓ the vigente actividades (#320), below |
| `direcciones` | array | ✓ below |
| `representantes`, `socios`, `timbrajes` | array | never read (third parties, out of scope) |

`direcciones[]` entry (`completarDatosDirecciones` reads the ✓ ones):

| key | observed type | curated as |
| --- | --- | --- |
| `codigo` | str(8) | ✓ `codigo` (« Código Sucursal », leading zeros kept) |
| `tipoDomicilioCodigo` / `tipoDomicilioDescripcion` | str | ✓ `tipo.codigo` / `tipo.descripcion` (observed `1` / `DOMICILIO`) |
| `calle`, `numero`, `bloque`, `departamento`, `villaPoblacion`, `ciudad` | str or null | ✓ same names |
| `comunaCodigo` / `comunaDescripcion` | str | ✓ `comuna.codigo` / `comuna.nombre` |
| `regionCodigo` / `regionDescripcion` | str | ✓ `region.codigo` / `region.nombre` |
| `fechaModiRegistro` | str(21), `YYYY-MM-DD HH:MM:SS.S` | ✓ `desde` (YYYY-MM-DD; the page's « A partir de ») |
| `codigoError`, `descripcionError`, `sysdate` | number / str / null | dropped |
| `rutPropietario`, `dvPropietario` | str | dropped (a third party's RUT) |
| `manzana`, `predio`, `canon`, `tipoPropiedadCodigo`, `tipoPropiedadDescripcion` | str | dropped |
| `telefono`, `fax`, `areaTelefono`, `areaFax`, `correo`, `mail`, `casilla`, `codigoPostal`, `fuente` | null | dropped |

Rules taken from SII's renderer:

- **Order:** by `codigo` as a number (`array.sort((a, b) => a.codigo - b.codigo)`).
- **Phantom row:** « el backend puede mandar 1 elemento con todos los campos vacíos ». SII's page
  treats a row as real only with a `codigo` or one of `calle`, `numero`, `villaPoblacion`,
  `comunaDescripcion`, `regionDescripcion`; the facade drops the rest.
- **Empty:** `null` or `[]` ⇒ « No registra información », a legitimate empty list.
- **Casa matriz vs sucursal:** the page does not tell them apart beyond `tipoDomicilioDescripcion`
  and the « Código Sucursal » column, so neither does the facade. **Not observed:** a second
  address or any `tipoDomicilio` other than `1 / DOMICILIO`. A new type is listed verbatim.

`actEcos[]` entry (observed 2026-12-10; `completarDatosActividadesEconomicas` reads the ✓ ones):

| key | observed type | curated as |
| --- | --- | --- |
| `codigo` | str (digits) | ✓ `codigo` |
| `descripcion` | str | ✓ `descripcion` (the giro, verbatim) |
| `categoriaTributaria` | str(1), e.g. `1` | ✓ `categoria`, verbatim |
| `afectoIva` | str(1), `S` / `N` | ✓ `afectaIva`: `S` ⇒ true, `N` ⇒ false, else null |
| `fechaInicio` | str(10), `DD-MM-YYYY` | ✓ `fechaInicio` as YYYY-MM-DD |
| `codigoError` | number (`0` observed) | the « no registra » rule below |
| `descripcionError` | str (« Contribuyente posee actividades económicas ») | dropped |

Also `contribuyente.glosaActividad` (str) ⇒ `actividades.glosa`, verbatim: the line SII prints
above the table.

Rules taken from SII's renderer: a SINGLE entry whose `codigoError` is 1 means « No registra
información » (SII's client compares the string `"1"`; the observed field is a number, so both
are read); an empty or null list is the same. `actEcos` does not say which activity is the main
one (SII's own comment: « el backend (actEcos) no informa hoy cuál actividad es la principal »).

## Ended actividades — `opc=21`

| | |
| --- | --- |
| request | `year=&opc=21&VIEW=1` (SII's own `call_option(21)`) |
| response | `200 application/json`: `{ numRegistros, listHistoricoGiros }` (top keys observed 2026-12-10) |
| renderer | `call_giros_out` (« Actividades económicas eliminadas ») |

Row keys **from the renderer, not observed live**: `tacnCodigo`,
`tacnDesc`, `categoriaTributaria`, `afectaIva` (note the spelling, not `afectoIva`), `fechaInicio`,
`fechaTermino`. The renderer cuts each date to its first 10 characters and sorts with
`dateOrderKey`, so both of its formats (`YYYY-MM-DD…`, `D-M-YYYY…`) are read; anything else is
`null`. A row with neither `tacnCodigo` nor `tacnDesc`, or an answer without `listHistoricoGiros`,
is « scraper roto ». `listHistoricoGiros: null` is « No registra información ». `numRegistros` was
an integer equal to the list's length on `opc=20` and `opc=21` (observed 2026-12-10, checked as a
boolean), so a `numRegistros` that disagrees with the list is « scraper roto » too.

If this call fails (an SII error, a body not in this shape, the network), `terminadas` is `null`
with `errorTerminadas`, and the rest of the profile stands. That message reaches the model over
the MCP, so it never echoes SII's body. A dead session (`codigoResp -2`) aborts the whole read.

**Bounding the read (ADR-031).** `profile` takes an optional `signal` (an `AbortSignal`, library
only: the CLI and the MCP pass none), checked before the session, before the pause and right
before `opc=21`. A cut throws `AbortedError` (kind `aborted`), never a partial profile; the audit
records `result: 'aborted'` and how many calls were made.

## Other options of the same CGI (not wired)

| `opc` | SII's label (`misii.min.js`) | answer key | status |
| --- | --- | --- | --- |
| `20` | « Direcciones CViewCarta » | `direccionesHistoricas[]` (`codigo`, `cmna`, `tdrccodigo`, `descripcion`, `dir`, `histevento`, `histfechaevento`, `evento`), plus `numRegistros` | row keys observed; deleted addresses of the last 6 years; deferred (ADR-038) |
