import * as XLSX from "xlsx";
import Decimal from "decimal.js";
import { MESES_ALIASES, normalizarTexto } from "./constants";
import type {
  ControlInternoExcel,
  FilaExcelCompact,
  PeriodoSeleccionado,
  ResultadoParseoExcel,
  VariantePlanilla,
} from "./types";

const COLUMNAS_BASE = [
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
  "W",
  "X",
  "Y",
  "Z",
  "AA",
  "AB",
  "AC",
  "AD",
  "AE",
  "AF",
  "AG",
  "AH",
  "AI",
  "AJ",
  "AK",
  "AL",
  "AM",
  "AN",
  "AO",
  "AP",
  "AQ",
  "AR",
  "AS",
] as const;

function getCell(ws: XLSX.WorkSheet, rowIdx0: number, colLetter: string): XLSX.CellObject | undefined {
  const addr = XLSX.utils.encode_cell({
    r: rowIdx0,
    c: XLSX.utils.decode_col(colLetter),
  });
  return ws[addr];
}

function getHeaderNorm(ws: XLSX.WorkSheet, colLetter: string): string {
  const cell = getCell(ws, 2, colLetter); // fila 3 (0-indexed 2)
  if (!cell || cell.v === undefined || cell.v === null) return "";
  return normalizarTexto(String(cell.v));
}

function parseExcelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return null;
  const parsed = XLSX.SSF.parse_date_code(serial);
  if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null;
  return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
}

function parseFechaCelda(cell: XLSX.CellObject | undefined): string | null {
  if (!cell || cell.v === undefined || cell.v === null || cell.v === "") return null;
  if (cell.t === "n" && typeof cell.v === "number") {
    return parseExcelSerialToIso(cell.v);
  }
  if (cell.v instanceof Date && !Number.isNaN(cell.v.getTime())) {
    const y = cell.v.getFullYear();
    const m = String(cell.v.getMonth() + 1).padStart(2, "0");
    const d = String(cell.v.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(cell.v).trim();
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, "0");
    const mm = dmy[2].padStart(2, "0");
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const ymd = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  }
  return s;
}

function parseDocumentoCelda(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  // Si viene como string, conservar exactamente incluyendo ceros iniciales
  if (typeof cell.v === "string") {
    return cell.v.trim();
  }
  // Si viene como texto formateado con ceros (w), preferir w si solo tiene dígitos/letras
  if (typeof cell.w === "string") {
    const cleanedW = cell.w.trim();
    if (/^[0-9A-Za-z-]+$/.test(cleanedW) && cleanedW.length >= 6) {
      return cleanedW;
    }
  }
  return String(cell.v).trim();
}

