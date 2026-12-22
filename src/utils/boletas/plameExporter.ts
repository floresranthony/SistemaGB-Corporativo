import Decimal from "decimal.js";
import JSZip from "jszip";
import { normalizarCodigo4, sanitizarNombreCarpeta } from "./constants";
import type { LineaConceptoBoleta, SnapshotBoletaR08 } from "./types";

export interface OpcionesExportacionPlame {
  /** Si true envía 0|0| en sobretiempo; si false envía vacío || */
  sobretiempoComoCero: boolean;
  /** Si true incluye 0605 aunque esté en 0.00; si false solo cuando > 0 */
  incluir0605EnCero: boolean;
  /** Incluir 0803 Vida Ley en .rem */
  incluir0803VidaLey: boolean;
  /** Incluir 0805 SCTR Pensiones en .rem */
  incluir0805SctrPension: boolean;
  /** Incluir 0810 SCTR Salud en .rem */
  incluir0810SctrSalud: boolean;
  /** Incluir trabajadores con 0 horas ordinarias (ej. vacaciones todo el mes) en .jor */
  incluirCeroHorasEnJor: boolean;
}

export const DEFAULT_OPCIONES_PLAME: OpcionesExportacionPlame = {
  sobretiempoComoCero: false,
  incluir0605EnCero: false,
  incluir0803VidaLey: false,
  incluir0805SctrPension: false,
  incluir0810SctrSalud: false,
  incluirCeroHorasEnJor: true,
};

/**
 * Códigos que PDT PLAME autocalcula a partir de T-Registro y la base afecta.
 * Importarlos en .rem suele generar rechazo del PDT ("Concepto calculado por el sistema").
 */
export const CODIGOS_AUTOCALCULADOS_PLAME = new Set([
  "0601", // Comisión AFP
  "0606", // Prima AFP
  "0607", // ONP DL 19990
  "0608", // Aporte obligatorio AFP
  "0804", // EsSalud Regular 9%
]);

export interface ArchivoTextoPlame {
  nombre: string;
  extension: "jor" | "snl" | "rem";
  contenido: string;
  cantidadLineas: number;
}

export interface ResultadoPlameEmpresa {
  empresaId: number;
  ruc: string;
  razonSocial: string;
  anio: number;
  mes: number;
  yyyymm: string;
  cantidadTrabajadores: number;
  jor: ArchivoTextoPlame;
  snl: ArchivoTextoPlame;
  rem: ArchivoTextoPlame;
  totalesControl: {
    ingresosAfectos: number;
    ingresosNoAfectos: number;
    descuentos: number;
    quintaCategoria: number;
    aportesEmpleadorIncluidos: number;
  };
  codigosPropios10xx: string[];
  alertas: string[];
}

const CRLF = "\r\n";

