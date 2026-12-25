import { describe, expect, it } from 'vitest';
import { SessionExpiredError, testing, type Runtime } from '@albertomarturelo/sii-core';
import { connect, datos, toolText } from '../test-helpers.js';

// A synthetic crepInternet listing (no SII, no PII) for 11.111.111-1: serie 100000000001, vigente,
// emitida 05/03/2024, usuaria 22.222.222-2, solicitante 44.444.444-4. A literal because the encoder
// is core-test-internal (`encodeOk7`).
const LISTADO =
  '//OK[0,0,0,0,0,0,0,"BUxWO",11,0,0,0,0,19,0,0,0,0,0,0,0,0,0,7,0,0,0,18,17,13,0,0,0,0,0,0,0,0,"Cpisc",11,0,0,0,0,16,0,0,0,0,0,0,0,0,0,6,0,0,0,15,14,13,12,"BUxWO",11,"Cpisc",11,0,"qYrH",11,0,0,1,10,0,0,0,0,0,9,0,0,0,0,0,0,8,7,6,0,0,5,0,0,0,0,0,0,4,1,3,0,0,0,2,1,["cl.sii.sdi.ctr.crep.to.ResponseTo/1","cl.sii.sdi.ctr.crep.to.enums.CodErrorEnum/1","java.util.ArrayList/1","cl.sii.sdi.ctr.crep.to.CedulaPapelTo/1","1","4","2","cl.sii.sdi.ctr.crep.to.enums.EstadoCedulaPapelEnum/1","05/03/2024","cl.sii.sdi.ctr.crep.to.enums.OrigenEnum/1","java.lang.Long/1","100000000001","cl.sii.sdi.ctr.crep.to.ContribuyenteTo/1","FICTICIO","AJENO","SOLICITANTE","Uno","SINTETICA","Usuaria"],0,7]';

const runtime = (): Runtime => ({
  clock: new testing.FixedClock(new Date('2026-12-24T12:00:00Z')),
  audit: new testing.RecordingAuditSink(),
  store: new testing.InMemoryKeyValueStore(),
  files: new testing.InMemoryFileSink(),
  portal: new testing.FakePortalDriver({
    restoreSession: {
      requestText: () => {
        throw new SessionExpiredError();
      },
    },
  }),
});

describe('erut tools (in-memory client, fake runtime, no SII)', () => {
  it('declare the personal data, and offer neither a RUT nor a way to open the file', async () => {
    const client = await connect(runtime());
    const tools = (await client.listTools()).tools.filter((t) => t.name.startsWith('erut_'));
    expect(tools.map((t) => t.name).sort()).toEqual(['erut_list', 'erut_pdf']);
    expect(tools.find((t) => t.name === 'erut_list')!.description).toContain('datos personales');
    const pdf = tools.find((t) => t.name === 'erut_pdf')!;
    expect(pdf.description).toContain('nunca su contenido');
    expect(Object.keys(pdf.inputSchema.properties ?? {}).sort()).toEqual(['directorio', 'serie']);
  });

  it('erut_list returns who may use the cédula, never the solicitante, and audits neither', async () => {
    const audit = new testing.RecordingAuditSink();
    const rt: Runtime = {
      ...runtime(),
      audit,
      portal: new testing.FakePortalDriver({
        restoreSession: {
          datos,
          requestText: (url, opts) => {
            if (!url.includes('/crepInternet/')) return undefined as unknown as string;
            if (opts?.method !== 'GET') return LISTADO;
            return url.endsWith('crep.nocache.js')
              ? "x='EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE'"
              : "function A(){B.call(this,c(),'facade','55555555555555555555555555555555',d)}" +
                  "a1='cl.sii.sdi.ctr.crep.to.RepresentanteSociedadTo/1';a2='java.lang.Long/2';" +
                  "a3='java.lang.String/3';";
          },
        },
      }),
    };
    const client = await connect(rt);
    await testing.seedSession(rt);
    const text = toolText(await client.callTool({ name: 'erut_list', arguments: {} }));
    expect(JSON.parse(text)).toMatchObject({
      rut: '11111111-1',
      cedulas: [{ usuarioNombre: 'Usuaria SINTETICA Uno', usuarioRut: '22222222-2' }],
    });
    expect(text).not.toMatch(/SOLICITANTE|AJENO|44444444/);
    expect(JSON.stringify(audit.entries)).not.toMatch(/Usuaria|22222222/);
  });

  it.each(['erut_list', 'erut_pdf'])('%s reports a dead session by its kind', async (name) => {
    const rt = runtime();
    const client = await connect(rt);
    await testing.seedSession(rt);
    const res = await client.callTool({ name, arguments: {} });
    expect(JSON.parse(toolText(res))).toMatchObject({ type: 'session_expired' });
  });
});
