import { afterEach, describe, expect, it } from 'vitest';
import { FakePortalSession } from '../adapters/fake/index.js';
import { HOSTS } from '../config/index.js';
import { F29Error, F29RechazoError, SessionExpiredError } from '../errors/index.js';
import { Periodo } from '../periodo/index.js';
import { type RfiCaller, rfiCaller } from './f29-rfi.js';
import { clearGwtPermutations } from './gwt.js';
import { RFI_READ_LAYOUT } from './rfi-schema.js';
import { encodeOk7 } from './__fixtures__/gwt7-response.js';
import {
  gwtLongToken,
  gwtLongValue,
  leerF29Presentada,
  leerFormularioRfi,
} from './f29-presentada.js';
import type { Gwt7Node, Gwt7Param, Gwt7Value } from './gwt.js';

// Synthetic FormularioRfi (sii-contract/f29.md § Fase 2): no real folio, RUT or monto. It carries
// every class the reader must leave out — identity (C), the RUT (R), the período (P), an untyped
// IP — next to the figures it reads.
const FOLIO = 9999999999;
const CORRIGE = 8888888888;
const PERIODO = Periodo.parse('2026-01');
const cod = (codigo: string, valor: string, tipo?: string): string =>
  `<Codigos Secuencia="1" nro="1" orden="0"${tipo ? ` tipo="${tipo}"` : ''}>` +
  `<Codigo>${codigo}</Codigo><Valor>${valor}</Valor></Codigos>`;
const xml = (over: { folio?: number; periodo?: string; codigos?: string[] } = {}): string =>
  '<FormularioRfi><Formulario><RutRol>11111111</RutRol><RutDv>1</RutDv>' +
  `<Formulario>29</Formulario><Version>2</Version><Folio>${over.folio ?? FOLIO}</Folio>` +
  `<Periodo>${over.periodo ?? '2026-01'}-01T00:00:00-03:00</Periodo><Monto>12345</Monto>` +
  '<ListaCodigos>' +
  (
    over.codigos ?? [
      cod('01', 'RAZON SOCIAL SINTETICA', 'C'),
      cod('06', 'CALLE FALSA 123', 'C'),
      cod('55', 'correo@example.invalid', 'C'),
      cod('03', '11111111', 'R'),
      cod('15', '202601', 'P'),
      cod('07', String(FOLIO), 'N'),
      cod('315', '20022026', 'F'),
      cod('538', '20000', 'M'),
      cod('537', '7655', 'M'),
      cod('77', '300', 'M'),
      cod('91', '12345', 'M'),
      cod('586', '4', 'N'),
      cod('115', '0,125', 'D'),
      cod('4242', '1', 'M'),
      cod('9902', String(CORRIGE)),
      cod('9920', '192.0.2.1'),
    ]
  ).join('') +
  '</ListaCodigos><OrigenInternet>true</OrigenInternet></Formulario></FormularioRfi>';

const node = (cls: string, values: Gwt7Value[]): Gwt7Node => ({ cls, values });
/** A `FormularioInterno[]` with the folio at 18 and the declaración at 4 (rfi-schema layout). */
function respuesta(over: { xml?: string; folio?: number; estado?: string | null } = {}): Gwt7Node {
  const decl: Gwt7Value[] = Array.from({ length: 32 }, () => null);
  decl[16] = over.xml ?? xml();
  decl[22] = over.estado === undefined ? 'Vigente' : over.estado;
  decl[7] = '01/02/2026 10:00:00';
  const interno: Gwt7Value[] = Array.from({ length: 70 }, () => null);
  interno[4] = node('cl.sii.sdi.dim.rfi.to.DeclaracionCnEstados', decl);
  interno[7] = '11111111-1';
  interno[18] = node('java.lang.Long', [gwtLongToken(over.folio ?? FOLIO)]);
  return node('[Lcl.sii.sdi.dim.rfi.to.FormularioInterno;', [
    node('cl.sii.sdi.dim.rfi.to.FormularioInterno', interno),
  ]);
}

