# SII wire rules

How this repo talks to SII: transports, parsing, sessions, writes and pacing. Loaded on
demand (ADR-033), not in every session: read it before changing
`packages/core/src/` (`portal/`, `tasks/`, `auth/`, `adapters/`), `packages/cli/src/commands/`,
`packages/mcp/src/tools/` or `docs/sii-contract/`, and before a write
against the live SII. Moved verbatim from `docs/CONVENTIONS.md` « SII domain rules », except
the three rules that guard the account (session detection, no retry after a block, Mod-11
before a login), which stay always on there. A new SII wire rule is added here, every other
rule to `CONVENTIONS.md` (ADR-007).

- **No third-party SII libraries.** Every selector, endpoint, and payload
  constant is derived from first-hand observation of the live SII source (HTML,
  JS, WSDL, official PDFs) and cited in a code comment, e.g.
  `// observed at <URL> on <YYYY-MM-DD>`. (ADR-004)
- **Prefer inline structured data over DOM scraping.** Where the portal ships a
  JS object (e.g. `DatosCntrNow`) or an inline data map, read THAT, not the
  rendered DOM. Cite the variable name and observation source.
- **Wire contracts are documented under `docs/sii-contract/`** per surface, with
  the request shape, response shape, and observation date. (ported sii-py ADR-020)
- **Locate a SII app through its public catalog, never through a host Mi SII hard-codes
  (ADR-035).**
  - Mi SII's `linkexterno` map names `emin.sii.cl` URLs. That host is SII's internal / QA one:
    from outside it does not resolve (`ERR_NAME_NOT_RESOLVED`, observed 2026-11-12).
  - The public URL comes from the `menuSOL` catalog in `zeusr.sii.cl/admin/js/tramites_misii.js`,
    looked up by the entry's `id` (e.g. 1368 « Consulta Integral F29 » →
    `www4.sii.cl/sifmConsultaInternet/…`). It is public and lists every online service (625
    entries).
  - Before replaying an app's call, trace where each request value comes from (an app-JS constant,
    the session, an earlier call's answer). Only the calls that feed a value are needed.
