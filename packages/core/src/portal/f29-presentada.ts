// A filed F29's códigos, by folio (ADR-039; wire contract: sii-contract/f29.md § Fase 2).
// rfiInternet's `FormularioFacade.findDeclaracionesByFolio(Long folio, Integer 29)`, observed
// 2026-12-16 (spike #331): a cold protocol-7 call on the cookies-only session over HTTP, no
// warm-up chain and no propuesta handoff. It is a `find*` read; nothing here calls
// `registrarBitacora` or anything of the submit chain.
//
// The answer's `FormularioRfi` XML holds the declarant's identity next to the tax figures. The
// reader takes códigos BY `tipo` only (M, N minus 07, D), plus 315 (the fecha) and 9902 (the folio
// a modificatoria corrects): the identity (tipo C), the RUT (tipo R), the other untyped códigos
// (9920 is an IP) and the RUT `FormularioInterno` carries are never read. No error message
// carries a value from the answer.
import { F29Error } from '../errors/index.js';
import type { Periodo } from '../periodo/index.js';
import type { CodigoF29 } from './f29.js';
import type { RfiCaller } from './f29-rfi.js';
import type { Gwt7Node, Gwt7Value } from './gwt.js';

const METHOD = 'findDeclaracionesByFolio';
const CLS = {
  long: 'java.lang.Long',
  integer: 'java.lang.Integer',
  formularioInterno: 'cl.sii.sdi.dim.rfi.to.FormularioInterno',
  declaracion: 'cl.sii.sdi.dim.rfi.to.DeclaracionCnEstados',
} as const;
/** The form código the method takes as its Integer (observed: 29, not "029"). */
const FORM_F29 = 29;
/** `FormularioInterno` fields (rfi-schema.ts layout): 4 the DeclaracionCnEstados, 18 the folio. */
const INTERNO = { declaracion: 4, folio: 18 } as const;
/** `DeclaracionCnEstados` fields: 16 the FormularioRfi XML, 22 SII's estado label. */
const DECLARACION = { xml: 16, estado: 22 } as const;

/** The `tipo`s whose códigos are tax figures: M montos, N counts, D decimals. */
const TIPOS_CIFRA: ReadonlySet<string> = new Set(['M', 'N', 'D']);
/** Tipo N's 07 is the folio itself, returned as `folio`, not as a line. */
const CODIGO_FOLIO = '07';
/** Tipo F, `DDMMYYYY`: the fecha de presentación. */
const CODIGO_FECHA = '315';
/** Untyped: the folio a modificatoria corrects (9908 repeats it). */
const CODIGO_CORRIGE = '9902';

export interface F29PresentadaLectura {
  readonly folio: number;
  /** SII's estado label, verbatim (`Vigente`, `Rechazada por pago inconcluso`, …). */
  readonly estado: string | null;
  /** `DD/MM/YYYY`, from código 315; null when the form has none. */
  readonly fechaPresentacion: string | null;
  /** The folio a modificatoria corrects (9902); null on a primitiva. */
  readonly corrigeFolio: number | null;
  /** The XML's `<Monto>`: the declared total (91, or 94 with recargo). */
  readonly total: number | null;
  /** Tax códigos only (tipo M, N without 07, D), in SII's order. */
  readonly codigos: readonly CodigoF29[];
}

const roto = (what: string): F29Error =>
  new F29Error(`No se pudo interpretar la declaración F29 de SII (scraper roto): ${what}.`);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789$_';

/** A non-negative integer as GWT's long token: base 64 over `B64`, big-endian, no leading zeros
 *  (0 is "A"). Folios fit well inside a double's safe range. */
export function gwtLongToken(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('long fuera de rango');
  let out = '';
  let v = n;
  do {
    out = B64[v % 64]! + out;
    v = Math.floor(v / 64);
  } while (v > 0);
  return out;
}

/** The inverse of `gwtLongToken`; null for a token it cannot read. */
export function gwtLongValue(token: string): number | null {
  if (!/^[A-Za-z0-9$_]{1,9}$/.test(token)) return null;
  let v = 0;
  for (const ch of token) v = v * 64 + B64.indexOf(ch);
  return Number.isSafeInteger(v) ? v : null;
}

const isNode = (v: Gwt7Value | undefined): v is Gwt7Node =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function nodeOf(v: Gwt7Value | undefined, cls: string, what: string): Gwt7Node {
  if (!isNode(v) || v.cls !== cls) throw roto(what);
  return v;
}

const XML_FOLIO = /<Folio>(\d+)<\/Folio>/;
const XML_MONTO = /<Monto>([^<]*)<\/Monto>/;
const XML_PERIODO = /<Periodo>(\d{4})-(\d{2})-/;
const XML_CODIGOS = /<Codigos\b([^>]*)>([\s\S]*?)<\/Codigos>/g;
const XML_TIPO = /\btipo="([A-Z])"/;
const XML_CODIGO = /<Codigo>(\d+)<\/Codigo>/;
const XML_VALOR = /<Valor>([^<]*)<\/Valor>|<Valor\s*\/>/;

