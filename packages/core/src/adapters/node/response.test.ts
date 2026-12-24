import { describe, it, expect } from 'vitest';
import {
  charsetOfBody,
  formLoginWallError,
  loginStubTarget,
  nonJsonResponseError,
} from './response.js';
import { SessionExpiredError, UnexpectedResponseError } from '../../errors/index.js';
import { MI_SII_LOGIN_STUB } from './__fixtures__/login-stub.js';

describe('nonJsonResponseError (SDI non-JSON classification)', () => {
  it('a response bounced to the login host → SessionExpiredError (actionable)', () => {
    const e = nonJsonResponseError('https://zeusr.sii.cl/AUT2000/login.html', 'text/html', 200);
    expect(e).toBeInstanceOf(SessionExpiredError);
    expect(e.message).toContain('sii auth login');
  });

  it('an HTML body on the same SDI host (same-host login wall) → SessionExpiredError', () => {
    const e = nonJsonResponseError(
      'https://www4.sii.cl/consdcvinternetui/x',
      'text/html; charset=UTF-8',
      200,
    );
    expect(e).toBeInstanceOf(SessionExpiredError);
  });

  it('a non-HTML unexpected response on an SDI host → UnexpectedResponseError with status + content-type', () => {
    const e = nonJsonResponseError('https://www4.sii.cl/consdcvinternetui/x', 'text/plain', 502);
    expect(e).toBeInstanceOf(UnexpectedResponseError);
    expect(e).not.toBeInstanceOf(SessionExpiredError);
    expect(e.message).toContain('502');
    expect(e.message).toContain('text/plain');
  });

  it('an empty content-type still produces a readable message', () => {
    const e = nonJsonResponseError('https://www4.sii.cl/x', '', 500);
    expect(e).toBeInstanceOf(UnexpectedResponseError);
    expect(e.message).toContain('sin content-type');
    expect(e.message).toContain('cuerpo vacío');
  });

  // Observed live 2026-09-11 (GH-111): a live session on cte-api obtenerValorParametro gets
  // HTTP 200 text/plain with a bare URL. Not a wall; the error must show the body.
  it('a 200 text/plain bare URL on a non-login host → UnexpectedResponseError naming endpoint + body', () => {
    const e = nonJsonResponseError(
      'https://www2.sii.cl/app/cte-api-carpetatributaria/11111111-1/recurso/v2/carpeta-tributaria/obtenerValorParametro',
      'text/plain;charset=utf-8',
      200,
      'https://www4.sii.cl/modificacioncntrui/#/modificacionmail',
    );
    expect(e).toBeInstanceOf(UnexpectedResponseError);
    expect(e).not.toBeInstanceOf(SessionExpiredError);
    expect(e.message).toContain('text/plain');
    expect(e.message).toContain('200');
    expect(e.message).toContain('/carpeta-tributaria/obtenerValorParametro');
    expect(e.message).toContain('https://www4.sii.cl/modificacioncntrui/#/modificacionmail');
  });

  it('a non-JSON body whose content-type CLAIMS json says so explicitly (the header lied)', () => {
    const e = nonJsonResponseError(
      'https://www4.sii.cl/consdcvinternetui/x',
      'application/json;charset=UTF-8',
      200,
      'texto plano',
    );
    expect(e).toBeInstanceOf(UnexpectedResponseError);
    expect(e.message).toContain('application/json');
    expect(e.message).toContain('no es JSON');
    expect(e.message).toContain('texto plano');
  });

  it('the body snippet is whitespace-collapsed and capped at ~80 chars', () => {
    const body = 'linea uno\n\tlinea   dos ' + 'x'.repeat(200);
    const e = nonJsonResponseError('https://www4.sii.cl/x', 'application/json', 200, body);
    expect(e.message).toContain('linea uno linea dos');
    expect(e.message).not.toContain('\n');
    expect(e.message).toContain('…');
    expect(e.message.length).toBeLessThan(260);
  });

  it('an HTML body served with a json content-type is still the login wall (HTML wins)', () => {
    const e = nonJsonResponseError(
      'https://www4.sii.cl/consdcvinternetui/x',
      'text/html; charset=UTF-8',
      200,
      '<html><body>Ingrese su RUT y Clave</body></html>',
    );
    expect(e).toBeInstanceOf(SessionExpiredError);
  });

  it('a bounce to LOGIN_HOST is the wall regardless of content-type or body', () => {
    const e = nonJsonResponseError(
      'https://zeusr.sii.cl/cgi_AUT2000/CAutInicio.cgi',
      'application/json',
      200,
      'texto',
    );
    expect(e).toBeInstanceOf(SessionExpiredError);
  });
});

describe('formLoginWallError (authenticated form-POST login-wall, ADR-017)', () => {
  it('a form POST bounced to the login host → SessionExpiredError (actionable)', () => {
    const e = formLoginWallError('https://zeusr.sii.cl/AUT2000/login.html');
    expect(e).toBeInstanceOf(SessionExpiredError);
    expect(e?.message).toContain('sii auth login');
  });

  it('a landing on zeus + the login path is the wall too, and its query never leaks (ADR-040)', () => {
    const e = formLoginWallError(
      'https://zeus.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html?https://www4.sii.cl/crepInternet/pdfGen?r=11111111&s=000000000000',
    );
    expect(e).toBeInstanceOf(SessionExpiredError);
    expect(e?.message).not.toMatch(/11111111|000000000000/);
  });

  it('another page on zeus is NOT a wall → null', () => {
    expect(formLoginWallError('https://zeus.sii.cl/avisos/mantencion.html')).toBeNull();
  });

  it('an HTML response on the emit host (loa.sii.cl) is NOT a wall (HTML is expected) → null', () => {
    // Unlike requestJson, an HTML body from the TMBECN_* CGIs is the normal case.
    expect(
      formLoginWallError('https://loa.sii.cl/cgi_IMT/TMBECN_BoletaHonorariosElectronica.cgi'),
    ).toBeNull();
  });
});

