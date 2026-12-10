import { describe, it, expect } from 'vitest';
import { atributosCurados, parseDatosCntrNow, regimenTributario } from './datos-cntr.js';
import type { DatosCntr } from './datos-cntr.js';

// Synthetic Mi SII HTML: the inline DatosCntrNow literal surrounded by the real page's
// chrome + trailing script (values synthetic — no real PII, ADR-004).
const miSiiHtml = (inner: string): string =>
  `<!doctype html><html><head><title>MISII</title></head><body>
   <script>var DatosCntrNow = ${inner};</script>
   <script>var Otra = { rut: 999 }; function f(){ return {a:1}; }</script>
   </body></html>`;

describe('parseDatosCntrNow', () => {
  it('extracts the balanced object literal, ignoring trailing page script', () => {
    const html = miSiiHtml(
      '{"codigoError":0,"contribuyente":{"rut":11111111,"dv":"1","razonSocial":null,' +
        '"nombres":"Juanita","apellidoPaterno":"Pérez","eMail":"j@example.cl"},"direcciones":[{}]}',
    );
    const datos = parseDatosCntrNow(html);
    expect(datos?.contribuyente?.rut).toBe(11111111);
    expect(datos?.contribuyente?.dv).toBe('1');
    expect(datos?.contribuyente?.nombres).toBe('Juanita');
    expect(datos?.contribuyente?.eMail).toBe('j@example.cl');
  });

  it('handles a brace inside a string value without breaking the balance', () => {
    const datos = parseDatosCntrNow(
      miSiiHtml('{"contribuyente":{"rut":"12","dv":"3","nombres":"A {B} C"}}'),
    );
    expect(datos?.contribuyente?.nombres).toBe('A {B} C');
    expect(datos?.contribuyente?.dv).toBe('3');
  });

  it('returns null when the object is absent (dead session bounced to the login page)', () => {
    expect(parseDatosCntrNow('<html><body>Ingreso Mi SII — zeusr login</body></html>')).toBeNull();
  });

  it('reads the atributos codes, and a changed atributos shape never costs the identity (#208)', () => {
    const datos = parseDatosCntrNow(
      miSiiHtml(
        '{"contribuyente":{"rut":11111111,"dv":"1"},"atributos":[{"rut":11111111,"dv":"1",' +
          '"atrCodigo":"14D1","fechaInicio":"01-03-2026","fechaTermino":null,"eliminado":null}]}',
      ),
    );
    expect(datos?.atributos?.[0]?.atrCodigo).toBe('14D1');
    const changed = parseDatosCntrNow(
      miSiiHtml('{"contribuyente":{"rut":11111111,"dv":"1"},"atributos":"otra forma"}'),
    );
    expect(changed?.contribuyente?.rut).toBe(11111111);
    expect(changed?.atributos).toBeNull();
  });

  it('a non-string alertas field loses that field, never the identity (#214)', () => {
    for (const [campo, valor] of [
      ['fechaInicioActividades', 1577836800000],
      ['fechaInicioActividades', { fecha: '2020-01-01' }],
      ['fechaTerminoGiro', 1577836800000],
      ['autorizadoDeclararDia20', false],
    ] as const) {
      const datos = parseDatosCntrNow(
        miSiiHtml(
          JSON.stringify({
            contribuyente: { rut: 11111111, dv: '1', nombres: 'A', [campo]: valor },
          }),
        ),
      );
      expect(datos?.contribuyente?.rut).toBe(11111111);
      expect(datos?.contribuyente?.nombres).toBe('A');
      expect(datos?.contribuyente?.[campo]).toBeNull();
    }
  });

  it('returns null on an unbalanced / unparseable literal rather than throwing', () => {
    expect(parseDatosCntrNow('<script>var DatosCntrNow = {oops</script>')).toBeNull();
  });
});

