// Información de terceros: the declaraciones juradas third parties filed about the taxpayer
// for an año tributario (employers, banks, AGFs, corredoras…). The F22 propuesta is built from
// them. Observed first-hand 2026-10-21 (spike #184, own persona session, AT 2026): SII's
// "Información de sus ingresos, agentes retenedores y otros" is its own Angular SPA,
// `djconsultarentaui`, over the same SDI envelope as the F22-status app (shared.ts).
// Full contract: docs/sii-contract/f22.md « Terceros ».
//
// The answers are RENDER GRIDS, not named fields: multi-level headers (colspan/rowspan), a RUT
// across three positions, and a column set that differs per DJ. `parseGrid` turns one into rows
// of `{ columna, valor }`, `columna` being the path of header labels above the cell.
//
// SESSION-KEYED (ADR-005) although `getDjDetalle` carries a RUT: under a persona session the
// represented empresa's RUT answered "Acceso no autorizado!" (observed 2026-10-21).
// PII (ADR-006): the column set is per DJ and not provably enumerable, so there is no `raw` and
// the taxpayer's own RUT and name are dropped by VALUE, not by column label.
import { z } from 'zod';
import { HOSTS } from '../../config/index.js';
import { F22Error } from '../../errors/index.js';
import { repairMojibake } from '../../format/text.js';
import type { Anio } from '../../periodo/index.js';
import type { Rut } from '../../rut/index.js';
import type { PortalSession } from '../../seams/index.js';
import { asNumber, postSdi, rutDigits, type SdiApp } from './shared.js';

const BASE = `${HOSTS.portalApi}/djconsultarentaui/services/data/facadeService`;
const NAMESPACE = 'cl.sii.sdi.lob.renta.djconsultarenta.data.api.interfaces.FacadeService';

/** The SPA sends `metaData.page: null` (observed), unlike `consultaestadof22ui`. */
const TERCEROS_APP: SdiApp = {
  referer: `${HOSTS.portalApi}/djconsultarentaui/internet/`,
  metaPage: true,
};

/** Rows per `getDjDetalle` answer (observed: 10 per page, the last page holds the rest). */
export const TERCEROS_PAGE_SIZE = 10;

/** AT 2026 ⇒ `"202600"`: the año tributario plus `"00"`, sent as a string (observed). */
const periodoOf = (anio: Anio): string => `${anio.canonical}00`;

export type ValorTercero = string | number | null;

/** One logical column of a row: the header-label path and its typed value. */
export interface CampoTercero {
  readonly columna: string;
  readonly valor: ValorTercero;
}

/** One ítem of the resumen: a DJ (four-digit código) or an SII-internal ítem (shorter código,
 *  e.g. `303` "Comparativo F29 y Registro de compra y venta"), with its aggregate rows. */
export interface DeclaracionTercero {
  readonly dj: string;
  readonly titulo: string | null;
  readonly filas: readonly (readonly CampoTercero[])[];
}

/** One row of a DJ's detalle. The columns every detalle carries are named; the rest, which
 *  differ per DJ, are in `campos`. */
export interface FilaTercero {
  readonly folio: string | null;
  readonly declaranteRut: string | null;
  readonly declaranteNombre: string | null;
  readonly fechaPresentacion: string | null; // ISO YYYY-MM-DD
  readonly estado: string | null; // SII's per-row flag, e.g. "No Observada"
  readonly origen: string | null; // e.g. "Tercero"
  readonly campos: readonly CampoTercero[];
}

export interface PaginaTerceros {
  /** The DJ's total row count (`cantRegistros`). A page past the end answers 0. */
  readonly registros: number;
  readonly filas: readonly FilaTercero[];
}

/** The taxpayer's own identity, dropped from every row by value. */
export interface IdentidadPropia {
  readonly rut: Rut;
  /** Razón social / nombre cached at login; null when unknown. */
  readonly nombre: string | null;
}

// --- Wire shape (zod at the boundary, ADR-011) ------------------------------------
const Cell = z
  .object({
    colspan: z.number().nullish(),
    rowspan: z.number().nullish(),
    value: z.union([z.string(), z.number()]).nullish(),
    esParteDeSpan: z.boolean().nullish(),
  })
  .loose();
