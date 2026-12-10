import { describe, it, expect } from 'vitest';
import { FakePortalSession } from '../adapters/fake/index.js';
import { HOSTS } from '../config/index.js';
import { NetworkError, ProfileError, SessionExpiredError } from '../errors/index.js';
import type { FormRequest } from '../seams/index.js';
import { fechaRegistro, fetchProfile } from './profile-misii.js';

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
const CONTRIBUYENTE = { codigoError: 0, rut: '20000042', dv: '0', razonSocial: 'SINTETICA SPA' };
const ok = (direcciones: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    codigoError: 0,
    descripcionError: 'OK',
    sysdate: null,
    contribuyente: CONTRIBUYENTE,
    actEcos: [],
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

  it('a date in another format is null, never a guess', () => {
    expect(fechaRegistro('2026-03-26 00:00:00.0')).toBe('2026-03-26');
    expect(fechaRegistro('2026-03-26')).toBe('2026-03-26');
    expect(fechaRegistro('26-03-2026')).toBeNull();
    expect(fechaRegistro('2026-02-30 00:00:00.0')).toBeNull();
    expect(fechaRegistro(null)).toBeNull();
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
});
