// Public API of @albertomarturelo/sii-core. Surfaces (CLI, MCP) import ONLY from here — the task
// layer plus the seam interfaces + the runtime factory (ADR-003). Reaching into
// a sub-module (auth/portal/identity internals) from a surface is forbidden.

// --- tasks: the public operations ---
// NOTE: `consoleLogin` (takes a Clave) is intentionally NOT here — it lives in the
// CLI-only subpath `@albertomarturelo/sii-core/cli`, so the MCP server (which imports this barrel)
// cannot wire a password-taking task (ADR-006).
export { login, logout, authStatus, statusRefresh, whoami } from './tasks/auth.js';
export type {
  AuthIdentity,
  AuthIdentityRefresh,
  AuthLoginResult,
  AuthLogoutResult,
  AuthStatusLocal,
  AuthWhoami,
  AuthWww2Status,
  LoginBlockEntry,
  LoginOptions,
  RegimenTributario,
  AtributoCurado,
  RegimenDeclarado,
  RegimenId,
  WhoamiOptions,
} from './tasks/auth.js';
export { operate, operateSelf, operatingStatus, listOperable } from './tasks/operate.js';
export type { OperateResult, OperableList } from './tasks/operate.js';
export { describeOperating, formatOperableEntry } from './identity/index.js';
export type { OperatingContext, OperableEntry } from './identity/index.js';
export { rcvSummary, rcvList, rcvListAll, RCV_SECCIONES } from './tasks/rcv.js';
export type {
  RcvResumen,
  RcvResumenRow,
  RcvDetalle,
  RcvDetalleDoc,
  RcvDetalleAll,
  RcvDetalleAllDoc,
  RcvSeccion,
  RcvSide,
} from './tasks/rcv.js';
export {
  f22Status,
  f22Overview,
  f22Observaciones,
  f22Historial,
  f22Terceros,
  f22TercerosDetalle,
} from './tasks/f22.js';
export type {
  F22Estado,
  F22Declaraciones,
  F22Overview,
  F22Observaciones,
  F22Historial,
  F22FolioConError,
  MotivoFolioConError,
  F22Terceros,
  F22TercerosDetalle,
  F22Grupos,
  CampoTercero,
  DeclaracionTercero,
  FilaTercero,
  ValorTercero,
  DeclaracionF22,
  CodigoF22,
  EventoF22,
  ObservacionF22,
} from './tasks/f22.js';
export {
  f29Formulario,
  f29Overview,
  f29Pdf,
  f29Presentada,
  f29Status,
  F29_GRUPO_LABELS,
  F29_PDF_TIPOS,
  F29_PDF_TIPO_ARGS,
} from './tasks/f29.js';
export type {
  F29Formulario,
  F29Presentada,
  F29PresentadaArgs,
  FolioF29,
  F29Overview,
  F29OverviewArgs,
  MesF29,
  LineaF29,
  F29Grupo,
  F29Estado,
  F29Propuesta,
  CodigoF29,
  DeclaracionEstadoF29,
  DocumentoF29,
  F29PdfArgs,
  F29PdfResult,
  F29PdfTipo,
  F29PdfTipoArg,
} from './tasks/f29.js';
export { f29SubmitPreview, f29Submit } from './tasks/f29-submit.js';
export type {
  F29SubmitPreview,
  F29SubmitResult,
  F29Desacuerdo,
  F29MotivoDesacuerdo,
} from './tasks/f29-submit.js';
export { bteList, btePdf, bteEmitPreview, bteEmit } from './tasks/bte.js';
export {
  dteAuthorized,
  dteEmpresas,
  dteBorradorList,
  dteBorradorSave,
  dteBorradorDelete,
  dtePreviewPdf,
  dteEmitidos,
  dtePdf,
  TIPOS_DTE,
  MAX_ITEMS,
} from './tasks/dte.js';
export type {
  DteAutorizados,
  DteAutorizado,
  DteBorradorArgs,
  DteBorradorRow,
  DteBorradorSaved,
  DteEmpresa,
  DteItem,
  DtePreviewDoc,
  DteEmitido,
  DteEmitidoDoc,
  DteEmitidosFiltro,
  EstadoEmitido,
  DteSelectAviso,
  DteTotales,
  FormaPago,
  TipoDte,
} from './tasks/dte.js';
export type {
  BteMensual,
  BteBoleta,
  BteTotales,
  BteSide,
  BtePdfArgs,
  BtePdfDoc,
  BteEmitArgs,
  BteEmitResult,
  BteEmitida,
  BtePreview,
  BteRetiene,
  BteLineaEmision,
} from './tasks/bte.js';
export { peticionesList, peticionesMaterias } from './tasks/peticiones.js';
export type {
  EstadoPeticion,
  MateriaPeticion,
  MateriasResult,
  Peticion,
  PeticionesResult,
} from './tasks/peticiones.js';
export { carpetaInstituciones } from './tasks/carpeta.js';
export { bienesRaicesList } from './tasks/bienes-raices.js';
export type { BienesRaicesResult, CuotaContribucion, Predio } from './tasks/bienes-raices.js';
export { erutList, erutPdf } from './tasks/erut.js';
export type {
  CedulaErut,
  ErutListResult,
  ErutPdfArgs,
  ErutPdfDoc,
  EstadoCedula,
  OrigenCedula,
} from './tasks/erut.js';
export { profile } from './tasks/profile.js';
export type {
  Actividad,
  ActividadesEconomicas,
  Direccion,
  ProfileResult,
} from './tasks/profile.js';
export { alertas, FUENTES_ALERTAS } from './tasks/alertas.js';
export type {
  Alerta,
  AlertasArgs,
  AlertasResult,
  EstadoFuente,
  FuenteAlertas,
  FuenteResultado,
  TipoAlerta,
} from './tasks/alertas.js';
export type { CarpetaInstitucion } from './tasks/carpeta.js';

// --- seams: the injectable contract a consumer composes a Runtime from ---
// The Node default adapters + `createNodeRuntime` live in the `./node` subpath
// (ADR-016), so this barrel's static graph stays free of node:* and playwright.
export type {
  AuditEntry,
  AuditSink,
  Clock,
  CredentialLoginOptions,
  InteractiveLoginOptions,
  KeyValueStore,
  PortalDriver,
  PortalSession,
  Runtime,
  SecretStore,
} from './seams/index.js';

// --- shared primitives ---
export { Rut } from './rut/index.js';
export { formatMoney, formatRut, repairMojibake } from './format/index.js';
export { Periodo, Anio } from './periodo/index.js';
export { HOSTS, LOGIN_HOST } from './config/index.js';
export * from './errors/index.js';

// --- testing helpers: in-memory fakes for surface / integration tests ---
export * as testing from './adapters/fake/index.js';