function parseNumeroCelda(
  cell: XLSX.CellObject | undefined,
  colLetter: string,
  errores: Array<{ columna: string; valor: string }>
): number | null {
  if (!cell || cell.v === undefined || cell.v === null || cell.v === "") {
    return null;
  }
  if (cell.t === "e") {
    errores.push({ columna: colLetter, valor: String(cell.w || cell.v || "#ERROR") });
    return null;
  }
  if (typeof cell.v === "number") {
    return Number.isFinite(cell.v) ? cell.v : null;
  }
  const raw = String(cell.v).trim();
  if (raw === "" || raw === "-") return null;
  const cleaned = raw.replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseIncidenciaCelda(
  cell: XLSX.CellObject | undefined,
  colLetter: string,
  errores: Array<{ columna: string; valor: string }>
): string | number | null {
  if (!cell || cell.v === undefined || cell.v === null || cell.v === "") {
    return null;
  }
  if (cell.t === "e") {
    errores.push({ columna: colLetter, valor: String(cell.w || cell.v || "#ERROR") });
    return null;
  }
  if (typeof cell.v === "number") {
    return Number.isFinite(cell.v) ? cell.v : null;
  }
  const s = String(cell.v).trim();
  if (s === "" || s === "-") return null;
  const n = Number(s.replace(/,/g, ""));
  if (Number.isFinite(n) && /^[+-]?\d+(\.\d+)?$/.test(s.replace(/,/g, ""))) {
    return n;
  }
  return s;
}

export function extraerPeriodoDeB2(tituloB2: string): { anio: number; mes: number } | null {
  const norm = normalizarTexto(tituloB2);
  if (!norm) return null;
  const anioMatch = norm.match(/\b(20\d{2})\b/);
  if (!anioMatch) return null;
  const anio = Number(anioMatch[1]);

  for (const [alias, mes] of Object.entries(MESES_ALIASES)) {
    const regex = new RegExp(`\\b${alias}\\b`);
    if (regex.test(norm)) {
      return { anio, mes };
    }
  }
  return null;
}

export function calcularControlInternoExcel(fila: FilaExcelCompact): ControlInternoExcel {
  const d = (v: number | null | undefined) => new Decimal(v ?? 0);

  const sumY_AI = d(fila.Y_basico)
    .plus(d(fila.Z_nocturno))
    .plus(d(fila.AA_asig_familiar))
    .plus(d(fila.AB_he_25))
    .plus(d(fila.AC_he_35))
    .plus(d(fila.AD_serv_esp_rem))
    .plus(d(fila.AE_descanso_trab))
    .plus(d(fila.AF_feriados))
    .plus(d(fila.AG_reintegro))
    .plus(d(fila.AH_dev_quinta))
    .plus(d(fila.AI_utilidades));

  const aj = d(fila.AJ_total_bruto);
  const diff_bruto = aj.minus(sumY_AI);

  const aqCalc = aj
    .minus(d(fila.AK_onp))
    .minus(d(fila.AM_comision_afp))
    .minus(d(fila.AN_prima_afp))
    .minus(d(fila.AO_aporte_afp))
    .minus(d(fila.AP_quinta));
  const aq = d(fila.AQ_rem_neta);
  const diff_neto_rem = aq.minus(aqCalc);

  const netoPrevCalc = aq
    .plus(d(fila.AR_movilidad))
    .plus(d(fila.AS_serv_esp_no_rem))
    .plus(d(fila.AT_asistencia_perfecta))
    .plus(d(fila.AU_alimentacion));
  const netoPrev = d(fila.neto_previo);
  const diff_neto_previo = netoPrev.minus(netoPrevCalc);

  const netoFinalEsperado = netoPrev
    .minus(d(fila.adelanto))
    .minus(d(fila.desc_exceso))
    .minus(d(fila.desc_prestamo))
    .minus(d(fila.desc_perdida))
    .minus(d(fila.desc_alimentacion))
    .minus(d(fila.mandato_judicial));

  const netoTotal = d(fila.neto_total_excel);
  const diff_neto_final = netoTotal.minus(netoFinalEsperado);

  return {
    diff_bruto: diff_bruto.toDecimalPlaces(4).toNumber(),
    diff_neto_rem: diff_neto_rem.toDecimalPlaces(4).toNumber(),
    diff_neto_previo: diff_neto_previo.toDecimalPlaces(4).toNumber(),
    diff_neto_final: diff_neto_final.toDecimalPlaces(4).toNumber(),
    neto_final_esperado: netoFinalEsperado.toDecimalPlaces(2).toNumber(),
  };
}

function esFilaDeTotalesONota(
  ws: XLSX.WorkSheet,
  r: number,
  empRaw: string,
  nombreRaw: string,
  docRaw: string
): boolean {
  const empNorm = normalizarTexto(empRaw);
  const nomNorm = normalizarTexto(nombreRaw);

  // Fila sin empresa, sin nombre y sin documento -> probable fila de totales o vacía
  if (!empNorm && !nomNorm && !docRaw) return true;

  // Fila con fórmulas SUM(...) en Y o AJ y sin nombre/doc -> totales
  const yCell = getCell(ws, r, "Y");
  const ajCell = getCell(ws, r, "AJ");
  const tieneSum =
    (yCell?.f && /\bSUM\(/i.test(yCell.f)) ||
    (ajCell?.f && /\bSUM\(/i.test(ajCell.f));
  if (tieneSum && !docRaw) return true;

  // Fila suelta con nota tipo "PENDIENTE" o "PRÉSTAMO COOPERA" sin documento y sin sueldo/remuneración
  const tieneMontos =
    (getCell(ws, r, "X")?.v !== undefined && Number(getCell(ws, r, "X")?.v) > 0) ||
    (yCell?.v !== undefined && Number(yCell?.v) > 0) ||
    (ajCell?.v !== undefined && Number(ajCell?.v) > 0);

  if (!docRaw && !tieneMontos) {
    // Ej. B1387="PENDIENTE" o C622="PRÉSTAMO COOPERA"
    return true;
  }

  if (
    !docRaw &&
    (nomNorm.startsWith("TOTAL") || empNorm.startsWith("TOTAL") || nomNorm === "SUBTOTAL")
  ) {
    return true;
  }

  return false;
}

export function detectarVarianteYValidar(
  ws: XLSX.WorkSheet,
  maxRow: number
): { ok: boolean; variante: VariantePlanilla; error?: string } {
  const hAT = getHeaderNorm(ws, "AT");
  const hAU = getHeaderNorm(ws, "AU");
  const hAV = getHeaderNorm(ws, "AV");
  const hBA = getHeaderNorm(ws, "BA");
  const hBB = getHeaderNorm(ws, "BB");

  const headerDiceNueva =
    hAT.includes("ASISTENCIA") ||
    (hAU.includes("ALIMENTA") && hAV.includes("NETO") && hBB.includes("NETO"));

  const headerDiceAntigua =
    !hAT.includes("ASISTENCIA") &&
    (hAT.includes("ALIMENTA") || (hAU.includes("NETO") && hBA.includes("NETO")));

  // Probar controles numéricos en las primeras 40 filas válidas para ambas variantes
  const medirAjuste = (variante: VariantePlanilla) => {
    let probadas = 0;
    let aciertosPrevio = 0;
    const colAlim = variante === "NUEVA_ASISTENCIA_PERFECTA" ? "AU" : "AT";
    const colNetoPrev = variante === "NUEVA_ASISTENCIA_PERFECTA" ? "AV" : "AU";

    for (let r = 3; r <= Math.min(maxRow, 150) && probadas < 40; r++) {
      const emp = getCell(ws, r, "B")?.v;
      const doc = getCell(ws, r, "D")?.v;
      if (!emp || !doc) continue;
      const errTmp: Array<{ columna: string; valor: string }> = [];
      const aq = parseNumeroCelda(getCell(ws, r, "AQ"), "AQ", errTmp);
      const netoPrev = parseNumeroCelda(getCell(ws, r, colNetoPrev), colNetoPrev, errTmp);
      if (aq === null || netoPrev === null) continue;

      probadas++;
      const ar = parseNumeroCelda(getCell(ws, r, "AR"), "AR", errTmp) ?? 0;
      const as_ = parseNumeroCelda(getCell(ws, r, "AS"), "AS", errTmp) ?? 0;
      const at =
        variante === "NUEVA_ASISTENCIA_PERFECTA"
          ? parseNumeroCelda(getCell(ws, r, "AT"), "AT", errTmp) ?? 0
          : 0;
      const alim = parseNumeroCelda(getCell(ws, r, colAlim), colAlim, errTmp) ?? 0;

      const esperado = new Decimal(aq).plus(ar).plus(as_).plus(at).plus(alim);
      if (esperado.minus(netoPrev).abs().lte(0.05)) {
        aciertosPrevio++;
      }
    }
    return { probadas, aciertosPrevio };
  };

  const fitNueva = medirAjuste("NUEVA_ASISTENCIA_PERFECTA");
  const fitAntigua = medirAjuste("ANTIGUA");

  const varianteHeader: VariantePlanilla = headerDiceNueva
    ? "NUEVA_ASISTENCIA_PERFECTA"
    : headerDiceAntigua
      ? "ANTIGUA"
      : fitNueva.aciertosPrevio >= fitAntigua.aciertosPrevio
        ? "NUEVA_ASISTENCIA_PERFECTA"
        : "ANTIGUA";

  // Verificar contradicción severa entre encabezados y controles numéricos
  if (fitNueva.probadas >= 3 && fitAntigua.probadas >= 3) {
    const tasaHeader =
      varianteHeader === "NUEVA_ASISTENCIA_PERFECTA"
        ? fitNueva.aciertosPrevio / fitNueva.probadas
        : fitAntigua.aciertosPrevio / fitAntigua.probadas;
    const tasaOtra =
      varianteHeader === "NUEVA_ASISTENCIA_PERFECTA"
        ? fitAntigua.aciertosPrevio / fitAntigua.probadas
        : fitNueva.aciertosPrevio / fitNueva.probadas;

    if (tasaHeader < 0.7 && tasaOtra >= 0.85) {
      return {
        ok: false,
        variante: varianteHeader,
        error: `Contradicción estructural: los encabezados sugieren variante ${varianteHeader} (AT="${hAT}", AU="${hAU}", AV="${hAV}"), pero los controles numéricos de neto previo solo coinciden en ${(tasaHeader * 100).toFixed(0)}% frente a ${(tasaOtra * 100).toFixed(0)}% de la otra variante. Revise la estructura del archivo antes de importar.`,
      };
    }
  }

  return { ok: true, variante: varianteHeader };
}

export function parsearWorkbookPlanilla(
  wb: XLSX.WorkBook,
  periodoSeleccionado: PeriodoSeleccionado,
  nombreArchivo?: string
): ResultadoParseoExcel {
  if (nombreArchivo && nombreArchivo.trim().startsWith("~$")) {
    return {
      ok: false,
      error_fatal: "El archivo seleccionado es un archivo temporal de Excel (~$). Seleccione el archivo original.",
      hoja_detectada: "",
      titulo_b2: "",
      periodo_coincide: false,
      variante: "NUEVA_ASISTENCIA_PERFECTA",
      filas: [],
      incidencias_globales: [],
      conteo_por_empresa_raw: {},
      filas_ignoradas: 0,
    };
  }

  const hojaPlanilla = wb.SheetNames.find(
    (name) => normalizarTexto(name) === "PLANILLA"
  );

  if (!hojaPlanilla) {
    return {
      ok: false,
      error_fatal: `No se encontró la hoja PLANILLA. Hojas disponibles: ${wb.SheetNames.join(", ")}`,
      hoja_detectada: "",
      titulo_b2: "",
      periodo_coincide: false,
      variante: "NUEVA_ASISTENCIA_PERFECTA",
      filas: [],
      incidencias_globales: [],
      conteo_por_empresa_raw: {},
      filas_ignoradas: 0,
    };
  }

  const ws = wb.Sheets[hojaPlanilla];
  if (!ws || !ws["!ref"]) {
    return {
      ok: false,
      error_fatal: "La hoja PLANILLA está vacía.",
      hoja_detectada: hojaPlanilla,
      titulo_b2: "",
      periodo_coincide: false,
      variante: "NUEVA_ASISTENCIA_PERFECTA",
      filas: [],
      incidencias_globales: [],
      conteo_por_empresa_raw: {},
      filas_ignoradas: 0,
    };
  }

  const range = XLSX.utils.decode_range(ws["!ref"]);
  const tituloB2 = String(getCell(ws, 1, "B")?.v ?? "").trim();
  const periodoB2 = extraerPeriodoDeB2(tituloB2);
  const periodoCoincide =
    !periodoB2 ||
    (periodoB2.anio === periodoSeleccionado.anio &&
      periodoB2.mes === periodoSeleccionado.mes);

  const incidenciasGlobales: string[] = [];
  if (!periodoB2) {
    incidenciasGlobales.push(
      `No se pudo identificar mes/año en la celda B2 ("${tituloB2 || "vacía"}"). Verifique que el archivo corresponda al periodo seleccionado.`
    );
  } else if (!periodoCoincide) {
    incidenciasGlobales.push(
      `El periodo indicado en B2 ("${tituloB2}") no coincide con el periodo seleccionado (${String(periodoSeleccionado.mes).padStart(2, "0")}/${periodoSeleccionado.anio}).`
    );
  }

  // Validar encabezados base mínimos en fila 3
  const hB = getHeaderNorm(ws, "B");
  const hD = getHeaderNorm(ws, "D");
  const hAJ = getHeaderNorm(ws, "AJ");
  if (!hB || !hD || !hAJ) {
    return {
      ok: false,
      error_fatal: `Encabezados faltantes en fila 3 (B="${hB}", D="${hD}", AJ="${hAJ}"). Verifique que la fila 3 contenga los títulos de la plantilla.`,
      hoja_detectada: hojaPlanilla,
      titulo_b2: tituloB2,
      periodo_b2: periodoB2,
      periodo_coincide: periodoCoincide,
      variante: "NUEVA_ASISTENCIA_PERFECTA",
      filas: [],
      incidencias_globales: incidenciasGlobales,
      conteo_por_empresa_raw: {},
      filas_ignoradas: 0,
    };
  }

  const deteccion = detectarVarianteYValidar(ws, range.e.r);
  if (!deteccion.ok) {
    return {
      ok: false,
      error_fatal: deteccion.error,
      hoja_detectada: hojaPlanilla,
      titulo_b2: tituloB2,
      periodo_b2: periodoB2,
      periodo_coincide: periodoCoincide,
      variante: deteccion.variante,
      filas: [],
      incidencias_globales: incidenciasGlobales,
      conteo_por_empresa_raw: {},
      filas_ignoradas: 0,
    };
  }

  const esNueva = deteccion.variante === "NUEVA_ASISTENCIA_PERFECTA";
  const colAlim = esNueva ? "AU" : "AT";
  const colNetoPrev = esNueva ? "AV" : "AU";
  const colAdelanto = esNueva ? "AW" : "AV";
  const colExceso = esNueva ? "AX" : "AW";
  const colPrestamo = esNueva ? "AY" : "AX";
  const colPerdida = esNueva ? "AZ" : "AY";
  const colGastoAlim = esNueva ? "BA" : "AZ";
  const colNetoTotal = esNueva ? "BB" : "BA";
  const colJudicial = esNueva ? "BC" : "BB";
  const colMotivoDesc = esNueva ? "BI" : "BH";
  const colObs = esNueva ? "BN" : "BM";

  const filas: FilaExcelCompact[] = [];
  const conteoPorEmpresaRaw: Record<string, number> = {};
  let filasIgnoradas = 0;

  // Determinar última fila realmente con datos (recorriendo solo claves presentes del sheet para eficiencia en hojas con !ref hasta 65627)
  let ultimaFilaConDato = 3;
  for (const key of Object.keys(ws)) {
    if (key.startsWith("!")) continue;
    const match = key.match(/^([A-Z]+)(\d+)$/);
    if (!match) continue;
    const colIdx = XLSX.utils.decode_col(match[1]);
    if (colIdx > XLSX.utils.decode_col("BN")) continue;
    const r0 = Number(match[2]) - 1;
    if (r0 > ultimaFilaConDato) ultimaFilaConDato = r0;
  }

  for (let r = 3; r <= ultimaFilaConDato; r++) {
    const empRaw = String(getCell(ws, r, "B")?.v ?? "").trim();
    const nombreRaw = String(getCell(ws, r, "C")?.v ?? "").trim();
    const docRaw = parseDocumentoCelda(getCell(ws, r, "D"));

    // Revisar si la fila está completamente vacía en las columnas de planilla
    let tieneAlgo = Boolean(empRaw || nombreRaw || docRaw);
    if (!tieneAlgo) {
      for (const col of COLUMNAS_BASE) {
        const c = getCell(ws, r, col);
        if (c && c.v !== undefined && c.v !== null && String(c.v).trim() !== "") {
          tieneAlgo = true;
          break;
        }
      }
    }
    if (!tieneAlgo) continue;

    if (esFilaDeTotalesONota(ws, r, empRaw, nombreRaw, docRaw)) {
      filasIgnoradas++;
      continue;
    }

    const errores: Array<{ columna: string; valor: string }> = [];

    const fila: FilaExcelCompact = {
      fila_excel: r + 1,
      empresa_raw: empRaw,
      nombre_raw: nombreRaw,
      documento_raw: docRaw,
      unidad: String(getCell(ws, r, "E")?.v ?? "").trim() || undefined,
      ubicacion: String(getCell(ws, r, "F")?.v ?? "").trim() || undefined,
      horario: String(getCell(ws, r, "G")?.v ?? "").trim() || undefined,
      fecha_ingreso_raw: parseFechaCelda(getCell(ws, r, "I")),
      cargo: String(getCell(ws, r, "J")?.v ?? "").trim() || undefined,
      banco: String(getCell(ws, r, "K")?.v ?? "").trim() || undefined,

      L_dm: parseIncidenciaCelda(getCell(ws, r, "L"), "L", errores),
      M_subsidio_dias: parseIncidenciaCelda(getCell(ws, r, "M"), "M", errores),
      N_subsidio_monto: parseIncidenciaCelda(getCell(ws, r, "N"), "N", errores),
      O_vacaciones_dias: parseIncidenciaCelda(getCell(ws, r, "O"), "O", errores),
      P_vacaciones_monto: parseIncidenciaCelda(getCell(ws, r, "P"), "P", errores),
      Q_lic_con_goce: parseIncidenciaCelda(getCell(ws, r, "Q"), "Q", errores),
      R_lic_sin_goce: parseIncidenciaCelda(getCell(ws, r, "R"), "R", errores),
      S_fj_permiso: parseIncidenciaCelda(getCell(ws, r, "S"), "S", errores),
      T_fi: parseIncidenciaCelda(getCell(ws, r, "T"), "T", errores),
      U_sancion: parseIncidenciaCelda(getCell(ws, r, "U"), "U", errores),
      V_horas_desc: parseIncidenciaCelda(getCell(ws, r, "V"), "V", errores),
      W_dias_base30: parseIncidenciaCelda(getCell(ws, r, "W"), "W", errores),

      X_sueldo_ref: parseNumeroCelda(getCell(ws, r, "X"), "X", errores),
      Y_basico: parseNumeroCelda(getCell(ws, r, "Y"), "Y", errores),
      Z_nocturno: parseNumeroCelda(getCell(ws, r, "Z"), "Z", errores),
      AA_asig_familiar: parseNumeroCelda(getCell(ws, r, "AA"), "AA", errores),
      AB_he_25: parseNumeroCelda(getCell(ws, r, "AB"), "AB", errores),
      AC_he_35: parseNumeroCelda(getCell(ws, r, "AC"), "AC", errores),
      AD_serv_esp_rem: parseNumeroCelda(getCell(ws, r, "AD"), "AD", errores),
      AE_descanso_trab: parseNumeroCelda(getCell(ws, r, "AE"), "AE", errores),
      AF_feriados: parseNumeroCelda(getCell(ws, r, "AF"), "AF", errores),
      AG_reintegro: parseNumeroCelda(getCell(ws, r, "AG"), "AG", errores),
      AH_dev_quinta: parseNumeroCelda(getCell(ws, r, "AH"), "AH", errores),
      AI_utilidades: parseNumeroCelda(getCell(ws, r, "AI"), "AI", errores),

      AJ_total_bruto: parseNumeroCelda(getCell(ws, r, "AJ"), "AJ", errores),
      AK_onp: parseNumeroCelda(getCell(ws, r, "AK"), "AK", errores),
      AL_afp_codigo:
        getCell(ws, r, "AL")?.v !== undefined && getCell(ws, r, "AL")?.v !== null
          ? String(getCell(ws, r, "AL")?.v).trim()
          : null,
      AM_comision_afp: parseNumeroCelda(getCell(ws, r, "AM"), "AM", errores),
      AN_prima_afp: parseNumeroCelda(getCell(ws, r, "AN"), "AN", errores),
      AO_aporte_afp: parseNumeroCelda(getCell(ws, r, "AO"), "AO", errores),
      AP_quinta: parseNumeroCelda(getCell(ws, r, "AP"), "AP", errores),
      AQ_rem_neta: parseNumeroCelda(getCell(ws, r, "AQ"), "AQ", errores),

      AR_movilidad: parseNumeroCelda(getCell(ws, r, "AR"), "AR", errores),
      AS_serv_esp_no_rem: parseNumeroCelda(getCell(ws, r, "AS"), "AS", errores),
      AT_asistencia_perfecta: esNueva
        ? parseNumeroCelda(getCell(ws, r, "AT"), "AT", errores)
        : null,
      AU_alimentacion: parseNumeroCelda(getCell(ws, r, colAlim), colAlim, errores),
      neto_previo: parseNumeroCelda(getCell(ws, r, colNetoPrev), colNetoPrev, errores),

      adelanto: parseNumeroCelda(getCell(ws, r, colAdelanto), colAdelanto, errores),
      desc_exceso: parseNumeroCelda(getCell(ws, r, colExceso), colExceso, errores),
      desc_prestamo: parseNumeroCelda(getCell(ws, r, colPrestamo), colPrestamo, errores),
      desc_perdida: parseNumeroCelda(getCell(ws, r, colPerdida), colPerdida, errores),
      desc_alimentacion: parseNumeroCelda(
        getCell(ws, r, colGastoAlim),
        colGastoAlim,
        errores
      ),
      neto_total_excel: parseNumeroCelda(
        getCell(ws, r, colNetoTotal),
        colNetoTotal,
        errores
      ),
      mandato_judicial: parseNumeroCelda(
        getCell(ws, r, colJudicial),
        colJudicial,
        errores
      ),

      observaciones:
        getCell(ws, r, colObs)?.v !== undefined && getCell(ws, r, colObs)?.v !== null
          ? String(getCell(ws, r, colObs)?.v).trim()
          : null,
      motivo_descuento:
        getCell(ws, r, colMotivoDesc)?.v !== undefined &&
        getCell(ws, r, colMotivoDesc)?.v !== null
          ? String(getCell(ws, r, colMotivoDesc)?.v).trim()
          : null,

      errores_formula: errores.length > 0 ? errores : undefined,
    };

    const empKey = normalizarTexto(empRaw) || "SIN EMPRESA";
    conteoPorEmpresaRaw[empKey] = (conteoPorEmpresaRaw[empKey] || 0) + 1;
    filas.push(fila);
  }

  return {
    ok: true,
    hoja_detectada: hojaPlanilla,
    titulo_b2: tituloB2,
    periodo_b2: periodoB2,
    periodo_coincide: periodoCoincide,
    variante: deteccion.variante,
    filas,
    incidencias_globales: incidenciasGlobales,
    conteo_por_empresa_raw: conteoPorEmpresaRaw,
    filas_ignoradas: filasIgnoradas,
  };
}

export function parsearBufferPlanilla(
  data: ArrayBuffer | Uint8Array,
  periodoSeleccionado: PeriodoSeleccionado,
  nombreArchivo?: string
): ResultadoParseoExcel {
  const wb = XLSX.read(data, {
    type: "array",
    cellFormula: true,
    cellNF: true,
    cellDates: false,
  });
  return parsearWorkbookPlanilla(wb, periodoSeleccionado, nombreArchivo);
}
