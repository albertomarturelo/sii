# ADR-030: `alertas` — a session-keyed composite read with stable ids

## Status

Accepted — 2026-10-23. A new top-level verb under ADR-024 (composites are top-level, like `iva` /
`renta`). Builds on ADR-005 (session-keyed), ADR-012 (JSON), ADR-004 (verbatim SII text, pacing).

## Context

SII does not push most of what a taxpayer must act on: an F22 observación, a petición moving to
"en espera de antecedentes", a month with no F29. The user (or an agent running a daily routine,
#195) learns of it late. Three of the sources #195 lists already exist as facades: F22
observaciones, the F29 per-month estado, and SISPAD peticiones. The rest do not: situación
tributaria (#204) and the notificaciones (#205) were never observed, F29 observaciones (#206) have
no known endpoint, and deuda / giros / convenios live at Tesorería (TGR), another institution.
The sources also differ in auth mode: F22 / F29 are session-keyed, peticiones is body-RUT.

## Decision

- **Verb `sii alertas` / MCP `alertas`** (`readOnlyHint`), read-only. One task,
  `tasks/alertas.ts`, opens ONE `withSession`, calls the portal facades inside it (never the
  other tasks, which would each open a session), paces every call with `Clock.sleep`, and writes
  one audit receipt (rut, count, each source's estado; never SII's text).
- **Session-keyed, no `--rut`.** It reads the session principal (peticiones too, for its own
  RUT); a representing pointer is refused up front (`assertOperatingSelf`). An empresa's
  alertas: log out and log in as the empresa (ADR-005).
- **Phase 1 sources** (each an `origen`):
  - `f22`: the last 3 años tributarios; for each with a declaración (`buscaDeclVgte`, vigente
    folio), one alerta per `situacionObservacion` código.
  - `f29`: the 12 períodos before the current month, decided per período. A Vigente declaración
    ⇒ nothing. Otherwise a record with estado `70` (Rechazada por pago inconcluso) ⇒
    `f29_rechazada`, `10` (Guardada, never sent) ⇒ `f29_guardada`, any unobserved estado ⇒
    `f29_otro_estado` (surfaced, never dropped), with SII's label verbatim. No record past the
    due date ⇒ `f29_sin_declarar`, ONLY inside the account's own obligation window and when the
    window holds a Vigente F29: an account that never files F29 (a persona without giro) gets
    none, and the source says `no_declarante`. **The window and the regime come from the
    account's `DatosCntrNow`** (Mi SII, one more call; observed 2026-10-23): no período before the
    month of `fechaInicioActividades` (`"2026-03-26 00:00:00.0"`) or after `fechaTerminoGiro`, and
    `autorizadoDeclararDia20` (`"S"`) picks the 20th, `"N"` the 12th. Found live: an empresa got
    five false "sin declarar" for the months before it existed.
  - **The F29 due date**, from SII's FAQ (`preguntas_frecuentes/impuestos_mensuales/
    001_130_1060.htm`, updated 17/06/2025, read 2026-10-23): the 12th of the next month in
    general; the 20th for an Internet declaration with payment by an eligible taxpayer
    (facturador electrónico, emisor de BHE); the 28th "sin pago" or sin movimiento; a due date with
    payment on a Saturday or holiday moves to the next business day. `f29_sin_declarar` fires once
    the regime's day has passed (moved off a weekend; holidays are not known, so `estimado: true`;
    an unknown regime keeps the 20th, never early) and carries `vencimiento: { conPago, sinPago }`.
    A sin movimiento filer may still see it until the 28th.
  - `peticiones`: one alerta per petición's latest state transition, SII's note verbatim. A
    closed one is kept: its closing is news, reported once by the id diff. A first run therefore
    lists old closed petitions too; seed the seen ids or use `--desde` (observed live: 4 of 5).
- **The caller picks what to read: `--fuentes f22,f29,peticiones`** (default all; MCP
  `fuentes`). Unifying saves sessions, not SII calls: a full run is ~20 paced requests (F22 ≤ 6,
  F29 1 + 12, one período per call; peticiones 2–3), 16–21 s live, as the three verbs run apart. Most of it rarely changes, so a daily routine can read `f29,peticiones` and run
  everything weekly. `--help` and the MCP description state the cost. A shorter F29 window is
  not the lever: it would break `no_declarante` and drop an unpaid month still pending.
- **Alerta shape** (plain JSON, ADR-012), every field present, `null` when it does not apply:
  `{ id, tipo, origen, periodo, anio, folio, peticion, codigo, estado, mensaje, url, fecha }`,
  plus `vencimiento` on `f29_sin_declarar`. `estado` / `mensaje` / `url` are SII's own label,
  text and ayuda link. `fecha` is `YYYY-MM-DD`: SII's date when it gave one, the passed due date
  for `f29_sin_declarar`, else `null`. (`materia` joined later: see the #330 amendment.)
- **Stable ids, no stored state.** Built from what the alerta is, never from the run:
  `f22:<anio>:<folio>:<codigo>`, `f29:<periodo>:<guardada|rechazada|sin_declarar|otro_estado:<id>>
  [:<folio>]`, `peticion:<numero>:<fecha of the latest transition>`. A petición's id changes only
  when its state does. The caller keeps the ids it has seen; `--desde <YYYY-MM-DD>` drops older
  dated alertas (undated ones stay). The CLI stores nothing.
- **Partial results are explicit:** `fuentes: [{ origen, estado: ok | no_declarante | error |
  omitida, error? }]` + `incompleto`. A source's SII error is kept with its kind
  (`classifyError`) and verbatim message, and the other sources still run. A dead session
  (`not_authenticated`, `session_expired`) or SII's rate limit aborts the call: going on would be
  asking again against a block. A non-SII error (a bug) propagates, never hidden as a source error.
- **Out of the verb:** Tesorería, like Previred (only what SII itself shows may join); writes and
  notifications. Situación tributaria, notificaciones and F29 observaciones join as new `origen`s
  once their spikes land.

## Amendment (2026-10-23, #208): SII's regime decides the obligation

"Files F29" was inferred from activity: a Vigente F29 in the window. A new business that has not
filed its first F29 has none, so it read `no_declarante`, the case it needs most. SII's FAQ puts
the obligation on the regime, not on activity: F29 is mandatory every month, sin movimiento
included, for "todos aquellos contribuyentes afectos a la Ley de Impuestos a las Ventas y
Servicios" from the « Inicio de Actividades en la primera categoría » (`preguntas_frecuentes/
impuestos_mensuales/001_130_1051.htm`, `001_130_1053.htm`, updated 05/06/2025, read 2026-10-23)
until the término de giro (`001_130_2312.htm`).

- **Obligated** = `DatosCntrNow.atributos[]` holds an active (no `fechaTermino`, no `eliminado`)
  entry whose `atrCodigo` is a primera-categoría regime AND `fechaInicioActividades` is known.
  Then `sin declarar` runs with no Vigente F29 needed, and the source reads `ok`, from the LATER
  of the inicio month and the atributo's own `fechaInicio` (`DD-MM-YYYY`): an account that moved
  from honorarios into the regime owed nothing before it. A start that does not parse ⇒ unknown. Observed 2026-10-23: the empresa carries `14D1` « REGIMEN PRO PYME GENERAL (14D) »;
  the persona (honorarios only) has an inicio de actividades too, but only `NOTI` and `SGPE`
  (« Categoría Contribuyente = 2 »), so inicio alone could not tell them apart.
- **Only observed codes count** (today `14D1`). Another regime (transparente, semi-integrado…)
  joins with its own observation. An unknown code, no atributos or an unparseable shape is
  "unknown", never "not obligated": the activity rule above still applies.
- Rejected: `fechaInicioActividades` alone (flags the persona); `FPYM` (facturador MIPYME), which
  the FAQ ties to IVA only together with a first declaración con movimiento; waiting for the
  situación tributaria (#204), whose actividades list "afecta IVA" but is not observed yet.

## Amendment (2026-10-28, #236): a fourth source, `bienes_raices`

Mi SII shows the unpaid contribuciones cuotas per predio, so they join as `origen: bienes_raices`
(one call): `contribuciones_vencida` and `contribuciones_por_vencer` (due within 30 days). Rules,
ids and the cuota parsing: ADR-032. TGR stays out.

## Amendment (2026-10-29, #245): segunda categoría owes F29 only in months with retención del emisor

A segunda categoría taxpayer has no duty to file F29 « sin movimiento » (`preguntas_frecuentes/
impuestos_mensuales/001_130_1154.htm`, art. 84 b) with art. 89 LIR, read 2026-10-29). It owes
the F29 of a month in which it issued a boleta de honorarios carrying retención del emisor, because
then the issuer declares and pays the provisional payment (`ayudas/nuevos_contribuyentes/
boleta-honorarios.html`, read 2026-10-29). The activity rule got it wrong in both directions: one
such month filed made every other month « sin declarar », and none filed read `no_declarante`.

- **Who:** an active `SGPE` atributo whose `valor` says « Categoría Contribuyente = 2 » (observed
  on a honorarios-only persona: « Tipo contribuyente=1 y Categoría Contribuyente = 2 »; SII's own
  `valor` carries three U+001A where the « í » goes, so whatever stands for it is accepted), and no
  active primera-categoría regime. Any other `valor` (« = 1 y 2 » included) is unknown and keeps
  the rules above. The `valor` is read for `SGPE` only (under `NOTI` it is the email).
- **Rule:** for such an account the activity rule does not apply. A período that would otherwise
  be `f29_sin_declarar` (in the window, no record, due day passed) is due only when its issued
  boletas carry retención del emisor: the month total `suma_retencion_emisor` > 0 from the BTE
  informe (`bte list --emitidas`, page 0 only; SII's total leaves anuladas out). Same id, same
  due day (the account's 12 / 20). Rechazada / Guardada / other estados are unchanged.
- **Unknown is never "not obligated":** a BTE read that fails, or a month whose total is missing,
  ends the F29 source as `error` with its kind; the alertas it already pushed stay (ADR-030).
- **Estado:** `ok` when a Vigente F29 or a due month was found, else `no_declarante`.
- **Cost:** one paced BTE read per candidate período (≤ 12), only for these accounts.
- Rejected: reading BTE for every `no_declarante` account (the persona's regime is known, so the
  rule can be scoped to it); every boleta's `retencionEmisor` (the month total is SII's own sum,
  one page instead of all).

## Amendment (2026-11-12): Mi SII's « Mis alertas » panels, and `--fuentes mi_sii`

Six more sources from Mi SII's redesigned « Mis alertas » section, one `origen` per panel (`revisiones`,
`anotaciones`, `mensajes`, `notificaciones`, `transferencias`, `cumplimiento`), on by default (~25
calls for a full run). The alias `--fuentes mi_sii` reads only them plus `bienes_raices` (7 calls).
They cover the notificaciones (#205) and the anotaciones / cumplimiento part of #204. Rules, ids and
answer codes are in ADR-034.

## Amendment (2026-11-12): the `f29` source reads by año, and `f29_observada`

The `f29` source first reads SII's « Consulta Integral F29 » (`getInfoIntegral`, one GWT call per
año, plus one `getIpLocal`). It reads month by month every window month the integral does not show
as filed: no entry, or an estado other than the two seen to match « Vigente ». A declaración with an observación other than `SINOBS` gives `f29_observada`. If the integral
breaks, the source falls back to the 12 per-month reads and says so (`fuentes[].via`). Rules, ids
and the transport: ADR-035.

## Amendment (2026-12-16, #330): `peticion_estado` carries the petición's `materia`

An alerta named the petición's number and state, not what it is about, so a consumer read
`peticiones list` a second time to say which trámite it was.

- **Shape:** `materia`, after `peticion`, on every alerta. On `peticion_estado` it is SII's materia
  glosa verbatim (`MateriaTo`, as the peticiones facade curates it), `null` when SII sends none;
  on every other alerta it is `null`.
- **Same read:** it comes from the peticiones call already made; no request is added.
- **Outside the id:** a petición still resurfaces only when its state moves.
- **PII:** the glosa is on the peticiones allowlist (`sii-contract/peticiones.md` § PII) and
  `peticiones list` already shows it. It goes out like `mensaje`; the receipt keeps counts only.

## Amendment (2026-12-28, #191): the petición ids change once

`peticion` and the `<numero>` in `peticion:<numero>:<fecha>` were the id of the latest estado, not
the petición's (ADR-020 amendment). They are now the petición's own id. The id's format is the
same, but every petición alerta gets a new id once.

- **Moving stored ids over:** the `<fecha>` part did not change. A stored `peticion:` id with the
  same `<fecha>` is the same alerta: replace it silently. With no such id the petición moved in
  between, so the alerta is new and is reported.
- **Two estados of one instant share an id.** SII writes some pairs with the same `fecha` (« Petición
  Generada » and « Petición Cerrada »), and the alerta carries the one in force. The old number told
  them apart by accident. Accepted: one instant reads as one SII operation, so no read is expected
  to land between them.
- **`folio` stays `null` on a petición alerta** for now: `peticiones list` carries it, by `numero`.

## Amendment (2026-12-28): `peticion_estado` carries the petición's `timeline`

An alerta gave only the latest estado, so a consumer that shows a petición's history, or moves its
stored ids over after the number changed (previous amendment), read `peticiones list` again.

- **Shape:** `timeline`, after `mensaje`, on every alerta. On `peticion_estado` it is the timeline
  `peticiones list` returns, unchanged: `{ estado, fecha, mensaje }`, newest first, `fecha` the full
  ISO instant (the alerta's own `fecha` stays a day). On every other alerta it is `null`.
- **`estado` / `mensaje` are the first step's**, two steps of one instant included: SII's order
  decides (`sii-contract/peticiones.md` § Order and ties).
- **Same read, outside the id:** no request is added, and the id still changes only when the state
  does. `--desde` still filters by the alerta's `fecha`, never by an older step.
- **Moving stored ids over, the rest of it:** when a stored `<fecha>` is not the alerta's own but is
  an older step's in a `timeline`, it is the same petición, moved on since. The alerta is reported
  as new and replaces the old record, which would otherwise stay as a second petición.
- **PII:** the older notes are SII's free text and may name a functionary or a third party. They go
  out verbatim, like `mensaje`; the CLI help and the MCP description say so. The receipt keeps counts only.

## Alternatives Considered

1. **Wait for every source before shipping.** Rejected: two sources are unobserved and may need
   new transports; the three existing ones already cover the cases #195 opens with.
2. **`--rut` applying to the body-RUT sources only.** Rejected: one call would answer for two
   principals at once, and the session-keyed sources would always read "no aplica" for a
   representada.
3. **The CLI keeps the seen ids in `SII_HOME` (`--nuevas`).** Rejected: state that drifts from
   the caller's (a second machine, a reset home); an agent already has memory, and a stable id is
   enough for it.
4. **Calling the existing tasks in sequence.** Rejected: N sessions and N receipts for one read.
5. **Including TGR through the same session.** Rejected here: another institution widens the
   project's scope; it needs its own spike and ADR if ever wanted.
6. **A TTL cache of source results in `SII_HOME`.** Rejected: stored state again, and an alerta
   stays hidden until the entry expires. `--fuentes` cuts the same calls without hiding anything.

## Consequences

- Easier: a daily routine is one command and an id diff. A new source slots in as an `origen`
  without changing the shape.
- Risk: an account with no Vigente F29 in the window and no observed primera-categoría regime
  is silent about missing months by design (a new business in an unobserved regime included). A
  segunda categoría account is checked month by month against its boletas (#245).
  The due date is an estimate, and the result says so.
- Obligation: the ids are a contract. Changing one makes every caller see an old alerta as new,
  so an id change is **Breaking** in the changelog (ADR-021 amendment).