function caller(answer: () => Gwt7Value): {
  call: RfiCaller;
  calls: [string, readonly Gwt7Param[]][];
} {
  const calls: [string, readonly Gwt7Param[]][] = [];
  return {
    calls,
    call: (method, params) => {
      calls.push([method, params]);
      return Promise.resolve(answer());
    },
  };
}

describe('gwtLongToken', () => {
  it('writes GWT longs as big-endian base 64 and reads them back', () => {
    expect(gwtLongToken(0)).toBe('A');
    expect(gwtLongToken(63)).toBe('_');
    expect(gwtLongToken(64)).toBe('BA');
    expect(gwtLongValue('BA')).toBe(64);
    for (const n of [1, 29, 4095, 4096, FOLIO]) expect(gwtLongValue(gwtLongToken(n))).toBe(n);
    expect(gwtLongValue('no-es-token')).toBeNull();
    expect(() => gwtLongToken(-1)).toThrow(RangeError);
  });
});

describe('leerF29Presentada', () => {
  it('calls findDeclaracionesByFolio with the folio as a Long and 29 as an Integer', async () => {
    const { call, calls } = caller(() => respuesta());
    await leerF29Presentada(call, FOLIO, PERIODO);
    expect(calls).toEqual([
      [
        'findDeclaracionesByFolio',
        [
          {
            type: 'java.lang.Long',
            value: { cls: 'java.lang.Long', values: [gwtLongToken(FOLIO)] },
          },
          { type: 'java.lang.Integer', value: { cls: 'java.lang.Integer', values: [29] } },
        ],
      ],
    ]);
  });

  it('reads the figures by tipo, the fecha, the corrected folio and the total', async () => {
    const r = await leerF29Presentada(caller(() => respuesta()).call, FOLIO, PERIODO);
    expect(r).toEqual({
      folio: FOLIO,
      estado: 'Vigente',
      fechaPresentacion: '20/02/2026',
      corrigeFolio: CORRIGE,
      total: 12345,
      codigos: [
        { codigo: '538', valor: 20000 },
        { codigo: '537', valor: 7655 },
        { codigo: '77', valor: 300 },
        { codigo: '91', valor: 12345 },
        { codigo: '586', valor: 4 },
        { codigo: '115', valor: 0.125 },
        { codigo: '4242', valor: 1 },
      ],
    });
  });

  it('never reads the identity, the RUT, the período código or the untyped códigos', async () => {
    const r = await leerF29Presentada(caller(() => respuesta()).call, FOLIO, PERIODO);
    const json = JSON.stringify(r);
    for (const leak of ['RAZON', 'CALLE', 'correo', '11111111', '192.0.2.1', '202601']) {
      expect(json).not.toContain(leak);
    }
    const leidos = r.codigos.map((c) => c.codigo);
    for (const fuera of ['01', '03', '06', '07', '15', '55', '315', '9902', '9920']) {
      expect(leidos).not.toContain(fuera);
    }
  });

  it('a primitiva has no corrected folio; a null estado stays null', async () => {
    const sinCorrige = xml({ codigos: [cod('91', '0', 'M'), cod('9902', '0')] });
    const r = await leerF29Presentada(
      caller(() => respuesta({ xml: sinCorrige, estado: null })).call,
      FOLIO,
      PERIODO,
    );
    expect(r).toMatchObject({ corrigeFolio: null, estado: null, fechaPresentacion: null });
  });

  it('a changed shape is « scraper roto », and its message carries no value', async () => {
    const casos: Gwt7Value[] = [
      null,
      node('[Lcl.sii.sdi.dim.rfi.to.FormularioInterno;', []),
      respuesta({ folio: 1 }),
      respuesta({ xml: xml({ folio: 1 }) }),
      respuesta({ xml: xml({ periodo: '2025-12' }) }),
      respuesta({ xml: '<html>otra cosa</html>' }),
      respuesta({ xml: xml({ codigos: [cod('91', 'DOCE MIL', 'M')] }) }),
      respuesta({ xml: xml({ codigos: [cod('315', '2026-02-20', 'F')] }) }),
      respuesta({ xml: xml().replace('<Monto>12345</Monto>', '<Monto>doce</Monto>') }),
    ];
    for (const c of casos) {
      const err = await leerF29Presentada(caller(() => c).call, FOLIO, PERIODO).catch((e) => e);
      expect(err).toBeInstanceOf(F29Error);
      expect((err as Error).message).toMatch(/scraper roto/);
      expect((err as Error).message).not.toMatch(/\d{5,}|DOCE/);
    }
  });

  it('lets SII refusals and the login wall through as the transport raises them', async () => {
    const rechazo: RfiCaller = () => Promise.reject(new F29RechazoError('Mensaje de SII'));
    await expect(leerF29Presentada(rechazo, FOLIO, PERIODO)).rejects.toBeInstanceOf(
      F29RechazoError,
    );
    const muerta: RfiCaller = () => Promise.reject(new SessionExpiredError());
    await expect(leerF29Presentada(muerta, FOLIO, PERIODO)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );
  });
});

