// Shared fixture for the per-tool MCP suites: an in-memory MCP client wired to
// buildServer, a fake runtime builder, and result-narrowing helpers. Fakes only —
// no SII.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { HOSTS, testing, type Runtime } from '@albertomarturelo/sii-core';
import { buildServer } from './server.js';

// Synthetic, Mod-11-valid RUT (CONVENTIONS): 11.111.111-1.
export const datos = (): unknown => ({
  contribuyente: { rut: 11111111, dv: '1', nombres: 'Juan', apellidoPaterno: 'Pérez' },
});

/** SISPAD's `allMateriasExternas` answer with two synthetic materias (901, 902), from
 *  `gwt-encode.ts`'s `encodeMateriasOk`. */
export const MATERIAS_OK =
  '//OK[0,0,0,0,5,0,5902,3,902,3,0,0,0,0,0,0,0,2,0,0,0,0,4,0,5901,3,901,3,0,0,0,0,0,0,0,2,2,1,["[Lcl.sii.sdi.difsj.sispad.to.MateriaTo;/1","cl.sii.sdi.difsj.sispad.to.MateriaTo/1","java.lang.Integer/1","Materia sintética A","Materia sintética B: con detalle"],0,5]';

// A synthetic //OK peticionesUsuario response (no SII, no PII), built by the core GWT encoder:
// petition #900123 (folio 77312345678, latest estado id 4500001), materia « Materia sintética de
// prueba », two estados (the latest « Peticion en espera de Antecedentes », with a note). A
// literal because the encoder is core-test-internal.
export const PETICIONES_OK =
  '//OK[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,900123,3,0,0,0,0,0,12,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,11,0,0,0,0,0,0,0,0,0,0,10,0,0,0,0,0,0,0,0,0,0,0,0,0,9,8,0,0,0,1770724800000,6,0,0,0,0,0,0,0,5,0,0,0,0,0,0,0,0,0,7,0,0,0,0,1769947200000,6,0,0,0,0,0,0,0,5,2,4,0,0,0,0,0,0,0,0,4500001,3,0,0,0,0,0,0,0,0,0,0,0,0,2,1,1,["[Lcl.sii.sdi.difsj.sispad.to.PeticionTo;/1","cl.sii.sdi.difsj.sispad.to.PeticionTo/1","java.lang.Integer/1","java.util.ArrayList/1","cl.sii.sdi.difsj.sispad.to.EstadoPeticionTo/1","java.sql.Timestamp/1","Petición Recepcionada por el SII","Falta adjuntar documento sintético.","Peticion en espera de Antecedentes","cl.sii.sdi.difsj.sispad.to.MateriaTo/1","Materia sintética de prueba","77312345678"],0,5]';

// A synthetic `findDeclaracionesByFolio` answer (ADR-039): folio 9000000002, Vigente, código 315
// « 20/02/2026 », 538/537/77/91, it corrects folio 9000000001; plus an identity código carrying
// PII-MARKER-XYZ, the RUT and an IP that the reader must never surface. A literal because the
// encoder is core-test-internal (`encodeOk7`).
export const PRESENTADA_OK =
  '//OK[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"IYcRoC",6,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,"A",0,5,0,0,0,0,0,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,2,1,1,["[Lcl.sii.sdi.dim.rfi.to.FormularioInterno;/1","cl.sii.sdi.dim.rfi.to.FormularioInterno/1","cl.sii.sdi.dim.rfi.to.DeclaracionCnEstados/1","<FormularioRfi><Formulario><RutRol>20000042</RutRol><RutDv>0</RutDv><Formulario>29</Formulario><Folio>9000000002</Folio><Periodo>2026-01-01T00:00:00-03:00</Periodo><Monto>12345</Monto><ListaCodigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"C\\"><Codigo>01</Codigo><Valor>PII-MARKER-XYZ</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"R\\"><Codigo>03</Codigo><Valor>20000042</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"N\\"><Codigo>07</Codigo><Valor>9000000002</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"F\\"><Codigo>315</Codigo><Valor>20022026</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"M\\"><Codigo>538</Codigo><Valor>31000</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"M\\"><Codigo>537</Codigo><Valor>18655</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"M\\"><Codigo>77</Codigo><Valor>300</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\" tipo=\\"M\\"><Codigo>91</Codigo><Valor>12345</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\"><Codigo>9902</Codigo><Valor>9000000001</Valor></Codigos><Codigos Secuencia=\\"1\\" nro=\\"1\\" orden=\\"0\\"><Codigo>9920</Codigo><Valor>192.0.2.1</Valor></Codigos></ListaCodigos></Formulario></FormularioRfi>","Vigente","java.lang.Long/1"],0,7]';

/** `requestText` for rfiInternet: a synthetic permutation, then `answer` for the POST. */
export const rfiText =
  (answer: string) =>
  (url: string, opts?: { method?: string }): string =>
    opts?.method === 'GET'
      ? url.endsWith('rfi.nocache.js')
        ? "x='DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD'"
        : "function PHc(){Yc.call(this,nge(),'formularioFacade','44444444444444444444444444444444',VDc)}" +
          "a1='java.lang.Long/4227064769';a2='java.lang.Integer/3438268394';"
      : answer;

/** The estado of 2026-01 with a rejected folio and the vigente one the literal above reads. */
export const ESTADO_PRESENTADA = {
  metaData: { errors: null },
  data: [
    {
      estadoDeclaracionId: 70,
      estado: 'Rechazada por pago inconcluso',
      folio: 9000000001,
      declFechaCreacion: '19/02/2026',
      monto: 12345,
      codigo: 1,
    },
    {
      estadoDeclaracionId: 1,
      estado: 'Vigente',
      folio: 9000000002,
      declFechaCreacion: '20/02/2026',
      monto: 12345,
      codigo: 2,
    },
  ],
};

export function makeRuntime(
  driverScript?: ConstructorParameters<typeof testing.FakePortalDriver>[0],
): Runtime {
  const script = driverScript ?? {
    loginSession: { landingUrl: HOSTS.miSii, datos, storageState: { cookies: [] } },
    restoreSession: { landingUrl: HOSTS.miSii, datos },
  };
  return {
    clock: new testing.FixedClock(new Date('2026-06-27T12:00:00Z')),
    audit: new testing.RecordingAuditSink(),
    store: new testing.InMemoryKeyValueStore(),
    portal: new testing.FakePortalDriver(script),
    // The MCP keeps the headed login + the browser surfaces (ADR-027), so it carries the
    // browser engine; the same script backs it, so whichever engine a tool picks is scripted.
    browser: new testing.FakePortalDriver(script),
  };
}

/** Wire a real MCP Client to the server over a linked in-memory transport. */
export async function connect(runtime: Runtime): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await buildServer(runtime).connect(serverTransport);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientTransport);
  return client;
}

// The SDK result `content`/`contents` items are typed unions (text | image | …);
// narrow to the text payload for assertions.
export const toolText = (res: unknown): string =>
  (res as { content?: { text?: string }[] }).content?.[0]?.text ?? '';

export const resourceText = (res: unknown): string =>
  (res as { contents?: { text?: string }[] }).contents?.[0]?.text ?? '';

export const isError = (res: unknown): boolean => (res as { isError?: boolean }).isError === true;

export const propKeys = (schema: unknown): string[] =>
  Object.keys((schema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {});