type Cell = z.infer<typeof Cell>;
const Row = z.object({ fila: z.record(z.string(), Cell), tipoCelda: z.string() }).loose();
type Row = z.infer<typeof Row>;
const Grid = z
  .object({ tabla: z.record(z.string(), Row), cantRegistros: z.number().nullish() })
  .loose();
type Grid = z.infer<typeof Grid>;
const Secciones = z.record(z.string(), z.record(z.string(), Grid));
const Resumen = z
  .array(z.object({ listAgenteRetenedor: Secciones, title: z.string().nullish() }).loose())
  .nullish();
const Detalle = z.object({ listDetalle: Secciones }).loose().nullish();

const roto = (what: string): F22Error =>
  new F22Error(`Scraper roto: ${what} (información de terceros, F22).`);

// --- Values ------------------------------------------------------------------------
/** A label or text value: re-decoded with `repairMojibake` (one title arrived double-encoded
 *  while the others were clean, `EnajenaciÃ³n`, `NÂ°`: observed 2026-10-21), `&nbsp;`/U+00A0 as
 *  a space, whitespace collapsed; blank ⇒ null (a blank cell is a legitimately absent value,
 *  CONVENTIONS). */
function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = repairMojibake(String(v))
    .replace(/&nbsp;| /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s === '' ? null : s;
}