describe('charsetOfBody (the charset a response body is decoded with)', () => {
  const NONE = new Uint8Array();
  // A synthetic page encoded as ISO-8859-1: `ñ` is the single byte 0xF1.
  const latin1Page = (head: string, text = 'Muñoz'): Uint8Array =>
    Uint8Array.from(`<html><head>${head}</head><body>${text}</body></html>`, (c) =>
      c.charCodeAt(0),
    );
  const decoded = (contentType: string | null, bytes: Uint8Array): string =>
    new TextDecoder(charsetOfBody(contentType, bytes)).decode(bytes);

  it('reads the declared charset (the palena DTE report is ISO-8859-1)', () => {
    expect(charsetOfBody('text/html; charset=ISO-8859-1', NONE)).toBe('ISO-8859-1');
  });

  it('is case/space/quote tolerant', () => {
    expect(charsetOfBody('text/html;  CHARSET="utf-8"', NONE)).toBe('utf-8');
  });

  it('defaults to utf-8 when nothing declares a charset', () => {
    expect(charsetOfBody('text/html', NONE)).toBe('utf-8');
    expect(charsetOfBody(null, NONE)).toBe('utf-8');
    expect(charsetOfBody(undefined, NONE)).toBe('utf-8');
  });

  it('falls back to utf-8 for a label TextDecoder cannot accept', () => {
    expect(charsetOfBody('text/html; charset=not-a-real-charset', NONE)).toBe('utf-8');
    const page = latin1Page('<meta charset="not-a-real-charset">');
    expect(charsetOfBody('text/html', page)).toBe('utf-8');
  });

  it('reads a <meta http-equiv> charset when the header has none (the loa.sii.cl CGIs, GH-224)', () => {
    const page = latin1Page(
      '<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1">',
    );
    expect(decoded('text/html', page)).toContain('Muñoz');
  });

  it('reads a <meta charset> on an untyped body', () => {
    expect(decoded(null, latin1Page("<meta charset='ISO-8859-1'>"))).toContain('Muñoz');
  });

  it('lets the header win over the <meta>', () => {
    const page = latin1Page('<meta charset="utf-8">');
    expect(charsetOfBody('text/html; charset=ISO-8859-1', page)).toBe('ISO-8859-1');
  });

  it('never sniffs a non-HTML body', () => {
    const body = latin1Page('<meta charset="iso-8859-1">');
    expect(charsetOfBody('application/json', body)).toBe('utf-8');
    expect(charsetOfBody('text/x-gwt-rpc', body)).toBe('utf-8');
  });

  it('ignores a <meta> past the first 1024 bytes, like the HTML prescan', () => {
    const page = latin1Page(`${' '.repeat(1100)}<meta charset="iso-8859-1">`);
    expect(charsetOfBody('text/html', page)).toBe('utf-8');
  });
});

describe('loginStubTarget (the JS-only login wall, GH-139)', () => {
  it('returns the login URL from the observed Mi SII stub', () => {
    expect(loginStubTarget(MI_SII_LOGIN_STUB)).toBe(
      'https://zeusr.sii.cl//AUT2000/InicioAutenticacion/IngresoRutClave.html?https://misiir.sii.cl/cgi_misii/siihome.cgi',
    );
  });

  it('accepts the other plain navigation spellings, still only to the login host', () => {
    for (const nav of [
      'window.location.href = "https://zeusr.sii.cl/AUT2000/x.html"',
      "location = 'https://zeusr.sii.cl/AUT2000/x.html';",
      "location.assign('https://zeusr.sii.cl/AUT2000/x.html')",
    ]) {
      expect(loginStubTarget(`<html><head><script>${nav}</script></head></html>`)).toBe(
        'https://zeusr.sii.cl/AUT2000/x.html',
      );
    }
  });

  it('ignores a navigation that leaves for any other host (the login success page does)', () => {
    expect(
      loginStubTarget(
        "<script>location.replace('https://misiir.sii.cl/cgi_misii/siihome.cgi')</script>",
      ),
    ).toBeNull();
  });

  it('never matches a page with content besides the navigation (a live page linking to zeusr)', () => {
    const live =
      "<html><head><script>function salir(){ location.replace('https://zeusr.sii.cl/cgi_AUT2000/autTermino.cgi'); }</script>" +
      '</head><body><h1>Mi SII</h1></body></html>';
    expect(loginStubTarget(live)).toBeNull();
    expect(
      loginStubTarget(
        "<script>var DatosCntrNow = {};\nlocation.replace('https://zeusr.sii.cl/AUT2000/x.html');</script>",
      ),
    ).toBeNull();
    expect(loginStubTarget('')).toBeNull();
    expect(loginStubTarget("<script>location.replace('not a url')</script>")).toBeNull();
  });
});
