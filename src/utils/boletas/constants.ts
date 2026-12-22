import type { SeccionBoleta } from "./types";

export const MESES_ES = [
  "ENERO",
  "FEBRERO",
  "MARZO",
  "ABRIL",
  "MAYO",
  "JUNIO",
  "JULIO",
  "AGOSTO",
  "SETIEMBRE",
  "OCTUBRE",
  "NOVIEMBRE",
  "DICIEMBRE",
] as const;

export const MESES_ALIASES: Record<string, number> = {
  ENERO: 1,
  ENE: 1,
  FEBRERO: 2,
  FEB: 2,
  MARZO: 3,
  MAR: 3,
  ABRIL: 4,
  ABR: 4,
  MAYO: 5,
  MAY: 5,
  JUNIO: 6,
  JUN: 6,
  JULIO: 7,
  JUL: 7,
  AGOSTO: 8,
  AGO: 8,
  SETIEMBRE: 9,
  SEPTIEMBRE: 9,
  SET: 9,
  SEP: 9,
  OCTUBRE: 10,
  OCT: 10,
  NOVIEMBRE: 11,
  NOV: 11,
  DICIEMBRE: 12,
  DIC: 12,
};

export const DEFAULT_CATALOGO_CONCEPTOS: Record<
  string,
  { nombre: string; seccion: SeccionBoleta; afecto_essalud: boolean }