describe('regimenTributario (#257) — shared by alertas and whoami', () => {
  const d = (contribuyente: Record<string, unknown>, atributos?: unknown): DatosCntr =>
    parseDatosCntrNow(
      miSiiHtml(
        JSON.stringify({
          contribuyente: { rut: 1, dv: '9', ...contribuyente },
          ...(atributos !== undefined && { atributos }),
        }),
      ),
    ) as DatosCntr;
  const regimen14D = (fechaInicio: string, extra: Record<string, unknown> = {}) => ({
    atrCodigo: '14D1',
    fechaInicio,
    fechaTermino: null,
    eliminado: null,
    ...extra,
  });

  it('no DatosCntrNow at all: every field unknown', () => {
    expect(regimenTributario(null)).toEqual({
      inicioActividades: null,
      terminoGiro: null,
      obligadoF29Desde: null,
      segundaCategoria: null,
      diaF29: null,
    });
  });

  it('obligadoF29Desde is the later of the inicio and the regime start', () => {
    const inicio = { fechaInicioActividades: '2026-03-26 00:00:00.0' };
    expect(regimenTributario(d(inicio, [regimen14D('01-05-2026')])).obligadoF29Desde).toBe(
      '2026-05',
    );
    expect(regimenTributario(d(inicio, [regimen14D('01-01-2020')])).obligadoF29Desde).toBe(
      '2026-03',
    );
  });

  it('no obligation without an inicio, with an ended or deleted regime, or an unparseable start', () => {
    const inicio = { fechaInicioActividades: '2026-03-26 00:00:00.0' };
    expect(regimenTributario(d({}, [regimen14D('01-05-2026')])).obligadoF29Desde).toBeNull();
    const ended = regimen14D('01-05-2026', { fechaTermino: '01-06-2026' });
    expect(regimenTributario(d(inicio, [ended])).obligadoF29Desde).toBeNull();
    // An ended regime and no SGPE: nothing states the category (#318).
    expect(regimenTributario(d(inicio, [ended])).segundaCategoria).toBeNull();
    const deleted = regimen14D('01-05-2026', { eliminado: 'S' });
    expect(regimenTributario(d(inicio, [deleted])).obligadoF29Desde).toBeNull();
    expect(regimenTributario(d(inicio, [regimen14D('2026-05-01')])).obligadoF29Desde).toBeNull();
    // One start that parses and one that does not: no proof of when it began.
    const both = [regimen14D('01-05-2026'), regimen14D('??')];
    expect(regimenTributario(d(inicio, both)).obligadoF29Desde).toBeNull();
  });

  it('segundaCategoria is « no » only when the read states it (#314, #318)', () => {
    const sgpe = (valor: string, extra: Record<string, unknown> = {}) => [
      { atrCodigo: 'SGPE', fechaInicio: '01-01-2020', valor, ...extra },
    ];
    const cat2 = 'Tipo contribuyente=1 y Categoría Contribuyente = 2';
    const seg = (atributos?: unknown) => regimenTributario(d({}, atributos)).segundaCategoria;
    // Not read: absent, or a shape the schema drops.
    expect(seg()).toBeNull();
    expect(seg('otra forma')).toBeNull();
    // Read, but no active SGPE (an empty list included): nothing states it, unknown (#318).
    expect(seg([])).toBeNull();
    expect(seg([{ atrCodigo: 'NOTI', valor: 'x@example.cl' }])).toBeNull();
    // SGPE « = 2 »: yes; « = 1 y 2 » is not segunda categoría only.
    expect(seg(sgpe(cat2))).toBe(true);
    expect(seg(sgpe('Tipo contribuyente=1 y Categoría Contribuyente = 1 y 2'))).toBe(false);
    expect(seg(sgpe('Tipo contribuyente=1 y Categoría Contribuyente = 1'))).toBe(false);
    // A « = 2 » wins over another active SGPE that does not state the category.
    expect(seg([...sgpe(cat2), ...sgpe('PERSONA')])).toBe(true);
    // An active SGPE that does not state the category (observed « PERSONA », #314): unknown.
    expect(seg(sgpe('PERSONA'))).toBeNull();
    expect(seg([{ atrCodigo: 'SGPE', fechaInicio: '01-01-2020' }])).toBeNull();
    // An SGPE no longer in force says nothing about today, and an ended one was never observed
    // live: unknown, never « no » (#318).
    expect(seg(sgpe(cat2, { fechaTermino: '01-01-2021' }))).toBeNull();
    expect(seg(sgpe(cat2, { eliminado: 'S' }))).toBeNull();
    // An ended SGPE beside an active one naming another category: that one decides.
    const otra = 'Tipo contribuyente=1 y Categoría Contribuyente = 1 y 2';
    expect(seg([...sgpe(cat2, { fechaTermino: '01-01-2021' }), ...sgpe(otra)])).toBe(false);
    // A primera-categoría regime in force wins over an SGPE « = 2 ».
    expect(seg([...sgpe(cat2), regimen14D('01-01-2021')])).toBe(false);
  });

  it('diaF29 reads "S" / "N" and leaves anything else unknown', () => {
    expect(regimenTributario(d({ autorizadoDeclararDia20: 'S' })).diaF29).toBe(20);
    expect(regimenTributario(d({ autorizadoDeclararDia20: ' n ' })).diaF29).toBe(12);
    expect(regimenTributario(d({ autorizadoDeclararDia20: 'X' })).diaF29).toBeNull();
    expect(regimenTributario(d({ autorizadoDeclararDia20: 20 })).diaF29).toBeNull(); // .catch(null)
  });

  it('an impossible or odd date reads null and never throws (#214)', () => {
    const r = regimenTributario(
      d({ fechaInicioActividades: '2026-13-40 00:00:00.0', fechaTerminoGiro: 12345 }, [
        regimen14D('31-02-2026'),
      ]),
    );
    expect(r.inicioActividades).toBeNull();
    expect(r.terminoGiro).toBeNull();
    expect(r.obligadoF29Desde).toBeNull();
  });
});