function fmtMontoPlame(n: number): string {
  return new Decimal(n || 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function esLineaIncluidaEnRem(
  linea: LineaConceptoBoleta,
  opciones: OpcionesExportacionPlame
): boolean {
  const cod = normalizarCodigo4(linea.codigo);
  const monto = Number(linea.importe || 0);

  if (CODIGOS_AUTOCALCULADOS_PLAME.has(cod)) {
    return false;
  }

  if (cod === "0605") {
    return monto > 0 || opciones.incluir0605EnCero;
  }

  if (cod === "0803") {
    return opciones.incluir0803VidaLey && monto > 0;
  }
  if (cod === "0805") {
    return opciones.incluir0805SctrPension && monto > 0;
  }
  if (cod === "0810") {
    return opciones.incluir0810SctrSalud && monto > 0;
  }

  // Excluir cualquier otro código de aporte empleador no habilitado explícitamente
  if (linea.seccion === "APORTE_EMPLEADOR") {
    return false;
  }

  // Ingresos y descuentos regulares + liquidaciones (0114, 0313, 0407, 0904, 10xx, 0701, 0703, 0706)
  return monto > 0;
}

export function generarArchivosPlamePorEmpresa(
  snapshots: SnapshotBoletaR08[],
  opciones: OpcionesExportacionPlame = DEFAULT_OPCIONES_PLAME
): ResultadoPlameEmpresa[] {
  // Agrupar snapshots por (empresa.ruc + periodo)
  const porEmpresa = new Map<string, SnapshotBoletaR08[]>();
  for (const snap of snapshots) {
    const key = `${snap.empresa.ruc}|${snap.periodo_anio}|${snap.periodo_mes}`;
    const list = porEmpresa.get(key) || [];
    list.push(snap);
    porEmpresa.set(key, list);
  }

  const resultados: ResultadoPlameEmpresa[] = [];

  for (const group of porEmpresa.values()) {
    if (group.length === 0) continue;
    const ref = group[0];
    const ruc = String(ref.empresa.ruc).replace(/\D/g, "");
    const yyyymm = `${ref.periodo_anio}${String(ref.periodo_mes).padStart(2, "0")}`;
    const diasMes = new Date(ref.periodo_anio, ref.periodo_mes, 0).getDate();
    const prefijoNombre = `0601${yyyymm}${ruc}`;

    // Ordenar establemente por tipo doc y número de documento
    const ordenados = [...group].sort((a, b) => {
      const c = a.trabajador.codigo_documento_sunat.localeCompare(
        b.trabajador.codigo_documento_sunat
      );
      if (c !== 0) return c;
      return a.trabajador.numero_documento.localeCompare(
        b.trabajador.numero_documento
      );
    });

    const jorLines: string[] = [];
    const snlLines: string[] = [];
    const remLines: string[] = [];
    const alertas: string[] = [];
    const codigos10xxSet = new Set<string>();
    const docsVistos = new Set<string>();

    let sumIngAfectos = new Decimal(0);
    let sumIngNoAfectos = new Decimal(0);
    let sumDescuentos = new Decimal(0);
    let sumQuinta = new Decimal(0);
    let sumAportesEmp = new Decimal(0);

    for (const snap of ordenados) {
      const tipoDoc = String(snap.trabajador.codigo_documento_sunat || "01")
        .trim()
        .padStart(2, "0");
      const numDoc = String(snap.trabajador.numero_documento || "").trim();
      const docKey = `${tipoDoc}|${numDoc}`;

      if (!numDoc) {
        alertas.push(
          `Trabajador "${snap.trabajador.nombre_completo}" omitido por no tener número de documento.`
        );
        continue;
      }

      if (docsVistos.has(docKey)) {
        alertas.push(
          `Documento duplicado detectado en la misma empresa (${tipoDoc} ${numDoc}): se omitió el registro repetido para evitar rechazo del PLAME.`
        );
        continue;
      }
      docsVistos.add(docKey);

      if (snap.totales.neto_boleta < 0) {
        alertas.push(
          `Trabajador ${numDoc} (${snap.trabajador.nombre_completo}) tiene neto negativo (S/ ${snap.totales.neto_boleta.toFixed(2)}). Revise antes de declarar.`
        );
      }

      // 1. Archivo .jor -> TipoDoc|NumDoc|HorasOrd|MinOrd|HorasSob|MinSob|
      const horasOrd = Math.max(0, Math.round(snap.asistencia.jornada_horas || 0));
      const minOrd = Math.max(0, Math.min(59, Math.round(snap.asistencia.jornada_minutos || 0)));
      if (horasOrd > 0 || minOrd > 0 || opciones.incluirCeroHorasEnJor) {
        const sobH = opciones.sobretiempoComoCero ? "0" : "";
        const sobM = opciones.sobretiempoComoCero ? "0" : "";
        jorLines.push(`${tipoDoc}|${numDoc}|${horasOrd}|${minOrd}|${sobH}|${sobM}|`);
      }

      // 2. Archivo .snl -> TipoDoc|NumDoc|TipoSusp|CantidadDias|
      const suspAgrupadas = new Map<string, number>();
      let totalDiasSusp = 0;
      for (const s of snap.asistencia.suspensiones || []) {
        const codSusp = String(s.tipo || "").trim().padStart(2, "0");
        const dias = Math.round(Number(s.dias || 0));
        if (!codSusp || dias <= 0) continue;
        suspAgrupadas.set(codSusp, (suspAgrupadas.get(codSusp) || 0) + dias);
        totalDiasSusp += dias;
      }
      if (totalDiasSusp > diasMes) {
        alertas.push(
          `Trabajador ${numDoc} suma ${totalDiasSusp} días de suspensión (supera los ${diasMes} días del mes). PLAME observará este registro en .snl.`
        );
      }
      const suspEntries = Array.from(suspAgrupadas.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      );
      for (const [codSusp, dias] of suspEntries) {
        snlLines.push(`${tipoDoc}|${numDoc}|${codSusp}|${dias}|`);
      }

      // 3. Archivo .rem -> TipoDoc|NumDoc|CodConcepto|MontoDevengado|MontoPagado|
      // Consolidar por código para garantizar cero duplicados (TipoDoc, NumDoc, CodConcepto)
      const remPorCodigo = new Map<
        string,
        { monto: Decimal; seccion: LineaConceptoBoleta["seccion"]; afecto: boolean }
      >();

      for (const linea of snap.lineas || []) {
        if (!esLineaIncluidaEnRem(linea, opciones)) continue;
        const cod = normalizarCodigo4(linea.codigo);
        const val = new Decimal(linea.importe || 0);
        const prev = remPorCodigo.get(cod);
        if (prev) {
          prev.monto = prev.monto.plus(val);
        } else {
          remPorCodigo.set(cod, {
            monto: val,
            seccion: linea.seccion,
            afecto: Boolean(linea.afecto_essalud),
          });
        }
      }

      const remEntries = Array.from(remPorCodigo.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      );
      for (const [cod, info] of remEntries) {
        const montoRound = info.monto.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        if (montoRound.lt(0)) {
          alertas.push(
            `Trabajador ${numDoc} tiene importe negativo en código ${cod} (${montoRound.toFixed(2)}). Omitido de .rem.`
          );
          continue;
        }
        const montoStr = fmtMontoPlame(montoRound.toNumber());
        remLines.push(`${tipoDoc}|${numDoc}|${cod}|${montoStr}|${montoStr}|`);

        if (cod.startsWith("10")) codigos10xxSet.add(cod);
        if (info.seccion === "INGRESO") {
          if (info.afecto) sumIngAfectos = sumIngAfectos.plus(montoRound);
          else sumIngNoAfectos = sumIngNoAfectos.plus(montoRound);
        } else if (info.seccion === "DESCUENTO") {
          sumDescuentos = sumDescuentos.plus(montoRound);
        } else if (cod === "0605") {
          sumQuinta = sumQuinta.plus(montoRound);
        } else if (info.seccion === "APORTE_EMPLEADOR") {
          sumAportesEmp = sumAportesEmp.plus(montoRound);
        }
      }
    }

    resultados.push({
      empresaId: ref.empresa.id,
      ruc,
      razonSocial: ref.empresa.razon_social,
      anio: ref.periodo_anio,
      mes: ref.periodo_mes,
      yyyymm,
      cantidadTrabajadores: docsVistos.size,
      jor: {
        nombre: `${prefijoNombre}.jor`,
        extension: "jor",
        contenido: jorLines.join(CRLF),
        cantidadLineas: jorLines.length,
      },
      snl: {
        nombre: `${prefijoNombre}.snl`,
        extension: "snl",
        contenido: snlLines.join(CRLF),
        cantidadLineas: snlLines.length,
      },
      rem: {
        nombre: `${prefijoNombre}.rem`,
        extension: "rem",
        contenido: remLines.join(CRLF),
        cantidadLineas: remLines.length,
      },
      totalesControl: {
        ingresosAfectos: sumIngAfectos.toDecimalPlaces(2).toNumber(),
        ingresosNoAfectos: sumIngNoAfectos.toDecimalPlaces(2).toNumber(),
        descuentos: sumDescuentos.toDecimalPlaces(2).toNumber(),
        quintaCategoria: sumQuinta.toDecimalPlaces(2).toNumber(),
        aportesEmpleadorIncluidos: sumAportesEmp.toDecimalPlaces(2).toNumber(),
      },
      codigosPropios10xx: Array.from(codigos10xxSet).sort(),
      alertas,
    });
  }

  return resultados.sort((a, b) => a.razonSocial.localeCompare(b.razonSocial));
}

export async function generarZipPlame(
  resultados: ResultadoPlameEmpresa[]
): Promise<Blob> {
  const zip = new JSZip();

  for (const emp of resultados) {
    const carpeta = `${emp.ruc}_${sanitizarNombreCarpeta(emp.razonSocial)}`;
    zip.file(`${carpeta}/${emp.jor.nombre}`, emp.jor.contenido);
    if (emp.snl.cantidadLineas > 0) {
      zip.file(`${carpeta}/${emp.snl.nombre}`, emp.snl.contenido);
    }
    zip.file(`${carpeta}/${emp.rem.nombre}`, emp.rem.contenido);
  }

  return zip.generateAsync({ type: "blob" });
}

export function descargarArchivoTextoPlame(archivo: ArchivoTextoPlame): void {
  const blob = new Blob([archivo.contenido], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = archivo.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
