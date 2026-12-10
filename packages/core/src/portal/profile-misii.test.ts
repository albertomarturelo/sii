import { describe, it, expect } from 'vitest';
import { FakePortalSession } from '../adapters/fake/index.js';
import { HOSTS } from '../config/index.js';
import { NetworkError, ProfileError, SessionExpiredError } from '../errors/index.js';
import type { FormRequest } from '../seams/index.js';
import { fechaSii, fetchActividadesTerminadas, fetchProfile } from './profile-misii.js';

// Synthetic data only (no SII, no real PII): invented RUTs, comunas and addresses. The row shape
// is the one observed 2026-12-10 (sii-contract/profile.md); every value is invented.
const DOMICILIO = {
  codigoError: 0,
  descripcionError: 'Contribuyente posee dirección',
  sysdate: null,
  codigo: '00000012',
  comunaCodigo: '99001',
  comunaDescripcion: 'COMUNA SINTETICA',
  regionCodigo: '99',
  regionDescripcion: 'REGION SINTETICA',
  tipoDomicilioCodigo: '1',
  tipoDomicilioDescripcion: 'DOMICILIO',
  manzana: '123',
  predio: '045',
  calle: ' CALLE FALSA ',
  numero: null,
  bloque: null,
  departamento: '1203',
  villaPoblacion: null,
  ciudad: null,
  fax: null,
  telefono: '22223333',
  fuente: null,
  tipoPropiedadCodigo: '2',
  tipoPropiedadDescripcion: 'PROPIEDAD SINTETICA',
  rutPropietario: '11111111',
  dvPropietario: '1',
  canon: '55555',
  areaTelefono: null,
  areaFax: null,
  codigoPostal: null,
  casilla: null,
  correo: 'correo@example.cl',
  mail: null,
  fechaModiRegistro: '2026-03-26 00:00:00.0',
};
// A sucursal's shape is not observed: SII's page reads the same fields for every row
// (`completarDatosDirecciones`), so it is built from the same keys with another tipo.
const SUCURSAL = {
  ...DOMICILIO,
  codigo: '00000003',
  tipoDomicilioCodigo: '9',
  tipoDomicilioDescripcion: 'TIPO SINTETICO',
  calle: 'PASAJE INVENTADO',
  numero: '45',
  departamento: null,
  fechaModiRegistro: '2026-05-01 10:00:00.0',
};
const CONTRIBUYENTE = {
  codigoError: 0,
  rut: '20000042',
  dv: '0',
  razonSocial: 'SINTETICA SPA',
  glosaActividad: ' GLOSA SINTETICA DE ACTIVIDAD ',
};
// `actEcos[]` as observed 2026-12-10 (keys and formats); every value invented.
const ACT_1 = {
  codigoError: 0,
  descripcionError: 'Contribuyente posee actividades económicas',
  sysdate: null,
  codigo: '999901',
  descripcion: 'ACTIVIDAD SINTETICA UNO',
  categoriaTributaria: '1',
  afectoIva: 'S',
  fechaInicio: '01-04-2026',
};
const ACT_2 = {
  ...ACT_1,
  codigo: '999902',
  descripcion: 'ACTIVIDAD SINTETICA DOS',
  categoriaTributaria: '2',
  afectoIva: 'N',
  fechaInicio: '15-01-2020',
};
const ok = (direcciones: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    codigoError: 0,
    descripcionError: 'OK',
    sysdate: null,
    contribuyente: CONTRIBUYENTE,
    actEcos: [ACT_1, ACT_2],
    direcciones,
    representantes: [{ rut: '22222222', nombres: 'TERCERO' }],
    socios: [{ rut: '33333333', nombres: 'SOCIO' }],
    timbrajes: [],
    ...extra,
  });

function session(body: string | (() => string)) {
  const calls: { url: string; options?: FormRequest }[] = [];
  const s = new FakePortalSession({
    requestForm: (url, options) => {
      calls.push({ url, ...(options ? { options } : {}) });
      return typeof body === 'function' ? body() : body;
    },
  });
  return { s, calls };
}