describe('atributosCurados (#314) — what the regime was derived from', () => {
  const d = (atributos?: unknown): DatosCntr | null =>
    parseDatosCntrNow(
      miSiiHtml(
        JSON.stringify({
          contribuyente: { rut: 11111111, dv: '1' },
          ...(atributos !== undefined && { atributos }),
        }),
      ),
    );

  it('null when the atributos were not read', () => {
    expect(atributosCurados(null)).toBeNull();
    expect(atributosCurados(d())).toBeNull();
    expect(atributosCurados(d('otra forma'))).toBeNull();
    expect(atributosCurados(d([]))).toEqual([]);
  });

  it('keeps code, start, in force and SGPE valor; leaves every other field out', () => {
    // Shapes observed 2026-10-23 / 2026-11-18; values synthetic (no real PII).
    const comun = {
      rut: 11111111,
      dv: '1',
      fechaCreacion: '02-02-2020',
      usuarioActivacion: 'USUARIO-SINTETICO',
      usuarioDesactivacion: null,
    };
    const curados = atributosCurados(
      d([
        {
          ...comun,
          atrCodigo: ' 14D1 ',
          descAtrCodigo: 'REGIMEN SINTETICO',
          fechaInicio: '01-04-2026',
          fechaTermino: null,
          eliminado: null,
          valor: 'S',
        },
        {
          ...comun,
          atrCodigo: 'NOTI',
          descAtrCodigo: 'NOTIFICACION',
          fechaInicio: '26-03-2026',
          fechaTermino: null,
          eliminado: null,
          valor: 'notifica@example.cl',
        },
        {
          ...comun,
          atrCodigo: 'SGPE',
          descAtrCodigo: 'PERSONA',
          fechaInicio: '04-05-2020',
          fechaTermino: '01-01-2021',
          eliminado: null,
          valor: 'Tipo contribuyente=1  y Categor\u001a\u001a\u001aa Contribuyente = 2 ',
        },
        { atrCodigo: null, fechaInicio: '2020-05-04' },
      ]),
    );
    expect(curados).toEqual([
      { codigo: '14D1', fechaInicio: '2026-04-01', activo: true },
      { codigo: 'NOTI', fechaInicio: '2026-03-26', activo: true },
      {
        codigo: 'SGPE',
        fechaInicio: '2020-05-04',
        activo: false,
        valor: 'Tipo contribuyente=1 y Categor\ufffda Contribuyente = 2',
      },
      { codigo: null, fechaInicio: null, activo: true },
    ]);
    const json = JSON.stringify(curados);
    for (const fuera of [
      '11111111',
      'notifica@example.cl',
      'REGIMEN SINTETICO',
      'NOTIFICACION',
      'USUARIO-SINTETICO',
      '02-02-2020',
      '"S"',
    ]) {
      expect(json).not.toContain(fuera);
    }
  });
});