> = {
  "0105": {
    nombre: "TRABAJO EN SOBRETIEMPO (HORAS EXTRAS) 25%",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0106": {
    nombre: "TRABAJO EN SOBRETIEMPO (HORAS EXTRAS) 35%",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0107": {
    nombre: "TRABAJO EN DÍA FERIADO O DÍA DE DESCANSO",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0114": {
    nombre: "VACACIONES TRUNCAS",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0118": {
    nombre: "REMUNERACIÓN VACACIONAL",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0121": {
    nombre: "REMUNERACIÓN O JORNAL BÁSICO",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0201": {
    nombre: "ASIGNACIÓN FAMILIAR",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0313": {
    nombre: "BONIF. EXTRAORD. PROPORC. LEY 29351 y 30334",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "0407": {
    nombre: "GRATIFIC. PROPORCIONAL - LEY 29351 Y 30334",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "0904": {
    nombre: "COMPENSACIÓN TIEMPO DE SERVICIOS",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "0909": {
    nombre: "MOV SUPEDIT A ASIST CUBRE TRASLADO",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "0914": {
    nombre: "REFRIGERIO QUE NO ES ALIMENTACIÓN PRINCIPAL",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "0915": {
    nombre: "SUBSIDIOS POR MATERNIDAD",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "0916": {
    nombre: "SUBSIDIOS DE INCAPACIDAD POR ENFERMEDAD",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "1001": {
    nombre: "REINTEGRO REMUNERATIVO",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "1002": {
    nombre: "BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA",
    seccion: "INGRESO",
    afecto_essalud: false,
  },
  "1004": {
    nombre: "BONIFICACIÓN NOCTURNA",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "1005": {
    nombre: "SERVICIO ESPECIAL REMUNERATIVO",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "1006": {
    nombre: "SERVICIO ESPECIAL / BONIFICACIÓN",
    seccion: "INGRESO",
    afecto_essalud: true,
  },
  "0701": {
    nombre: "ADELANTO",
    seccion: "DESCUENTO",
    afecto_essalud: false,
  },
  "0703": {
    nombre: "DESCUENTO AUTORIZADO U ORDENADO POR MANDATO JUDICIAL",
    seccion: "DESCUENTO",
    afecto_essalud: false,
  },
  "0706": {
    nombre: "OTROS DESCUENTOS NO DEDUCIBLES DE LA BASE IMPONIBLE",
    seccion: "DESCUENTO",
    afecto_essalud: false,
  },
  "0601": {
    nombre: "COMISIÓN AFP PORCENTUAL",
    seccion: "APORTE_TRABAJADOR",
    afecto_essalud: false,
  },
  "0605": {
    nombre: "RENTA QUINTA CATEGORÍA RETENCIONES",
    seccion: "APORTE_TRABAJADOR",
    afecto_essalud: false,
  },
  "0606": {
    nombre: "PRIMA DE SEGURO AFP",
    seccion: "APORTE_TRABAJADOR",
    afecto_essalud: false,
  },
  "0607": {
    nombre: "SISTEMA NAC. DE PENSIONES DL 19990",
    seccion: "APORTE_TRABAJADOR",
    afecto_essalud: false,
  },
  "0608": {
    nombre: "SPP - APORTACIÓN OBLIGATORIA",
    seccion: "APORTE_TRABAJADOR",
    afecto_essalud: false,
  },
  "0803": {
    nombre: "PÓLIZA DE SEGURO - D. LEG. 688",
    seccion: "APORTE_EMPLEADOR",
    afecto_essalud: false,
  },
  "0804": {
    nombre: "ESSALUD(REGULAR CBSSP AGRAR/AC)TRAB",
    seccion: "APORTE_EMPLEADOR",
    afecto_essalud: false,
  },
  "0805": {
    nombre: "SCTR PENSIONES",
    seccion: "APORTE_EMPLEADOR",
    afecto_essalud: false,
  },
  "0810": {
    nombre: "EPS - SEGURO COMPLEMENTARIO DE TRAB",
    seccion: "APORTE_EMPLEADOR",
    afecto_essalud: false,
  },
};

export const DEFAULT_CATALOGO_SUSPENSIONES: Record<
  string,
  { nombre: string; categoria: string }
> = {
  "01": { nombre: "S.P. SANCIÓN DISCIPLINARIA", categoria: "SANCION" },
  "05": {
    nombre: "S.P. PERMISO O LICENCIA SIN GOCE DE HABER",
    categoria: "SIN_GOCE",
  },
  "07": { nombre: "S.P. FALTA NO JUSTIFICADA", categoria: "FALTA" },
  "20": {
    nombre: "S.I. ENFERMEDAD O ACCIDENTE (PRIMEROS 20 DÍAS)",
    categoria: "DESCANSO_MEDICO",
  },
  "21": {
    nombre: "S.I. INCAPACIDAD TEMPORAL (SUBSIDIADO)",
    categoria: "SUBSIDIO",
  },
  "22": {
    nombre: "S.I. MATERNIDAD - PRE Y POST NATAL (SUBSIDIADO)",
    categoria: "SUBSIDIO",
  },
  "23": { nombre: "S.I. DESCANSO VACACIONAL", categoria: "VACACIONES" },
  "26": { nombre: "S.I. LICENCIA CON GOCE DE HABER", categoria: "CON_GOCE" },
  "28": {
    nombre: "S.I. DÍAS COMPENSADOS POR PATERNIDAD",
    categoria: "CON_GOCE",
  },
  "32": {
    nombre: "S.I. LICENCIA POR FALLECIMIENTO DE FAMILIAR",
    categoria: "CON_GOCE",
  },
};

export const REFERENCIA_SEGUROS_HISTORICOS: Record<
  string,
  { vida_ley_0803: number; sctr_pension_0805: number; sctr_salud_0810: number }
> = {
  "20545781485": {
    vida_ley_0803: 3.75,
    sctr_pension_0805: 6.18,
    sctr_salud_0810: 7.34,
  },
  "20545781728": {
    vida_ley_0803: 3.72,
    sctr_pension_0805: 6.49,
    sctr_salud_0810: 7.93,
  },
  "20545817935": {
    vida_ley_0803: 4.83,
    sctr_pension_0805: 7.74,
    sctr_salud_0810: 9.46,
  },
};

export const RUCS_V1_PERMITIDOS = new Set([
  "20545781485", // Grupo Bax S.A.C.
  "20545781728", // Bax S.A.C.
  "20545817935", // Office Mac S.A.C.
]);

export function normalizarTexto(valor: string | null | undefined): string {
  if (!valor) return "";
  return String(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

export function normalizarCodigo4(codigo: string | number): string {
  return String(codigo).trim().padStart(4, "0");
}

export function construirNombreArchivoPlame(params: {
  ruc: string;
  anio: number;
  mes: number;
  codigoDocumentoSunat: string;
  numeroDocumento: string;
  version?: number;
  esVigente?: boolean;
}): string {
  const ruc = String(params.ruc).replace(/\D/g, "");
  const yyyymm = `${params.anio}${String(params.mes).padStart(2, "0")}`;
  const codDoc = String(params.codigoDocumentoSunat || "01")
    .trim()
    .padStart(2, "0");
  const numDoc = String(params.numeroDocumento).trim();
  const sufijoVersion =
    params.esVigente === false && params.version && params.version > 0
      ? `_v${params.version}`
      : "";
  return `${ruc}_${yyyymm}_${codDoc}_${numDoc}_r08${sufijoVersion}.pdf`;
}

export function sanitizarNombreCarpeta(nombre: string): string {
  return normalizarTexto(nombre)
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function diasEnMes(anio: number, mes: number): number {
  return new Date(anio, mes, 0).getDate();
}

export function formatIsoDate(anio: number, mes: number, dia: number): string {
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

export function formatFechaDDMMYYYY(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const m = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(isoDate);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function hashStringSimple(input: string): string {
  // FNV-1a 64-bit deterministic hash (pure JS, sync, works in Node & Browser)
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (
    (h2 >>> 0).toString(16).padStart(8, "0") +
    (h1 >>> 0).toString(16).padStart(8, "0")
  );
}