describe('leerFormularioRfi', () => {
  it('an empty <Valor/> is null, not zero', () => {
    const r = leerFormularioRfi(
      xml({ codigos: ['<Codigos tipo="M"><Codigo>77</Codigo><Valor/></Codigos>'] }),
      FOLIO,
      PERIODO,
    );
    expect(r.codigos).toEqual([{ codigo: '77', valor: null }]);
  });
});

// Through the real transport: the synthetic permutation, the real codec and `rfi-schema.ts`'s
// read layouts, so the field indices (4, 16, 18, 22) are checked against SII's layout.
describe('leerF29Presentada over the protocol-7 transport', () => {
  afterEach(() => clearGwtPermutations());
  const PERM = 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
  const POLICY = '44444444444444444444444444444444';
  const PERM_JS =
    `function PHc(){Yc.call(this,nge(),'formularioFacade','${POLICY}',VDc)}` +
    `a1='java.lang.Long/4227064769';a2='java.lang.Integer/3438268394';`;
  function session(answer: string): FakePortalSession {
    return new FakePortalSession({
      requestText: (url, opts) => {
        if (opts?.method === 'GET') return url.endsWith('rfi.nocache.js') ? `x='${PERM}'` : PERM_JS;
        return answer;
      },
    });
  }

  it('encodes the folio as a Long token and decodes the FormularioInterno answer', async () => {
    const s = session(encodeOk7(respuesta(), RFI_READ_LAYOUT));
    const r = await leerF29Presentada(rfiCaller(s), FOLIO, PERIODO);
    expect(r).toMatchObject({
      folio: FOLIO,
      estado: 'Vigente',
      total: 12345,
      corrigeFolio: CORRIGE,
    });
    expect(r.codigos).toHaveLength(7);
    expect(s.lastTextRequest?.url).toBe(`${HOSTS.portalApi}/rfiInternet/formularioFacade`);
    expect(s.lastTextRequest?.options?.body).toBe(
      `7|0|6|${HOSTS.portalApi}/rfiInternet/|${POLICY}|` +
        'cl.sii.sdi.dim.rfi.web.client.service.FormularioFacade|findDeclaracionesByFolio|' +
        `java.lang.Long/4227064769|java.lang.Integer/3438268394|1|2|3|4|2|5|6|5|${gwtLongToken(FOLIO)}|6|29|`,
    );
  });

  it("raises SII's //EX verbatim and the in-band login wall as a dead session", async () => {
    const ex =
      '//EX[2,1,["com.google.gwt.user.client.rpc.SerializableException/1","Mensaje de SII"],0,7]';
    await expect(leerF29Presentada(rfiCaller(session(ex)), FOLIO, PERIODO)).rejects.toBeInstanceOf(
      F29RechazoError,
    );
    const muro =
      '//EX[2,1,["cl.sii.sdi.core.web.aa.gwt.shared.SdiSerializableServiceException/1234567890",' +
      '"302|https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html?https://www4.sii.cl/rfiInternet/index.html"],0,7]';
    await expect(
      leerF29Presentada(rfiCaller(session(muro)), FOLIO, PERIODO),
    ).rejects.toBeInstanceOf(SessionExpiredError);
  });
});
