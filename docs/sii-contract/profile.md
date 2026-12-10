# Wire contract — Profile (Mi SII « datos del contribuyente »)

First-hand observation, no third-party library (ADR-004). Located 2026-12-10 (#321): a
structure-only probe over the HTTP driver with a cookies-only session (key names and value shapes,
never a value; categorical labels shown only after a mask proved them free of identity), and
SII's own client code. Decision: ADR-038. Every value below is **synthetic**: addresses, comunas,
codes and dates are taxpayer data and never land here.

Surface: `@albertomarturelo/sii-core` `portal/profile-misii.ts`, called by the `profile` task
(`sii profile` / MCP `profile`) under `withSession`.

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
| `actEcos` | array | the vigente actividades (#320) |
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

## Other options of the same CGI (not wired)

| `opc` | SII's label (`misii.min.js`) | answer key | status |
| --- | --- | --- | --- |
| `20` | « Direcciones CViewCarta » | `direccionesHistoricas[]` (`codigo`, `cmna`, `tdrccodigo`, `descripcion`, `dir`, `histevento`, `histfechaevento`, `evento`), plus `numRegistros` | row keys observed; deleted addresses of the last 6 years; deferred (ADR-038) |
| `21` | « Giros / Actividades » | `listHistoricoGiros[]` (`tacnDesc`, `tacnCodigo`, `categoriaTributaria`, `afectaIva`, `fechaInicio`, `fechaTermino`, from `call_giros_out`), plus `numRegistros` | the ended activities (#320); row keys from the renderer, not observed |