describe('fetchProfile (Mi SII opc=112; fakes, synthetic data)', () => {
  it("con-datos: POSTs SII's own form and curates each address, sorted by código", async () => {
    const { s, calls } = session(ok([DOMICILIO, SUCURSAL]));
    const { direcciones } = await fetchProfile(s);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(HOSTS.miSiiCarta);
    expect(calls[0]?.options?.form).toEqual({ opc: '112' });
    expect(direcciones.map((d) => d.codigo)).toEqual(['00000003', '00000012']);
    expect(direcciones[1]).toEqual({
      codigo: '00000012',
      tipo: { codigo: '1', descripcion: 'DOMICILIO' },
      calle: 'CALLE FALSA',
      numero: null,
      bloque: null,
      departamento: '1203',
      villaPoblacion: null,
      ciudad: null,
      comuna: { codigo: '99001', nombre: 'COMUNA SINTETICA' },
      region: { codigo: '99', nombre: 'REGION SINTETICA' },
      desde: '2026-03-26',
    });
    expect(direcciones[0]).toMatchObject({
      tipo: { codigo: '9', descripcion: 'TIPO SINTETICO' },
      numero: '45',
      desde: '2026-05-01',
    });
  });

  it("drops the owner's RUT, the rol, phones, mails and every third party (no raw)", async () => {
    const json = JSON.stringify(await fetchProfile(session(ok([DOMICILIO])).s));
    for (const leak of [
      '11111111',
      '22223333',
      'correo@example.cl',
      '55555',
      'PROPIEDAD SINTETICA',
      'TERCERO',
      'SOCIO',
      '20000042',
      'SINTETICA SPA',
    ]) {
      expect(json).not.toContain(leak);
    }
    for (const k of ['manzana', 'predio', 'rutPropietario', 'telefono', 'correo', 'raw']) {
      expect(json).not.toContain(`"${k}"`);
    }
  });

  it('vacio: an empty, null or absent list is « no registra información »', async () => {
    expect((await fetchProfile(session(ok([])).s)).direcciones).toEqual([]);
    expect((await fetchProfile(session(ok(null)).s)).direcciones).toEqual([]);
    const sinClave = JSON.stringify({ codigoError: 0, contribuyente: CONTRIBUYENTE });
    expect((await fetchProfile(session(sinClave).s)).direcciones).toEqual([]);
  });

  it("drops SII's all-blank phantom row, as SII's own page does", async () => {
    const fantasma = {
      codigo: '',
      calle: ' ',
      numero: null,
      villaPoblacion: null,
      comunaDescripcion: '',
      regionDescripcion: null,
      tipoDomicilioDescripcion: 'DOMICILIO',
    };
    expect((await fetchProfile(session(ok([fantasma])).s)).direcciones).toEqual([]);
    const { direcciones } = await fetchProfile(session(ok([fantasma, DOMICILIO])).s);
    expect(direcciones.map((d) => d.codigo)).toEqual(['00000012']);
  });

  it("reads a date the two ways SII's dateOrderKey does; anything else is null", () => {
    expect(fechaSii('2026-03-26 00:00:00.0')).toBe('2026-03-26');
    expect(fechaSii('2026-03-26')).toBe('2026-03-26');
    expect(fechaSii('26-03-2026')).toBe('2026-03-26');
    expect(fechaSii('1/3/2026 10:00')).toBe('2026-03-01');
    expect(fechaSii('2026-02-30 00:00:00.0')).toBeNull();
    expect(fechaSii('26.03.2026')).toBeNull();
    expect(fechaSii(null)).toBeNull();
  });

  it("sesion-muerta: SII's missing-session answer is SessionExpiredError, never « no address »", async () => {
    const err = await fetchProfile(
      session('{"codigoResp":-2, "glosaRespuesta":"Error: Autenticacion"}').s,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SessionExpiredError);
    expect((err as Error).message).toContain('Error: Autenticacion');
  });

  it("surfaces SII's other codigoResp and codigoError verbatim", async () => {
    await expect(
      fetchProfile(session('{"codigoResp":-9,"glosaRespuesta":"Servicio no disponible"}').s),
    ).rejects.toThrow('Servicio no disponible');
    await expect(
      fetchProfile(session(ok([], { codigoError: 3, descripcionError: 'Error sintético' })).s),
    ).rejects.toThrow('Error sintético');
  });

  it('inesperado: fails loud ("scraper roto") on a body that is not the observed shape', async () => {
    await expect(fetchProfile(session('<html>Mi SII</html>').s)).rejects.toThrow(/Scraper roto/);
    await expect(fetchProfile(session('[1,2]').s)).rejects.toThrow(/Scraper roto/);
    await expect(fetchProfile(session('{"otra":"cosa"}').s)).rejects.toThrow(/contribuyente/);
    await expect(fetchProfile(session(ok('no-es-lista')).s)).rejects.toThrow(/Scraper roto/);
    await expect(fetchProfile(session(ok(['texto'])).s)).rejects.toThrow(/no es un objeto/);
  });

  it('lets a dead session and a network failure through unchanged', async () => {
    const dead = session(() => {
      throw new SessionExpiredError('Sesión expirada (sintético).');
    });
    await expect(fetchProfile(dead.s)).rejects.toBeInstanceOf(SessionExpiredError);
    const net = session(() => {
      throw new NetworkError('sin red (sintético)', {
        host: new URL(HOSTS.miSiiCarta).host,
        causa: 'ECONNRESET',
      });
    });
    await expect(fetchProfile(net.s)).rejects.toBeInstanceOf(NetworkError);
  });

  it("wraps any other seam failure as ProfileError, keeping the seam's message", async () => {
    const odd = session(() => {
      throw new Error('respuesta inesperada (sintético)');
    });
    const err = await fetchProfile(odd.s).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProfileError);
    expect((err as Error).message).toContain('respuesta inesperada (sintético)');
  });

  it('con-datos: reads several vigente actividades and the glosa, text verbatim', async () => {
    const { actividades } = await fetchProfile(session(ok([DOMICILIO])).s);
    expect(actividades.glosa).toBe('GLOSA SINTETICA DE ACTIVIDAD');
    expect(actividades.vigentes).toEqual([
      {
        codigo: '999901',
        descripcion: 'ACTIVIDAD SINTETICA UNO',
        categoria: '1',
        afectaIva: true,
        fechaInicio: '2026-04-01',
        fechaTermino: null,
      },
      {
        codigo: '999902',
        descripcion: 'ACTIVIDAD SINTETICA DOS',
        categoria: '2',
        afectaIva: false,
        fechaInicio: '2020-01-15',
        fechaTermino: null,
      },
    ]);
  });

  it('vacio: no actividades, null, or the single codigoError-1 entry SII reads as « no registra »', async () => {
    const vig = async (actEcos: unknown) =>
      (await fetchProfile(session(ok([], { actEcos })).s)).actividades.vigentes;
    expect(await vig([])).toEqual([]);
    expect(await vig(null)).toEqual([]);
    expect(await vig([{ codigoError: 1, descripcionError: 'Sin actividades' }])).toEqual([]);
    expect(await vig([{ codigoError: '1' }])).toEqual([]);
    // Only the SINGLE entry rule: two entries are listed as they come.
    expect(await vig([ACT_1, { ...ACT_2, codigoError: 1 }])).toHaveLength(2);
  });

  it('an afectoIva other than S / N, or an unreadable date, is null, never a guess', async () => {
    const [a] = (
      await fetchProfile(
        session(ok([], { actEcos: [{ ...ACT_1, afectoIva: 'X', fechaInicio: '2026/04' }] })).s,
      )
    ).actividades.vigentes;
    expect(a).toMatchObject({ afectaIva: null, fechaInicio: null });
  });

  it('inesperado: a non-object actividad is "scraper roto"', async () => {
    await expect(fetchProfile(session(ok([], { actEcos: ['texto'] })).s)).rejects.toThrow(
      /actividad de Mi SII .*no es un objeto/,
    );
  });
});

