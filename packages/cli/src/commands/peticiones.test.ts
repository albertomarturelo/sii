import { describe, it, expect } from 'vitest';
import { HOSTS, NotAuthenticatedError, testing, type Runtime } from '@albertomarturelo/sii-core';
import { MATERIAS_OK, PETICIONES_OK, datos, run, runJson, seed } from '../test-helpers.js';

describe('sii peticiones command (fake runtime, no SII)', () => {
  // restore() backs withSession; it scripts the GWT-RPC facade's requestText.
  function makeRuntime(requestText: (url: string) => string): Runtime {
    return {
      clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
      audit: new testing.RecordingAuditSink(),
      store: new testing.InMemoryKeyValueStore(),
      portal: new testing.FakePortalDriver({
        loginSession: { landingUrl: HOSTS.miSii, evaluate: datos, storageState: { cookies: [] } },
        restoreSession: {
          landingUrl: HOSTS.miSii,
          evaluate: datos,
          requestText: (url) => requestText(url),
          cookies: { TOKEN: 't' },
        },
      }),
    };
  }
  const okRuntime = (): Runtime =>
    makeRuntime((url) => (url.endsWith('/peticion') ? PETICIONES_OK : ''));

  it('peticiones list (--human) prints numbers, estados and the SII note', async () => {
    const rt = okRuntime();
    await seed(rt);
    const out = await run(rt, 'peticiones', 'list', '--human');
    expect(out).toContain('#900123');
    expect(out).toContain('Folio SII: 77312345678');
    expect(out).toContain('Materia sintética de prueba');
    expect(out).toContain('Peticion en espera de Antecedentes'); // estado actual
    expect(out).toContain('Falta adjuntar documento sintético.'); // SII note surfaced
  });

  it('peticiones list emits JSON by default (pipeable)', async () => {
    const rt = okRuntime();
    await seed(rt);
    const json = await runJson(rt, 'peticiones', 'list');
    expect(json.peticiones).toHaveLength(1);
    expect(json.peticiones[0].numero).toBe(900123);
    expect(json.peticiones[0].folio).toBe('77312345678');
    expect(json.peticiones[0].estadoActual).toBe('Peticion en espera de Antecedentes');
  });

  it('peticiones materias emits código + glosa as JSON, and a readable list with --human', async () => {
    const rt = makeRuntime((url) => (url.endsWith('/materia') ? MATERIAS_OK : ''));
    await seed(rt);
    expect(await runJson(rt, 'peticiones', 'materias')).toEqual({
      materias: [
        { codigo: 901, glosa: 'Materia sintética A' },
        { codigo: 902, glosa: 'Materia sintética B: con detalle' },
      ],
    });
    expect(await run(rt, 'peticiones', 'materias', '--human')).toContain(
      ' 902  Materia sintética B: con detalle',
    );
  });

  it('requires a session (NotAuthenticated → exit 2)', async () => {
    const rt = okRuntime(); // no login
    await expect(run(rt, 'peticiones', 'list')).rejects.toBeInstanceOf(NotAuthenticatedError);
  });
});
