// `rcv_*` MCP tools — Registro de Compras y Ventas. Thin calls into @albertomarturelo/sii-core tasks
// (ADR-003), read-only. Body-RUT (ADR-005): `rut` selects a represented empresa.
// zod input schemas (ADR-011) — the SDK derives the protocol JSON Schema.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  rcvList,
  rcvListAll,
  rcvSummary,
  RCV_SECCIONES,
  type RcvSeccion,
  type RcvSide,
  type Runtime,
} from '@albertomarturelo/sii-core';
import { toolText } from '../tool-helpers.js';

const sideOf = (venta?: boolean): RcvSide => (venta ? 'VENTA' : 'COMPRA');
// exactOptionalPropertyTypes: only carry `rut` when the override was passed.
const rutOpt = (rut?: string): { rut?: string } => (rut ? { rut } : {});
const seccionOpt = (seccion?: RcvSeccion): { seccion?: RcvSeccion } => (seccion ? { seccion } : {});
const seccionSchema = z
  .enum(RCV_SECCIONES)
  .optional()
  .describe(
    'Sección del Registro de Compras: REGISTRO (por defecto), PENDIENTE (sin acuse aún), ' +
      'NO_INCLUIR o RECLAMADO. Solo COMPRAS; con venta=true se rechaza.',
  );

export function registerRcvTools(server: McpServer, runtime: Runtime): void {
  server.registerTool(
    'rcv_summary',
    {
      title: 'RCV resumen',
      description:
        'Resumen del Registro de Compras y Ventas por tipo de documento, para un período (YYYYMM/YYYY-MM). ' +
        'COMPRAS por defecto; venta=true para VENTAS. En COMPRAS, seccion elige Registro (por defecto), ' +
        'Pendientes, No incluir o Reclamados. Body-RUT: usa rut para una empresa representada.',
      inputSchema: {
        periodo: z.string(),
        venta: z.boolean().optional(),
        seccion: seccionSchema,
        rut: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ periodo, venta, seccion, rut }) =>
      toolText(async () =>
        JSON.stringify(
          await rcvSummary(runtime, {
            periodo,
            side: sideOf(venta),
            ...seccionOpt(seccion),
            ...rutOpt(rut),
          }),
          null,
          2,
        ),
      ),
  );

  server.registerTool(
    'rcv_list',
    {
      title: 'RCV detalle',
      description:
        'Detalle de documentos de un tipo (codigoTipoDoc, ej. "33") del RCV para un período. ' +
        'Es el REGISTRO del SII (todo lo emitido/recibido por cualquier software); para lo ' +
        'emitido vía el Portal MIPYME con su PDF, usa dte_emitidos. ' +
        'COMPRAS por defecto; venta=true para VENTAS. En COMPRAS, seccion elige Registro (por defecto), ' +
        'Pendientes, No incluir o Reclamados. Body-RUT: usa rut para una empresa representada.',
      inputSchema: {
        periodo: z.string(),
        codigoTipoDoc: z.string(),
        venta: z.boolean().optional(),
        seccion: seccionSchema,
        rut: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ periodo, codigoTipoDoc, venta, seccion, rut }) =>
      toolText(async () =>
        JSON.stringify(
          await rcvList(runtime, {
            periodo,
            side: sideOf(venta),
            codigoTipoDoc,
            ...seccionOpt(seccion),
            ...rutOpt(rut),
          }),
          null,
          2,
        ),
      ),
  );

  server.registerTool(
    'rcv_all',
    {
      title: 'RCV detalle — todos los tipos',
      description:
        'Detalle de TODOS los documentos de un período (YYYYMM/YYYY-MM) en una sola consulta: ' +
        'aplana el detalle de cada tipo que reporta el resumen, cada fila con su codigoTipoDoc. ' +
        'COMPRAS por defecto; venta=true para VENTAS. En COMPRAS, seccion elige Registro (por defecto), ' +
        'Pendientes, No incluir o Reclamados. Body-RUT: usa rut para una empresa representada. ' +
        'Si SII rechaza un tipo puntual, incomplete=true y rejectedTypes lista los códigos omitidos (el resto igual vuelve).',
      inputSchema: {
        periodo: z.string(),
        venta: z.boolean().optional(),
        seccion: seccionSchema,
        rut: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ periodo, venta, seccion, rut }) =>
      toolText(async () =>
        JSON.stringify(
          await rcvListAll(runtime, {
            periodo,
            side: sideOf(venta),
            ...seccionOpt(seccion),
            ...rutOpt(rut),
          }),
          null,
          2,
        ),
      ),
  );
}