- **Authenticated SPA-JSON facades go through `PortalSession.requestJson`.** The
  `www4.sii.cl` SDI endpoints (RCV, representación, …) are reached via the seam's
  authenticated JSON POST (the session cookies ride along), never a bespoke HTTP
  client. Cite the endpoint + observation date; surface the `respEstado` error
  envelope verbatim; curated + `raw`. (ADR-003 / ADR-004)
  **A non-JSON body is classified by URL + content-type, never by "does the body look
  useful".** `requestJson` resolves parsed JSON ONLY. A `LOGIN_HOST` landing or an HTML
  body ⇒ `SessionExpiredError` (re-login fixes it). Anything else that fails to parse ⇒
  `UnexpectedResponseError` carrying the endpoint, status, content-type and the first ~80
  chars of the body verbatim — observed 2026-09-11 (#111): a LIVE session on the cte-api
  `obtenerValorParametro` gets `200 text/plain` with a bare URL (the "modificar email"
  SPA), which is not a dead session and must not read as one, and whose body is exactly
  what tells you the endpoint is wrong. Never return the raw string from the seam: a bare
  value would sail past the facade's zod envelope (ADR-011) and hide a broken endpoint;
  the fix for such an endpoint is to call the RIGHT one, not to relax the seam.
  **A facade's catch lets `NetworkError` through, like `NotAuthenticated` (#215).** SII never
  answered, so it is not SII's response and must not read as « no es JSON »: the HTTP driver
  raises it with the host and Node's cause, and it is not a `SiiError`, so a composite read
  aborts on it. Six facades relabelled it before this rule.
- **SII free text is repaired where a facade curates it, with `format/text.ts`'s
  `repairMojibake` (`repairedText` for a wire value).** Some endpoints serve text
  DOUBLE-ENCODED (the UTF-8 bytes of an already-mojibaked string), so even a correct decode
  yields `DeclaraciÃ³n`: the DTE borradores (2026-09-08), one F22 terceros title (2026-10-21),
  the F22 estado and historial glosas (2026-11-09, GH-264), each mixed with clean text. The
  encoding is Windows-1252, not Latin-1 (`LIQUIDACIÃ“N`, GH-271). The repair acts only on the
  `Ã`/`Â` + continuation pair with a clean UTF-8 round trip, so clean accents stay. Glosas, descripciones and titles go through it; codes, folios, dates, montos
  and anything sent back to SII never do. Fixed three times in three facades before this rule.
- **Inline-JS-map facades (legacy CGIs) GET the page with `requestText` and parse the map
  statements with `readInlineMap`, NOT `requestJson`, never `evaluate`.** Some surfaces
  (BHE/BTE on `loa.sii.cl/cgi_IMT/`) serve an HTML skeleton whose tables are filled
  client-side from global JS maps (`xml_values`, `arr_informe_mensual`) that the HTML itself
  writes as literal statements (`name['k'] = "v";`, `formatMiles('<n>', …)`, `+= <n>`;
  observed 2026-10-26, #222). `readInlineMap` replays them in document order and drops a key
  whose statement it cannot evaluate, so an unknown shape reads as missing, never as a guess.
  The `.sii.cl` session cookie carries on a plain GET; a dead jar lands on `LOGIN_HOST` and
  the driver raises `SessionExpiredError`. NEVER scrape the rendered DOM (the cells hold the
  filling JS). Cite the CGI + observation date; pace pagination via `Clock.sleep`. A page
  whose JS computes the values (expressions, not literals) is a browser surface: ask for
  `engine: 'browser'` and say so in its contract. (ADR-003 / ADR-004 / ADR-027)
- **An HTML table parser preserves blank cells, maps by POSITION, and fails loud on an
  unexpected cell count.** Never drop empty cells before indexing: SII renders a legitimately
  absent value as a blank cell (a `PRV` document has no folio), so filtering it slides every
  later column one place left and yields a plausible row with the values under the wrong names —
  no error, and `Number('2026-09-08')` ⇒ `NaN` ⇒ `null` in the JSON, so even the broken value
  disappears. Read a blank cell (empty, a raw U+00A0, or `&nbsp;`) as `null`, and raise "scraper
  roto" when the row's cell count is not EXACTLY the observed one — exactly, not a minimum,
  because a blank cell BEFORE the first mapped column shifts the row just as badly as a dropped
  one. `dte-public.ts` (`cell()`) is the template; `dte-mipyme.ts` `parseEmitidas` was fixed into
  it (#92). (ADR-004)
- **A JSON render grid (colspan/rowspan cells) is laid out the way SII's page lays it out, not by
  position alone (#308).** SII does not always emit the filler under a rowspan, and a colspan can
  run past the data. Its page is right because the browser places each cell in the next free slot.
  So a labelled cell skips a slot a rowspan above holds, a row that ends early is completed by those
  slots, and span parts past the grid are dropped. Every other mismatch stays "scraper roto",
  including a row that misses a filler AND puts a null cell on a free slot (its count adds up, its
  labels may not). `f22/terceros.ts` `columnas()` is the template.
- **A value that looks wrong is returned as SII printed it, never "repaired" (#307 → #311).** The
  F22 terceros ítem 40 monto came as `"123456.78"`-shaped text, the factura's total divided by
  100. Truncating it to integer CLP (0.24.0) hid the two digits that prove SII's error; rescaling it
  would guess a factor that turns 100× wrong the day SII changes its format. Parse the shape SII
  uses into its plain value (here a number with its decimals), document the anomaly in the
  contract, and let the user take it up with SII. A rule that changes SII's digits needs an ADR.
- **Unauthenticated public consultas go through `PortalDriver.requestPublic`.** A
  login-free CGI (DTE-authorized) is a cold, session-less, browser-free HTTP request
  (Node `fetch`, charset-aware) — not a `PortalSession`. Still a task + seam (audited),
  never a bespoke client in the facade. (ADR-014)
- **Authenticated HTML form-POST write flows go through `PortalSession.requestForm`.** The
  legacy `loa.sii.cl/cgi_IMT/` `TMBECN_*` CGIs (BHE emission) take `x-www-form-urlencoded`
  POSTs and return HTML, so they use `requestForm` (authenticated peer of `requestPublic.form`),
  NOT `requestJson` (JSON-only, treats HTML as a login wall). The login-wall check is URL-based
  (landing on `LOGIN_HOST`) since an HTML body is expected. Parse the response's inline
  `xml_values` with in-house helpers (single- AND double-quoted; `formatMiles("<n>")` amounts);
  read JS-built `<select>` values from their backing map (`iddir1`), never from the static HTML.
  (ADR-017)
- **Mi SII's `CViewCarta.cgi` is one JSON CGI behind many `opc` values; each read follows one
  pattern (ADR-032, ADR-038).** `requestForm` with SII's own form (`misii.min.js` names the `opc`
  of every panel), then `JSON.parse` and a zod envelope `.loose()`. `codigoResp` -2 is the dead
  session (`SessionExpiredError`), checked before anything else; another non-zero code is SII's
  `glosaRespuesta` verbatim; a body that is not JSON or not the observed envelope is "scraper
  roto". Before wiring a new `opc`, POST it without cookies and record the answer. Field names
  and the rules a panel applies (sort order, a blank phantom row SII's page hides) come from the
  function that paints it, cited by name. Two facades use it: `opc=34` (bienes raíces) and
  `opc=112` (profile); a third shares a helper with them.
- **Authenticated GWT-RPC read facades go through `PortalSession.requestText` (a cold replay),
  NOT `requestJson` (ADR-020).** The legacy GWT apps (`www3.sii.cl/sispadinternet` — peticiones
  administrativas; F29 Fase 2 later) speak GWT-RPC: a `text/x-gwt-rpc` POST (`5|0|7|…`) returning a
  `//OK[…]` object graph — neither JSON nor HTML. Reach them by a **cold authenticated POST** (never
  by driving the SPA — that is the F29-Fase-2 fragility): `requestText` (authenticated raw GET/POST
  → text, the peer of `requestPublic`) replays the call; the `.sii.cl` cookie authorizes, no warm-up
  needed. The GWT **token arg is NOT validated** (send a constant placeholder; auth is by cookie +
  the RUT param). The **policy hash IS validated** and rotates on redeploy → source it at runtime by
  a `requestText` GET of the permutation JS, cache it, and **self-heal** on a refusal.
  **A self-heal is built on the refusal SII really sends, observed live, never on the one the
  protocol documents (#191).** SISPAD answers a stale policy with a `500` and GWT's stock text, not
  an `//EX`; the heal waited for the `//EX` and never ran, while a test with an invented `//EX`
  passed. Send a bogus hash to a READ to see it. That text also covers any server failure, so resend
  once, and only if the permutation gives the service a different policy. Build the request + decode `//OK[…]` in an in-house `portal/gwt.ts`
  (stdlib only, no third-party GWT lib); `//EX[…]` business message ⇒ **verbatim** (ADR-004),
  `LOGIN_HOST` bounce ⇒ `SessionExpiredError`, and so is the IN-BAND login wall SISPAD answers a
  dead jar with (`200` `//EX[…"302|https://zeus.sii.cl/<login path>?…"…]`, #287), changed
  shape ⇒ "scraper roto". The decoder is
  **schema-directed** — the per-type field layout is **derived from the compiled permutation's
  deserializers** (`gwt-schema.ts`, regenerated by `docs/sii-contract/*-schema-extract.py`), NOT
  reverse-engineered from response samples (which can't be complete — different rows expose
  different types). Key the schema by **class name** (the per-type CRC rotates on recompile; the
  layout does not). Body-RUT (validate `--rut` vs the operable set, like RCV). PII-dense (own +
  functionary + third-party) ⇒ NO `raw`, tight allowlist. (ADR-020)
  **What a decoded field MEANS comes from SII's names, never from how its value looks (#191).** The
  wire has no field names, and `peticiones list` took position 12 for the número because it held a
  plausible integer: it was `etptId`, the id of the latest estado, and it changed on every
  transition. The permutation names every member: the class's compiled `toString()` labels them
  (`"PeticionTo [petcId="+this.ib+…`) and its deserializer assigns them in wire order. Check the
  screen's renderer for which one SII paints under a label (« Folio » → `petcFolio`), record the
  name next to the index in the contract, and have the fixture write the look-alike field with a
  different value, so reading the wrong one fails a test.
  **GWT writes (protocol 7, rfiInternet — the F29 submit) follow the same rules in reverse
  (#159)**, the in-band login wall included (#291, `sii-contract/f29.md` § Submit). The encoder is `Gwt7Codec` in `portal/gwt.ts`; write layouts come from the
  permutation's SERIALIZERS (`rfi-schema.ts`). A node carries its class name only; the CRC of every
  signature, like the service's policy, is read from the live permutation at call time and never
  written as a constant. A class or field missing from the layouts throws "scraper roto"; nothing
  is guessed. Verify a new codec against real captures **locally** (an env-gated test), and commit
  only synthetic fixtures. **The encoder reproduces the client JRE's object identity**: two
  equal Strings, and two equal boxes that `valueOf` caches (every `Boolean`; `Byte` / `Short` /
  `Integer` / `Character` in -128..127), are ONE object, written once and then
  back-referenced. A request rebuilt from decoded responses differs from the browser's bytes
  without it (Strings: #160; boxes: #161).
- **When SII computes something client-side, port SII's own compiled code, never write the rule
  ourselves (#160).** The F29 form's formulas, its decimal arithmetic and its storage rules live
  in the rfiInternet permutation (`PG`, `rK`/`sK`, `rC`/`jC`, `jL`…). Read the function, cite it
  by its observed name and the permutation's strong-name, and keep SII's quirks as observed
  (`ROUND(-12.5) = -11`, `-0.0`). Deviate only where SII's code is plainly broken (two
  negatives wrap in its subtraction), and say so in a comment. The proof is a byte-for-byte
  equality against the browser's real request, checked locally from a capture: matching values
  alone missed three rules (store-through-widget, zero as `''`, String identity).
  **Port the branch, not the effect you observed (#221).** Two captures of one screen can agree
  with a rule that is only a special case of SII's: every propuesta cell arrived read-only, so
  "hide every widget" matched both byte for byte, and a second screen (the customizado form)
  broke it. Read the condition in the client (`wM`'s `z`) and port it, then prove it on a
  capture of each screen the code drives.
- **Document downloads go through `PortalSession.requestBinary` + the `FileSink` seam, and a
  task returns a DESCRIPTOR, never bytes (ADR-022).** A surface that produces a file (first:
  `f29 pdf`) takes the response body UNDECODED (`requestBinary` — running a PDF through
  `TextDecoder` corrupts it), writes it through the `FileSink` seam (never `node:fs` directly —
  the pure barrel must stay Node-free, ADR-016), and returns `{tipo, path, archivo, bytes,
  contentType, …}`. **Never base64 the bytes into the result**: these documents are PII-dense,
  so their contents must not enter the LLM's context (ADR-006), and a ~34 KB PDF is tens of
  thousands of tokens nobody reads. `Runtime.files` is OPTIONAL (like `secrets`) so an embedded
  consumer isn't forced to supply one; a task that needs it and finds it missing raises an
  actionable error. **Success is decided by `content-type` + magic bytes, NEVER by HTTP status**
  — SII answers `200` for its own error page AND for the login-wall bounce (observed). The
  destination directory is a REQUIRED task argument (the pure core cannot know `$HOME`); each
  SURFACE applies the default from `documentosDir()` (`./node` subpath; it follows `SII_HOME`,
  #164). Compose the local
  filename yourself — SII's `Content-Disposition` is generic and carries no folio/período.
- **Write surfaces are two-phase, session-keyed, confirm-gated, PII-free in the audit (ADR-017).**
  A state-changing op (first: `bte emit`) exposes a non-mutating PREVIEW (server computes the
  result without committing) split from the ISSUE step. The CLI defaults to the preview; the real
  write needs an explicit `--confirm <echo>` (double-entry of a load-bearing value, e.g. the gross
  total). The MCP `*_emit` tool carries `destructiveHint: true` + an explicit `confirmar` + amount
  echo, with an honest "issues a legally-binding document" description. Audit every attempt with
  the result id (folio) only — never the counterparty / amount / free-text (PII/business data).
  **Never retry a write after a SII error.** Server-computed values (retención rate) are READ from
  the form, never hardcoded. Live-validate the ISSUE path against a real (needed) document — never
  a throwaway.
- **A write that creates a debt stops at the declaration and returns SII's payment link (ADR-029).**
  We never pay. The result carries `pagoUrl` (`null` when nothing is owed): SII's own payment
  entry, which the user opens in THEIR browser and authenticates there themselves. The link must
  carry no session material from our jar. If SII's only link embeds a session-bound token, return
  the generic entry point plus the folio. Never inject our cookies into the user's browser
  (ADR-006). The confirm echo guards against a mistake, not against an unattended agent; say so
  in the ADR of every write surface an agent can reach. `f29 submit` is the template.
- **SII's validation is never proof that a write is complete (ADR-029 amendment).** SII's
  validator answered "no presenta errores" on an F29 missing the remanente (77). Before an
  irreversible call, check what SII validated against the source it came from (the propuesta,
  the formulas), and refuse on any disagreement without contacting the irreversible endpoint.
  **An ambiguous outcome is resolved by reading state, never by resending:** a second F29 send
  is a rectificatoria. Only the server's own refusal proves the irreversible call had no effect
  (rfiInternet's `//EX`, raised as `F29RechazoError`). A lost answer, a body that does not parse
  or a dead session after the call was sent is UNCONFIRMED: read the state, and say so when it
  does not settle it. An error class shared by "SII said no" and "we could not read SII's
  answer" must not decide this (#193 review).
- **Classify every item with a read before a batch of irreversible writes; never extrapolate
  from a sample (#221).** A few períodos read « sin propuesta » and the rest were assumed alike;
  most of them had a propuesta, and only the task's guard kept the first one from being filed
  wrong. The full read can also change the question, not just the list: it may show the items
  are not owed at all (a segunda categoría taxpayer owes no F29 sin movimiento, SII FAQ
  001.130.1154). Read the whole set first, report it, and ask before the batch. A write route
  that SII opens for any período checks the período itself (ended, previous month filed): SII
  will not.
- **A row shape never seen populated comes from SII's own renderer, and a mismatch is an error
  (ADR-034).** When a live probe only ever returns the empty answer, take the curated field names
  from the JS function SII uses to paint those rows (cite it by name, e.g. `setDisplayAnotaciones`
  in `misii.min.js`), and mark them « from the renderer, not observed » in the contract. A
  non-empty response whose rows lack those fields is a source `error`, never an empty list.
  Before wiring the CGI, also record each empty code and the cookie-less answer: an unknown code
  is an error, never "no rows".
- **Wire parsing is zod-at-the-boundary + alias-tolerant rows (ADR-011 / ADR-004).**
  Validate the SDI ENVELOPE with zod (`respEstado` block + the `data[]` array; use
  `.loose()` so unobserved fields survive into `raw`). Project each row into the
  curated shape with an **alias-tolerant** lookup (an ordered tuple per logical
  field, OBSERVED NAME FIRST; extend with a `// observed …` citation when SII serves
  a new key). Empty `data[]` is a legitimate "no rows", never an error. zod stays at
  the boundary only — curated domain types are plain TypeScript. `representacion.ts`
  predates this (hand-rolled, pre-zod) and may be migrated; `rcv.ts` is the template.
- **A field one feature adds to a shared schema never breaks another feature's read (#214).**
  `DatosCntrNow` is the identity read every login depends on, and `alertas` reads more fields
  off the same object. Such a field carries `.catch(null)`, so an unexpected type on some account
  loses only that field (its consumer reads it as unknown), never the whole parse. Applied twice
  before it was written down: `atributos` (#208), then the three `contribuyente` window fields.
- **Domain read surfaces own a per-module file + a register fn (no barrel churn).**
  Each module ships `cli/src/commands/<mod>.ts` (`register<Mod>(program, runtime)`)
  and `mcp/src/tools/<mod>.ts` (`register<Mod>Tools(server, runtime)`); `program.ts`
  / `server.ts` call it from ONE append-only line. This keeps the shared command tree
  conflict-free across parallel module worktrees (ADR-007). `rcv` sets the pattern.
- **Curated + raw for rich payloads.** When SII returns 30+ fields per row,
  expose a curated typed shape (~10–15 fields) plus a `raw` carrying the full
  payload for tax-special edge cases. **Exception: drop `raw` when the
  non-curated data is PII, not tax detail.** F22's uncurated fields are pure
  identity/bank PII (RUT, dirección, email, número de cuenta) — every tax código
  IS curated — so F22 exposes NO `raw` at all, keeping that PII off every surface
  / the LLM / the audit log. **BTE/BHE joins this no-`raw` camp (live BUG-1):** a
  boleta ROW mixes counterparty data with the taxpayer's OWN identity on both sides
  (emitidas `usuemisor` = self emitter, recibidas `nombre_receptor` = self receptor),
  and the own-identity field set is not provably enumerable — so a per-field denylist
  is unsafe; curate the named tax fields and expose NO `raw`. **Prefer dropping `raw`
  over a denylist whenever the own-PII field set can't be proven complete.** (ADR-004)
- **When a generic grid must keep the taxpayer's own identity out, match it by label AND by
  value, and never on a weak value match (#183).** A per-DJ grid has no fixed field set to
  curate, so own identity is removed three ways:
  - by the label of the columns that ARE the informado (`partícipe`/`aportante`);
  - by the joined RUT exactly anywhere, and a bare RUT body only under a RUT/RUN label (a monto
    can carry the same digits);
  - by the name when two SIGNIFICANT words match (≥3 letters, no connectors like `del`/`las`).

  The name rule was corrected twice. Live, an exact match missed the informante's own spelling
  (2 of 3 words). In review, a two-token match on any word would have dropped a third-party
  "Banco de la Nación" for a taxpayer named "… de la …", a silent loss of the data the user
  needs. Verify against the real name in-process (`whoami`), printing booleans only.
- **Curate PII-dense code grids by DENYLISTING the (bounded) PII, not allowlisting
  the tax códigos.** When a grid interleaves tax códigos with identity/bank PII
  (F22), drop ONLY the PII códigos and surface everything else. The PII set is small,
  fixed, and authoritative (F22's `codigosFormato.codigosCabecera` = the form header
  section, + the bank códigos) — so a denylist stays comprehensive. The tax códigos,
  by contrast, are many and taxpayer-specific: an **allowlist of tax códigos was
  tried for F22 `--full` (#27) and REJECTED** because it silently HID real
  honorarios/retenciones/deducciones lines for taxpayers whose códigos weren't in the
  hand map (AT 2023–2024) — the exact data the user needs. Surface unmapped non-PII
  códigos in an `otros`/visible bucket, never drop them. Keep the PII denylist
  complete by citing each código (`// observed …`); the RUT leaked under `9306`/`9920`
  then `8809` before the set was completed. (ADR-004 / ADR-006)
- **Body-RUT vs session-keyed surfaces (ADR-005).** A *body-RUT* surface (RCV)
  carries the operating RUT in the request body, so `operate`/`--rut` reaches a
  represented empresa — the task resolves the operating RUT. A *session-keyed*
  surface (F22; F29/BHE expected) authorizes by the session PRINCIPAL: it ignores
  the operate pointer, takes NO `--rut`, and always reads self; the empresa's data
  is reached by logging in AS the empresa (logout→login). Confirm reach live before
  wiring each session-keyed surface (F22 confirmed 2026-06-27). `rcv` is the body-RUT
  template, `f22` the session-keyed one. **A session-keyed task rejects a representing pointer
  through the shared `assertOperatingSelf(runtime, mkError)` in `auth/session.ts`** (one check,
  the surface supplies its own typed error + wording) — never a private copy; the third copy
  (carpeta, #110) turned it into the helper. `f29`/`bte` still carry the older copies and migrate
  on their next touch.
- **`www2.sii.cl/app/*` surfaces need the www2 APP SESSION, a second cookies-only layer
  (ADR-026).** The classic `.sii.cl` jar reaches www1/www3/www4/loa but NOT the `/app/<name>-api`
  facades (bare 401). That layer is the httpOnly `.sii.cl` pair `X-SII-STATE-TYPE` + a state cookie `X-SII-STATE-<X>` (suffix varies), minted
  ONLY by the user at SII's `oauthsii-v1` page (headed, reCAPTCHA — never headless),
  persisted in the same session file. A www2 facade FIRST reads `GET /app/session/status`
  (the SPA's own liveness read), keys every API path by its `userId` verbatim, and on a non-200
  raises `Www2SessionError` (a `NotAuthenticated`, actionable), never a warm-up retry. The read
  lives ONCE in `portal/www2-session.ts`. **Since ADR-027 the layer is minted ONLY by the MCP's
  `auth_login` (`www2` flag)** — the headed OAuth login left the CLI (no CLI command may need a
  browser window), still never a password over MCP — so **every www2 surface (Carpeta) is
  MCP-only**, and `Www2SessionError` names that route. `carpeta` is the template; the wire
  findings are in `sii-contract/carpeta-tributaria.md` and `sii-contract/auth-login.md`.
- **Three authorization modes, not two (ADR-023).** Besides *body-RUT* (RCV) and
  *session-keyed* (F22/F29/BHE), a surface can be **empresa-keyed**: the MIPYME facturación
  portal has its OWN authorized-empresa list (`mipeSelEmpresa.cgi` — the empresas that
  registered this user as *usuario autorizado*), which is neither the operate pointer's operable
  set nor the session principal. An empresa-keyed task takes `--empresa`, validates it against
  the LIVE list, and POSTs the selection before every operation (the choice scopes the form, the
  borrador CRUD and the listing). `factura` is the template.
- **Let SII's own client-side validator judge the document, in-page, before POSTing (ADR-023).**
  Where a legacy form ships a validator (`validaFacEx()` on the MIPYME factura form), run it via
  `evaluate` with `window.alert` captured and surface its Spanish message VERBATIM. It produces
  exactly the refusals the server would bounce, so an invalid document never costs a round trip —
  posting past it was observed to redirect back to the form with the same alert.
- **A draft is a write, but not a destructive one (ADR-023).** A reversible, legally-inert write
  (a `borrador`) needs no double-entry confirm and no `destructiveHint` — that ceremony (ADR-017)
  is for the irreversible step. Gate the DELETE instead: CLI `--confirm <id>` (double-entry of
  the id) + MCP `destructiveHint` with an explicit `confirmar`.
- **Pace multi-call fan-outs via `Clock.sleep`.** A task that fires N POSTs (a
  multi-period/-year loop, a folio walk) sleeps `1000/rateLimitRps` ms between
  them through the `Clock` seam (the fake resolves instantly, so tests don't wait)
  — never hammer SII; never retry after a block. (ADR-004)
- **A caller bounds a multi-call READ with `signal?: AbortSignal`, checked between SII calls
  (ADR-031).** Check it before opening the session, before each request, and before and after
  each pacing pause; never pass it into `PortalSession` (the request in flight completes). A
  cut throws `AbortedError` (kind `aborted`, not a `SiiError`), never a partial result; the
  receipt says `aborted` and how far the task got. Writes never take a signal. The check is
  the internal `errors/abort.ts`, not a public export. Tasks adopt it on demand (`bteList`
  first, #230; `profile`, #320).
- **Pass SII's Spanish error messages through unchanged.** The user knows the
  domain; opaque translations waste their time. A scraper that can't find its
  selector raises a "scraper broken" error — never retry silently.
- **In a multi-call fan-out, a per-item SII error stops the ITEM, not the batch.**
  When a task fans out N POSTs (a multi-folio/-period/-year loop) and ONE item
  returns a business/server error (e.g. F22 `historial`'s `buscaEventos` failing on
  a superseded folio — SII's own UI fails identically), capture that item's SII
  message VERBATIM in a per-item error list (F22's `foliosConError`) and continue
  with the rest; never retry it. A SESSION-level error (`NotAuthenticated` /
  `SessionExpired`) is NOT a per-item error and still aborts the whole fan-out. This
  refines "surface verbatim and stop" for the batch case: stop the item, surface it,
  keep the rest. (ADR-004)
  **A capped fan-out returns where to go on (#353).** The task computes it (`siguientePagina`:
  the first item the cap left out, else `null`) and every surface repeats it. Left to infer it
  from the items read, the MCP text and the agent skill told the caller to ask again for a page
  SII had just failed: a failed item is not in the read list.
- **A composite read is one session over the facades, never a chain of tasks (ADR-030).**
  `alertas` is the template for `iva` / `renta`:
  - one `withSession`, the portal facades called inside it, every call paced, one receipt;
  - the caller chooses the sources (`--fuentes`), and `--help` states the cost in SII calls;
  - each source reports `ok` / `error` (with its `classifyError` kind) / `omitida`, plus
    `incompleto`; a dead session or SII's rate limit aborts all; a non-SII error propagates;
  - every item has an id built from what it is, so the caller diffs runs and nothing is stored.
- **A "missing obligation" is bounded by the account's own obligation window, never inferred
  from activity alone (#195).** Live, an empresa got five « F29 sin declarar » for the months
  before it existed: "files F29 at least once in the window" was true, but it did not exist
  yet. Read the bounds SII holds for the account (`DatosCntrNow` `fechaInicioActividades`,
  `fechaTerminoGiro`, `autorizadoDeclararDia20`) before deciding something was due.
  **The obligation itself comes from SII's registration, not from activity (#208).** Activity
  ("a Vigente F29 in the window") misses a new business that never filed, and an inicio de
  actividades alone also fits an honorarios-only persona. Read the regime SII holds
  (`DatosCntrNow.atributos`, observed codes only) and start the obligation at the LATER of the
  inicio and the regime's own start: the first version used the inicio alone, which the #209
  review caught, and would have flagged the months before an account entered the regime. An
  unknown code or an unparseable date is "unknown", never "not obligated"; keep the activity
  rule as the fallback. A probe over `atributos` redacts `valor`: under `NOTI` it is the email.
  **A registration that does not state the value is unknown, never « no » (#314).** One persona's
  `SGPE` said « Categoría Contribuyente = 2 »; another's said only « PERSONA », and nothing else in
  `DatosCntrNow` named the category. The issue asked for `false` whenever the atributos were read,
  which would have told a honorarios persona « not segunda categoría » on no evidence. « No » needs
  the registration to say something else (another category, a primera-categoría regime); a
  registration that is silent stays `null`, and so does a missing one (no `SGPE` in force, #318).
  The live probe, not the issue's wording, decides what SII states.
- **A structure probe prints an ALLOWLIST of named keys, never keys matched by a pattern (#314).**
  A probe meant to show the category fields matched `/actividad|subtipo|…/` over `contribuyente`
  and printed the inicio de actividades and the subtipo of the account into the session. Name the
  keys to print; for the rest print only the key and its shape (`str(7)`, `null`). Mask a value
  (letters → `a`, digits → `9`) before showing it, and show it only once the mask proves it holds
  no identity.
- **A probe's error path is redacted like its output (#331).** A probe printed only booleans, but
  an uncaught `JSON.parse` on a field that was XML threw a `SyntaxError` whose message quoted the
  input, and the whole raw declaración (identity, RUT, montos, IP) landed in the session. Wrap
  every parse or decode of a live value in `try`/`catch` and print the error's TYPE only, never
  its message; run the probe's output through the same digit mask as its values.
- **Which codes form a category is taken from SII's own renderer, and the citation names its
  lasting logic (#319).** No public SII catalog of `atrCodigo` exists, but Mi SII's
  `displayAttrCntrRiac` (`misii.min.js`) decides what it paints as « Régimen Tributario ». That
  set is the source, cited as `renderer`. Cite the condition the page acts on (its
  `if (atrCodigo == …)` chain), never a side array SII marks as temporary diagnostics: the array
  can go while the rule stays. The renderer gives membership, not meaning. A code's meaning is
  its `descAtrCodigo`, so only a label observed live earns a typed id; every other member reads
  `id: null` with SII's own label, never a name guessed from the code's spelling.