// es-CL integers/decimals as SII prints montos (`"1.234.567"`, `"0"`, `"12,5"`). A digit
// string with a leading zero is a code, not an amount, so it stays a string.
const ES_CL_NUMBER = /^-?(?:[1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d*|0)(?:,\d+)?$/;
const DD_MM_YYYY = /^(\d{2})-(\d{2})-(\d{4})$/;
// A dot followed by ONE or TWO digits, no grouping: `"123456.78"`, how the ítem 40 (Compra de
// vehículos) prints its monto, on SII's own page too (observed 2026-12-06). It cannot be an es-CL
// thousands group, which always has three digits.
const DOT_DECIMAL = /^-?(?:[1-9]\d*|0)\.\d{1,2}$/;
// The ítem 40's monto columns, exactly: « Monto en que se Compró el vehículo » (detalle) and
// « Monto de la compra » (resumen), as normalized header paths. Their dot-decimal is read as the
// number SII printed, decimals INCLUDED. Observed, that value was the factura's total divided by
// 100 (the factura itself validated at SII with the right total, 2026-12-07): SII's error, whose
// evidence is exactly those two digits. So the value is neither truncated nor "repaired" by
// guessing a scale (a repair would turn 100× too big the day SII starts printing `"….00"`). The
// rule is kept to these two columns: elsewhere a dot-decimal stays the text SII sent.
const MONTO_ITEM_40 = new Set(['monto en que se compro el vehiculo', 'monto de la compra']);

function typed(v: unknown, columna: string): ValorTercero {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = text(v);
  if (s === null) return null;
  const d = DD_MM_YYYY.exec(s);
  if (d) return `${d[3]}-${d[2]}-${d[1]}`;
  if (ES_CL_NUMBER.test(s)) return asNumber(s);
  if (DOT_DECIMAL.test(s) && MONTO_ITEM_40.has(norm(columna))) return Number(s);
  return s;
}

const norm = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Connector words a name and a razón social share without naming the same party: "Juan DE LA
// Fuente" and "Banco DE LA Nación" must not match. Words under three letters are dropped too.
const NAME_CONNECTORS = new Set(['del', 'las', 'los', 'san', 'spa', 'ltda', 'limitada']);

/** A name's significant tokens, order-free: SII prints the same person as "NOMBRE APELLIDO" in
 *  one place and "APELLIDO NOMBRE" in another. */
const nameTokens = (s: string): Set<string> =>
  new Set(
    norm(s)
      .split(/[^a-z]+/)
      .filter((t) => t.length >= 3 && !NAME_CONNECTORS.has(t)),
  );

/** The informado (the taxpayer) is the "partícipe o aportante" of the fund DJs: observed
 *  2026-10-21 as `Rut Partícipe`, `Nombre o Razón Social del Partícipe o Aportante`,
 *  `RUT del Partícipe o Aportante` and `Código País de Residencia del Partícipe o Aportante`.
 *  Those columns are the taxpayer's own identity, so they are dropped by label. The informante
 *  spells the name its own way (2 of 3 words matched the Mi SII name), so a value match alone
 *  would let it through. */
const OWN_IDENTITY_COLUMN = /\bparticipe\b|\baportante\b/;

const RUT_LABEL = /\b(rut|run)\b/i;

// --- The grid ------------------------------------------------------------------------
const byNumber = (a: string, b: string): number => Number(a) - Number(b);

function cellsOf(row: Row): Cell[] {
  const keys = Object.keys(row.fila).sort(byNumber);
  return keys.map((k, i) => {
    const cell = row.fila[k];
    if (Number(k) !== i || cell === undefined) throw roto('una fila con posiciones no contiguas');
    return cell;
  });
}

/** A logical column: a run of positions sharing one header path. A RUT is a run of three
 *  (body | "-" | dv) under one `colspan: 3` header. */
interface Columna {
  readonly path: string;
  readonly start: number;
  readonly width: number;
  readonly rut: boolean;
}

/** Header paths per position. The width comes from the `dato` rows: the first header row can
 *  be a title ("Seccion B: DATOS DE LOS INFORMADOS") whose colspan is `cantidadColumnas`, and
 *  that was observed WIDER than the grid (78 vs 65), so it is skipped, never used for width. */
function columnas(headers: readonly Row[], width: number): Columna[] {
  const rows = headers.map(cellsOf);
  const first = rows[0];
  const isTitle =
    first !== undefined &&
    first.filter((c) => !c.esParteDeSpan && text(c.value) !== null).length === 1 &&
    (first.find((c) => !c.esParteDeSpan)?.colspan ?? 1) > 1;
  const body = isTitle ? rows.slice(1) : rows;

  // Paint each label over its colspan × rowspan rectangle. A null-valued cell (SII emits one
  // under a rowspan, e.g. `null{c3}`) is that slot's filler and paints nothing.
  //
  // Cells are placed the way a browser lays out an HTML table, because SII's own page does and
  // SII does not always emit every filler. Observed on DJ 1922's resumen (2026-12-06): rows 1–4
  // omit the filler under « Monto Inversión en Cuotas » (rowspan 5), so their last labels would
  // sit one slot left. A labelled cell therefore skips a slot that a rowspan from above already
  // holds, and a row that ends early is completed by those slots. The same header's last colspan
  // (« Determinación del Beneficio », c3 over two columns) runs one slot past the data: span parts
  // past the grid are dropped.
  //
  // A row that is missing a filler must place every null cell it does emit on a held slot (true
  // of every DJ 1922 row). A null cell on a free slot in such a row means a filler went missing
  // AND a cell was added elsewhere: the count still adds up, but the labels may be shifted, so it
  // is "scraper roto", like any other width.
  const painted: (string | null)[][] = body.map(() => new Array<string | null>(width).fill(null));
  const covered: Set<number>[] = body.map(() => new Set<number>());
  body.forEach((cells, r) => {
    const held = covered[r] ?? new Set<number>();
    let slot = 0;
    let overrun = false; // a cell other than a span part placed past the grid
    let missing = false; // a held slot without its filler
    let stray = false; // a null cell on a slot no rowspan holds
    for (const cell of cells) {
      const label = cell.esParteDeSpan ? null : text(cell.value);
      // Only a labelled cell skips a held slot: a null cell or a span part there is its filler.
      while (label !== null && held.has(slot)) {
        missing = true;
        slot++;
      }
      if (slot >= width && !cell.esParteDeSpan) overrun = true;
      if (!cell.esParteDeSpan && label === null && !held.has(slot)) stray = true;
      if (label !== null) {
        for (let dr = 0; dr < (cell.rowspan ?? 1) && r + dr < body.length; dr++) {
          for (let dc = 0; dc < (cell.colspan ?? 1) && slot + dc < width; dc++) {
            const line = painted[r + dr];
            if (line && line[slot + dc] === null) line[slot + dc] = label;
            if (dr > 0) covered[r + dr]?.add(slot + dc);
          }
        }
      }
      slot++;
    }
    while (held.has(slot)) {
      missing = true;
      slot++;
    }
    if (overrun || slot < width) {
      throw roto(`un encabezado de ${slot} posiciones en una grilla de ${width}`);
    }
    if (missing && stray) throw roto('un encabezado sin un relleno y con una celda vacía de más');
  });

  const paths = Array.from({ length: width }, (_, p) => {
    const labels: string[] = [];
    for (const line of painted) {
      const l = line[p];
      if (l !== null && l !== undefined && labels.at(-1) !== l) labels.push(l);
    }
    // The SII-internal ítems carry unlabeled data columns: `303` (Comparativo F29 y Registro de
    // compra y venta) labels only its first one (observed). Name them by position.
    return labels.length === 0 ? `columna ${p + 1}` : labels.join(' › ');
  });

  const out: Columna[] = [];
  for (let p = 0; p < width;) {
    let end = p + 1;
    while (end < width && paths[end] === paths[p]) end++;
    const path = paths[p] ?? '';
    const run = end - p;
    if (run === 3 && RUT_LABEL.test(path)) {
      out.push({ path, start: p, width: 3, rut: true });
    } else {
      // A run that is not a RUT keeps each position as its own column, under the same label.
      for (let i = p; i < end; i++) out.push({ path, start: i, width: 1, rut: false });
    }
    p = end;
  }
  return out;
}

/** body | "-" | dv ⇒ `<body>-<DV>`. `0 - 0` is how SII prints an absent RUT (observed). */
function joinRut(cells: readonly Cell[]): string | null {
  const body = text(cells[0]?.value)?.replace(/\./g, '') ?? null;
  const dv = text(cells[2]?.value);
  if (body === null || dv === null || /^0+$/.test(body)) return null;
  return `${body}-${dv.toUpperCase()}`;
}

/** The grid's `dato` rows as `{ columna, valor }` lists, with the taxpayer's own RUT and name
 *  removed by value. A row whose width differs from the others ⇒ "scraper roto"
 *  (CONVENTIONS: an HTML table parser fails loud on an unexpected cell count). */
function parseGrid(grid: Grid, propio: IdentidadPropia): CampoTercero[][] {
  const rows = Object.keys(grid.tabla)
    .sort(byNumber)
    .map((k) => grid.tabla[k])
    .filter((r): r is Row => r !== undefined);
  for (const r of rows) {
    if (r.tipoCelda !== 'cabecera' && r.tipoCelda !== 'dato') {
      throw roto(`una fila de tipo "${r.tipoCelda}"`);
    }
  }
  const datos = rows.filter((r) => r.tipoCelda === 'dato').map(cellsOf);
  const width = datos[0]?.length ?? 0;
  if (width === 0) return [];
  if (datos.some((d) => d.length !== width)) throw roto('filas de distinto ancho');
  const cols = columnas(
    rows.filter((r) => r.tipoCelda === 'cabecera'),
    width,
  );

  const ownRut = propio.rut.canonical;
  const ownBody = String(propio.rut.body);
  const ownName = propio.nombre !== null ? nameTokens(propio.nombre) : null;
  // By value, besides the label rule: the joined RUT exactly, a bare RUT body only under a
  // RUT/RUN label (a monto may happen to equal those digits), and the name when two of its
  // significant words match (an informante may drop or misspell one).
  const isOwn = (campo: CampoTercero): boolean => {
    const v = campo.valor;
    if (v === null) return false;
    const s = String(v);
    if (s === ownRut) return true;
    if (RUT_LABEL.test(campo.columna) && s.replace(/\./g, '') === ownBody) return true;
    if (ownName === null || ownName.size < 2 || typeof v !== 'string') return false;
    let shared = 0;
    for (const t of nameTokens(v)) if (ownName.has(t)) shared++;
    return shared >= 2;
  };

  return datos.map((cells) =>
    cols
      .filter((c) => !OWN_IDENTITY_COLUMN.test(norm(c.path)))
      .map((c) => ({
        columna: c.path,
        valor: c.rut
          ? joinRut(cells.slice(c.start, c.start + 3))
          : typed(cells[c.start]?.value, c.path),
      }))
      .filter((campo) => !isOwn(campo)),
  );
}

// The columns every detalle carries (observed on all of them), matched on the normalized
// header path. `Tipo de Formulario` is the DJ itself, so it is dropped.
const FIJAS = {
  folio: 'folio',
  declaranteRut: 'rut declarante',
  declaranteNombre: 'nombre o razon social declarante',
  fechaPresentacion: 'fecha presentacion',
  estado: 'estado',
  origen: 'origen de la informacion',
} as const;
const OMITIDA = 'tipo de formulario';

function toFila(campos: readonly CampoTercero[]): FilaTercero {
  const fijas: Record<string, string | null> = {};
  const resto: CampoTercero[] = [];
  const keyOf = new Map<string, string>(Object.entries(FIJAS).map(([k, label]) => [label, k]));
  for (const c of campos) {
    const n = norm(c.columna);
    const key = keyOf.get(n);
    if (key !== undefined && !(key in fijas))
      fijas[key] = c.valor === null ? null : String(c.valor);
    else if (n !== OMITIDA) resto.push(c);
  }
  const get = (k: keyof typeof FIJAS): string | null => fijas[k] ?? null;
  return {
    folio: get('folio'),
    declaranteRut: get('declaranteRut'),
    declaranteNombre: get('declaranteNombre'),
    fechaPresentacion: get('fechaPresentacion'),
    estado: get('estado'),
    origen: get('origen'),
    campos: resto,
  };
}

// --- Facades -------------------------------------------------------------------------
/** `getAgenteRetenedor`: one ítem per DJ the taxpayer has information under, with the resumen
 *  grid's aggregates (informantes, montos informados). ONE call. No RUT in the body (observed):
 *  SII reads the session principal. `data: null` / `[]` ⇒ no ítems, not an error. */
export async function fetchF22TercerosResumen(
  session: PortalSession,
  params: { anio: Anio; propio: IdentidadPropia },
): Promise<DeclaracionTercero[]> {
  const env = await postSdi(
    session,
    `${BASE}/getAgenteRetenedor`,
    `${NAMESPACE}/getAgenteRetenedor`,
    { periodo: periodoOf(params.anio) },
    TERCEROS_APP,
  );
  const parsed = Resumen.safeParse(env.data);
  if (!parsed.success) throw roto('el resumen no es una lista de declaraciones');
  const out: DeclaracionTercero[] = [];
  for (const item of parsed.data ?? []) {
    for (const [dj, secciones] of Object.entries(item.listAgenteRetenedor)) {
      out.push({
        dj,
        titulo: text(item.title),
        filas: Object.values(secciones).flatMap((g) => parseGrid(g, params.propio)),
      });
    }
  }
  return out;
}

/** `getDjDetalle`: one page (10 rows) of a DJ. `seccion: "detalle"` is what makes `page`
 *  count: with `""` SII returns page 1 whatever `page` says (observed). `key: 0` and
 *  `tipoConsulta: 2` are the SPA's constants. The body RUT must be the session principal. */
export async function fetchF22TercerosDetalle(
  session: PortalSession,
  params: { rut: Rut; anio: Anio; dj: string; pagina: number; propio: IdentidadPropia },
): Promise<PaginaTerceros> {
  const env = await postSdi(
    session,
    `${BASE}/getDjDetalle`,
    `${NAMESPACE}/getDjDetalle`,
    {
      periodo: periodoOf(params.anio),
      ...rutDigits(params.rut),
      dj: Number(params.dj),
      page: params.pagina,
      key: 0,
      seccion: 'detalle',
      tipoConsulta: 2,
    },
    TERCEROS_APP,
  );
  const parsed = Detalle.safeParse(env.data);
  if (!parsed.success) throw roto('el detalle no trae `listDetalle`');
  // One ítem answered under an EMPTY section key (`listDetalle[""]`), so iterate the keys.
  const grids = Object.values(parsed.data?.listDetalle ?? {}).flatMap((s) => Object.values(s));
  // DJ 1922 answers a second grid, « SECCION C », with headers only and
  // `cantRegistros: 0` (observed 2026-12-06). A grid without a `dato` row holds nothing, so it
  // is skipped. Two grids WITH data are still "scraper roto": which one is the page is a guess.
  const conDatos = grids.filter((g) => Object.values(g.tabla).some((r) => r.tipoCelda === 'dato'));
  if (conDatos.length > 1) throw roto(`el detalle trae ${conDatos.length} grillas con datos`);
  const grid = conDatos[0] ?? grids[0];
  if (grid === undefined) return { registros: 0, filas: [] };
  return {
    registros: grid.cantRegistros ?? 0,
    filas: parseGrid(grid, params.propio).map(toFila),
  };
}