// `opc=21` rows are FROM THE RENDERER (`call_giros_out`), not observed: these fixtures carry the
// keys it reads, with invented values.
const TERMINADA = {
  tacnCodigo: '999903',
  tacnDesc: 'ACTIVIDAD SINTETICA TERMINADA',
  categoriaTributaria: '1',
  afectaIva: 'S',
  fechaInicio: '2018-03-01 00:00:00.0',
  fechaTermino: '2021-12-31 00:00:00.0',
};
const historico = (list: unknown) =>
  JSON.stringify({
    numRegistros: Array.isArray(list) ? list.length : 0,
    listHistoricoGiros: list,
  });

describe('fetchActividadesTerminadas (Mi SII opc=21; renderer shape, synthetic data)', () => {
  it("con-datos: POSTs SII's own form and reads an ended activity with its dates", async () => {
    const { s, calls } = session(historico([TERMINADA]));
    expect(await fetchActividadesTerminadas(s)).toEqual([
      {
        codigo: '999903',
        descripcion: 'ACTIVIDAD SINTETICA TERMINADA',
        categoria: '1',
        afectaIva: true,
        fechaInicio: '2018-03-01',
        fechaTermino: '2021-12-31',
      },
    ]);
    expect(calls[0]?.url).toBe(HOSTS.miSiiCarta);
    expect(calls[0]?.options?.form).toEqual({ year: '', opc: '21', VIEW: '1' });
  });

  it('vacio: an empty or null list is « no registra información »', async () => {
    const vacia = JSON.stringify({ numRegistros: 0, listHistoricoGiros: [] });
    expect(await fetchActividadesTerminadas(session(vacia).s)).toEqual([]);
    expect(await fetchActividadesTerminadas(session(historico(null)).s)).toEqual([]);
  });

  it('inesperado: numRegistros disagreeing with the list is an error', async () => {
    const malo = JSON.stringify({ numRegistros: 2, listHistoricoGiros: [TERMINADA] });
    await expect(fetchActividadesTerminadas(session(malo).s)).rejects.toThrow(
      /dice 2 registros y envía 1/,
    );
    const sinCuenta = JSON.stringify({ listHistoricoGiros: [TERMINADA] });
    expect(await fetchActividadesTerminadas(session(sinCuenta).s)).toHaveLength(1);
    const nula = JSON.stringify({ numRegistros: 0, listHistoricoGiros: null });
    expect(await fetchActividadesTerminadas(session(nula).s)).toEqual([]);
  });

  it('a body that is not JSON is never echoed (it can reach the model)', async () => {
    const secreto = '<html>TEXTO DE LA PAGINA DEL SII</html>';
    for (const p of [
      fetchProfile(session(secreto).s),
      fetchActividadesTerminadas(session(secreto).s),
    ]) {
      const err = await p.catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ProfileError);
      expect((err as Error).message).not.toContain('TEXTO DE LA PAGINA');
    }
  });

  it("inesperado: a row without the renderer's fields, or no list at all, is an error", async () => {
    await expect(
      fetchActividadesTerminadas(
        session(JSON.stringify({ listHistoricoGiros: [{ codigo: '1', descripcion: 'x' }] })).s,
      ),
    ).rejects.toThrow(/tacnCodigo/);
    await expect(fetchActividadesTerminadas(session('{"numRegistros":0}').s)).rejects.toThrow(
      /listHistoricoGiros/,
    );
    await expect(fetchActividadesTerminadas(session('<html/>').s)).rejects.toThrow(/Scraper roto/);
    await expect(fetchActividadesTerminadas(session(historico('x')).s)).rejects.toThrow(
      /Scraper roto/,
    );
  });

  it("sesion-muerta: SII's missing-session answer is SessionExpiredError", async () => {
    await expect(
      fetchActividadesTerminadas(
        session('{"codigoResp":-2, "glosaRespuesta":"Error: Autenticacion"}').s,
      ),
    ).rejects.toBeInstanceOf(SessionExpiredError);
    await expect(
      fetchActividadesTerminadas(session('{"codigoResp":-9,"glosaRespuesta":"Caído"}').s),
    ).rejects.toThrow('Caído');
  });

  it('wraps a seam failure as ProfileError, lets a dead session through', async () => {
    const odd = session(() => {
      throw new Error('raro (sintético)');
    });
    await expect(fetchActividadesTerminadas(odd.s)).rejects.toBeInstanceOf(ProfileError);
    const dead = session(() => {
      throw new SessionExpiredError('Sesión expirada (sintético).');
    });
    await expect(fetchActividadesTerminadas(dead.s)).rejects.toBeInstanceOf(SessionExpiredError);
  });
});