/** A figure's value: an integer or a decimal (`.` or `,`); empty is null. */
function cifra(raw: string, what: string): number | null {
  const t = raw.trim();
  if (t === '') return null;
  if (!/^-?\d+([.,]\d+)?$/.test(t)) throw roto(`${what} no es numérico`);
  return Number(t.replace(',', '.'));
}

/** Read the curated fields out of the `FormularioRfi` XML. */
export function leerFormularioRfi(
  xml: string,
  folio: number,
  periodo: Periodo,
): Omit<F29PresentadaLectura, 'estado'> {
  if (!xml.includes('<FormularioRfi') || !xml.includes('<ListaCodigos')) {
    throw roto('el formulario no trae su lista de códigos');
  }
  const f = XML_FOLIO.exec(xml);
  if (f === null || Number(f[1]) !== folio) throw roto('el folio del formulario no es el pedido');
  const p = XML_PERIODO.exec(xml);
  if (p === null || Number(p[1]) !== periodo.year || Number(p[2]) !== periodo.month) {
    throw roto('el período del formulario no es el pedido');
  }
  const m = XML_MONTO.exec(xml);

  const codigos: CodigoF29[] = [];
  let fechaPresentacion: string | null = null;
  let corrigeFolio: number | null = null;
  for (const [, attrs, body] of xml.matchAll(XML_CODIGOS)) {
    const codigo = XML_CODIGO.exec(body!)?.[1];
    if (codigo === undefined) throw roto('una línea del formulario no trae código');
    const tipo = XML_TIPO.exec(attrs!)?.[1] ?? null;
    const valor = (): string => {
      const v = XML_VALOR.exec(body!);
      if (v === null) throw roto(`el código ${codigo} no trae valor`);
      return v[1] ?? '';
    };
    if (tipo !== null && TIPOS_CIFRA.has(tipo)) {
      if (codigo !== CODIGO_FOLIO)
        codigos.push({ codigo, valor: cifra(valor(), `el código ${codigo}`) });
    } else if (tipo === 'F' && codigo === CODIGO_FECHA) {
      const d = /^(\d{2})(\d{2})(\d{4})$/.exec(valor().trim());
      if (d === null) throw roto('la fecha de presentación no es DDMMYYYY');
      fechaPresentacion = `${d[1]}/${d[2]}/${d[3]}`;
    } else if (tipo === null && codigo === CODIGO_CORRIGE) {
      const v = cifra(valor(), 'el folio corregido');
      corrigeFolio = v === null || v === 0 ? null : v;
    }
    // Everything else (tipo C, R, P, other F, the untyped SII-internal códigos) is never read.
  }
  return {
    folio,
    fechaPresentacion,
    corrigeFolio,
    total: m === null ? null : cifra(m[1]!, 'el total'),
    codigos,
  };
}

/** Read one filed F29 by its folio. The folio must be the session principal's: the caller takes
 *  it from the período's estado (`getDeclaracionConEstados`). A `//EX` is SII's message verbatim
 *  (`F29RechazoError`); a login wall is `SessionExpiredError`; a changed shape is « scraper
 *  roto ». */
export async function leerF29Presentada(
  call: RfiCaller,
  folio: number,
  periodo: Periodo,
): Promise<F29PresentadaLectura> {
  const res = await call(METHOD, [
    { type: CLS.long, value: { cls: CLS.long, values: [gwtLongToken(folio)] } },
    { type: CLS.integer, value: { cls: CLS.integer, values: [FORM_F29] } },
  ]);
  const lista = nodeOf(
    res,
    `[L${CLS.formularioInterno};`,
    'la respuesta no es una lista de formularios',
  );
  if (lista.values.length !== 1)
    throw roto(`se esperaba un formulario, llegaron ${lista.values.length}`);
  const interno = nodeOf(
    lista.values[0],
    CLS.formularioInterno,
    'el formulario no es FormularioInterno',
  );

  const folioNode = nodeOf(
    interno.values[INTERNO.folio],
    CLS.long,
    'el formulario no trae su folio',
  );
  const token = folioNode.values[0];
  if (typeof token !== 'string' || gwtLongValue(token) !== folio) {
    throw roto('el folio de la respuesta no es el pedido');
  }
  const decl = nodeOf(
    interno.values[INTERNO.declaracion],
    CLS.declaracion,
    'el formulario no trae su declaración',
  );
  const xml = decl.values[DECLARACION.xml];
  if (typeof xml !== 'string') throw roto('la declaración no trae el formulario');
  const estado = decl.values[DECLARACION.estado];
  return {
    ...leerFormularioRfi(xml, folio, periodo),
    estado: typeof estado === 'string' ? estado : null,
  };
}
