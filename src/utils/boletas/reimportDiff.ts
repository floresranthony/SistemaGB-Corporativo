import { hashStringSimple } from "./constants";
import type {
  DecisionesUsuarioFila,
  EstadoFilaBoleta,
  FilaExcelCompact,
} from "./types";

export interface FilaPersistidaResumen {
  id: number;
  clave_unica: string;
  vinculo_laboral_id: number | null;
  hash_datos_relevantes: string;
  decisiones_json: DecisionesUsuarioFila;
  estado: EstadoFilaBoleta;
  version_vigente: number;
}

export interface ResultadoReimportacionFila {
  accion: "NUEVA" | "SIN_CAMBIOS" | "ACTUALIZADA_CONSERVA_DECISIONES" | "CAMBIO_REQUIERE_RECONFIRMACION";
  hash_nuevo: string;
  decisiones_resultantes: DecisionesUsuarioFila;
  ya_generada: boolean;
  requiere_reconfirmacion: boolean;
  campos_cambiados: string[];
}

const CAMPOS_HASH_DATOS: Array<keyof FilaExcelCompact> = [
  "empresa_raw",
  "documento_raw",
  "L_dm",
  "M_subsidio_dias",
  "N_subsidio_monto",
  "O_vacaciones_dias",
  "P_vacaciones_monto",
  "Q_lic_con_goce",
  "R_lic_sin_goce",
  "S_fj_permiso",
  "T_fi",
  "U_sancion",
  "V_horas_desc",
  "W_dias_base30",
  "X_sueldo_ref",
  "Y_basico",
  "Z_nocturno",
  "AA_asig_familiar",
  "AB_he_25",
  "AC_he_35",
  "AD_serv_esp_rem",
  "AE_descanso_trab",
  "AF_feriados",
  "AG_reintegro",
  "AH_dev_quinta",
  "AI_utilidades",
  "AJ_total_bruto",
  "AK_onp",
  "AL_afp_codigo",
  "AM_comision_afp",
  "AN_prima_afp",
  "AO_aporte_afp",
  "AP_quinta",
  "AQ_rem_neta",
  "AR_movilidad",
  "AS_serv_esp_no_rem",
  "AT_asistencia_perfecta",
  "AU_alimentacion",
  "neto_previo",
  "adelanto",
  "desc_exceso",
  "desc_prestamo",
  "desc_perdida",
  "desc_alimentacion",
  "neto_total_excel",
  "mandato_judicial",
  "observaciones",
];

export function calcularHashDatosRelevantes(fila: FilaExcelCompact): string {
  const payload: Record<string, unknown> = {};
  for (const k of CAMPOS_HASH_DATOS) {
    const v = fila[k];
    payload[k] = v === undefined ? null : v;
  }
  return hashStringSimple(JSON.stringify(payload));
}

export function construirClaveUnicaFila(
  vinculoId: number | null,
  empresaId: number | null,
  docRaw: string,
  filaExcel: number
): string {
  if (vinculoId) return `vinculo:${vinculoId}`;
  const empPart = empresaId ? String(empresaId) : "sin_emp";
  const docPart = (docRaw || "").trim() || `fila_${filaExcel}`;
  return `raw:${empPart}:${docPart}:${filaExcel}`;
}

export function compararReimportacionFila(
  filaNueva: FilaExcelCompact,
  existente: FilaPersistidaResumen | null,
  filaAnteriorRaw?: FilaExcelCompact | null
): ResultadoReimportacionFila {
  const hashNuevo = calcularHashDatosRelevantes(filaNueva);

  if (!existente) {
    return {
      accion: "NUEVA",
      hash_nuevo: hashNuevo,
      decisiones_resultantes: {},
      ya_generada: false,
      requiere_reconfirmacion: false,
      campos_cambiados: [],
    };
  }

  const yaGenerada = existente.version_vigente > 0 || existente.estado === "GENERADO";

  if (existente.hash_datos_relevantes === hashNuevo) {
    return {
      accion: "SIN_CAMBIOS",
      hash_nuevo: hashNuevo,
      decisiones_resultantes: existente.decisiones_json || {},
      ya_generada: yaGenerada,
      requiere_reconfirmacion: false,
      campos_cambiados: [],
    };
  }

  // Identificar qué campos cambiaron respecto al raw anterior
  const camposCambiados: string[] = [];
  if (filaAnteriorRaw) {
    for (const k of CAMPOS_HASH_DATOS) {
      const a = filaAnteriorRaw[k] ?? null;
      const b = filaNueva[k] ?? null;
      if (String(a) !== String(b)) {
        camposCambiados.push(String(k));
      }
    }
  } else {
    camposCambiados.push("datos_excel");
  }

  const tieneDecisionesManuales =
    Object.keys(existente.decisiones_json || {}).length > 0;

  // Si ya fue generada o tenía decisiones manuales y cambiaron días/montos -> pedir reconfirmación
  const requiereReconfirmacion = yaGenerada || tieneDecisionesManuales;

  return {
    accion: requiereReconfirmacion
      ? "CAMBIO_REQUIERE_RECONFIRMACION"
      : "ACTUALIZADA_CONSERVA_DECISIONES",
    hash_nuevo: hashNuevo,
    decisiones_resultantes: existente.decisiones_json || {},
    ya_generada: yaGenerada,
    requiere_reconfirmacion: requiereReconfirmacion,
    campos_cambiados: camposCambiados,
  };
}
