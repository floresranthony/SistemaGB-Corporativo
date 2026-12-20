import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { calcularFilaR08 } from "./calculator";
import {
  construirNombreArchivoPlame,
  DEFAULT_CATALOGO_CONCEPTOS,
  DEFAULT_CATALOGO_SUSPENSIONES,
} from "./constants";
import { parsearWorkbookPlanilla } from "./excelParser";
import { vincularFilasConMaestros } from "./matcher";
import { generarPdfBoletaIndividual } from "./pdfGenerator";
import {
  calcularHashDatosRelevantes,
  compararReimportacionFila,
} from "./reimportDiff";
import { construirSnapshotBoletaR08 } from "./snapshotBuilder";
import type {
  ConceptoEmpresaConfig,
  DecisionesUsuarioFila,
  EmpresaMaestro,
  FilaExcelCompact,
  ParametrosPeriodoConfig,
  PeriodoSeleccionado,
  SegurosEmpresaPeriodo,
  VariantePlanilla,
  VinculoMaestro,
} from "./types";

const EMPRESAS: EmpresaMaestro[] = [
  {
    id: 1,
    ruc: "20545781485",
    razon_social: "GRUPO BAX S.A.C.",
    aliases_planilla: ["GRUPO BAX", "GRUPO BAX SAC"],
  },
  {
    id: 2,
    ruc: "20545781728",
    razon_social: "BAX S.A.C.",
    aliases_planilla: ["BAX SAC"],
  },
  {
    id: 3,
    ruc: "20545817935",
    razon_social: "OFFICE MAC S.A.C.",
    aliases_planilla: ["OFFICE MAC"],
  },
];

const CONCEPTOS_EMPRESA: ConceptoEmpresaConfig[] = [
  // Grupo Bax
  { empresa_interna_id: 1, clave_origen: "Z_NOCTURNO", codigo: "1004", nombre_boleta: "BONIFICACIÓN NOCTURNA", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 1, clave_origen: "AD_SERV_ESP", codigo: "1006", nombre_boleta: "SERVICIO ESPECIAL REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 1, clave_origen: "AG_REINTEGRO", codigo: "1005", nombre_boleta: "REINTEGRO REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 1, clave_origen: "AS_BONO_EXT", codigo: "1002", nombre_boleta: "BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA", afecto_essalud: false, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  // Bax S.A.C.
  { empresa_interna_id: 2, clave_origen: "Z_NOCTURNO", codigo: "1004", nombre_boleta: "BONIFICACIÓN NOCTURNA", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 2, clave_origen: "AD_SERV_ESP", codigo: "1005", nombre_boleta: "SERVICIO ESPECIAL REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 2, clave_origen: "AG_REINTEGRO", codigo: "1001", nombre_boleta: "REINTEGRO REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 2, clave_origen: "AS_BONO_EXT", codigo: "1006", nombre_boleta: "BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA", afecto_essalud: false, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  // Office Mac
  { empresa_interna_id: 3, clave_origen: "Z_NOCTURNO", codigo: null, nombre_boleta: "NOCTURNIDAD", afecto_essalud: true, estado: "POR_CONFIRMAR", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 3, clave_origen: "AD_SERV_ESP", codigo: null, nombre_boleta: "SERVICIO ESPECIAL", afecto_essalud: true, estado: "POR_CONFIRMAR", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 3, clave_origen: "AG_REINTEGRO", codigo: "1006", nombre_boleta: "REINTEGRO REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 3, clave_origen: "AS_BONO_EXT", codigo: "1002", nombre_boleta: "BONIFICACIÓN EXTRAORDINARIA NO REMUNERATIVA", afecto_essalud: false, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
];

function crearParametros(rmv: number, feriados: string[] = []): ParametrosPeriodoConfig {
  return {
    rmv,
    tasa_essalud: 0.09,
    basico_referencia_jornada: rmv,
    feriados_mes: feriados,
    catalogo_conceptos: DEFAULT_CATALOGO_CONCEPTOS,
    catalogo_suspensiones: DEFAULT_CATALOGO_SUSPENSIONES,
  };
}

function crearSeguros(empresaId: number): SegurosEmpresaPeriodo {
  if (empresaId === 1) {
    return { empresa_interna_id: 1, vida_ley_0803: 3.75, sctr_pension_0805: 6.18, sctr_salud_0810: 7.34, confirmado: true };
  }
  if (empresaId === 2) {
    return { empresa_interna_id: 2, vida_ley_0803: 3.72, sctr_pension_0805: 6.49, sctr_salud_0810: 7.93, confirmado: true };
  }
  return { empresa_interna_id: 3, vida_ley_0803: 4.83, sctr_pension_0805: 7.74, sctr_salud_0810: 9.46, confirmado: true };
}

function crearVinculo(overrides?: Partial<VinculoMaestro>): VinculoMaestro {
  return {
    id: 101,
    persona_id: 10,
    empresa_interna_id: 1,
    tipo_trabajador_nombre: "OBRERO",
    fecha_ingreso: "2026-01-01",
    fecha_cese: null,
    estado: "Activo",
    sueldo_basico: 1230,
    persona: {
      id: 10,
      tipo_documento_id: 1,
      tipo_documento_codigo: "DNI",
      tipo_documento_sunat: "01",
      numero_documento: "17443266",
      nombres: "CARLOS MANUEL",
      apellidos: "CARRANZA HONORES",
      sistema_pension_id: 1,
      sistema_pension_nombre: "ONP",
      sistema_pension_boleta: "DL 19990 - SIST NAC DE PENSIONES",
      sistema_pension_tipo: "ONP",
      sistema_pension_aliases: ["ONP"],
      codigo_cuss_afp: null,
      condicion_domicilio: "Domiciliado",
      otros_empleadores_quinta: false,
    },
    ...overrides,
  };
}

function crearFilaBase(overrides?: Partial<FilaExcelCompact>): FilaExcelCompact {
  return {
    fila_excel: 4,
    empresa_raw: "GRUPO BAX",
    nombre_raw: "CARRANZA HONORES CARLOS MANUEL",
    documento_raw: "17443266",
    fecha_ingreso_raw: "2026-01-01",
    X_sueldo_ref: 1230,
    Y_basico: 1230,
    AJ_total_bruto: 1230,
    AK_onp: 159.9,
    AL_afp_codigo: "ONP",
    AM_comision_afp: 0,
    AN_prima_afp: 0,
    AO_aporte_afp: 0,
    AP_quinta: 0,
    AQ_rem_neta: 1070.1,
    neto_previo: 1070.1,
    neto_total_excel: 1070.1,
    ...overrides,
  };
}

function ejecutarCalculo(params: {
  fila: FilaExcelCompact;
  periodo?: PeriodoSeleccionado;
  variante?: VariantePlanilla;
  vinculo?: VinculoMaestro;
  decisiones?: DecisionesUsuarioFila;
  rmv?: number;
  feriados?: string[];
  seguros?: SegurosEmpresaPeriodo | null;
}) {
  const periodo = params.periodo ?? { anio: 2026, mes: 10 };
  const vinculo = params.vinculo ?? crearVinculo();
  const vincMap = vincularFilasConMaestros([params.fila], EMPRESAS, [vinculo], periodo);
  const vinculacion = vincMap.get(params.fila.fila_excel)!;
  const empId = vinculacion.empresa?.id ?? 1;
  return calcularFilaR08({
    fila: params.fila,
    variante: params.variante ?? "NUEVA_ASISTENCIA_PERFECTA",
    periodo,
    vinculacion,
    decisiones: params.decisiones ?? {},
    parametros: crearParametros(params.rmv ?? (periodo.mes >= 10 ? 1230 : 1130), params.feriados ?? []),
    conceptosEmpresa: CONCEPTOS_EMPRESA,
    segurosEmpresa: params.seguros === undefined ? crearSeguros(empId) : params.seguros,
  });
}

describe("Pruebas de Aceptación R08 V1 (14 escenarios del apartado 11)", () => {
  it("Caso 1: Setiembre 2026, Grupo Bax, fila 107 -> 866.33 + 61.33 - 200.00 - 112.62 = 615.04 y 0605 en 0.00", () => {
    const vinculo = crearVinculo({ fecha_ingreso: "2026-09-08", sueldo_basico: 1130 });
    const fila = crearFilaBase({
      fila_excel: 107,
      fecha_ingreso_raw: "2026-09-08",
      X_sueldo_ref: 1130,
      Y_basico: 866.33,
      AJ_total_bruto: 866.33,
      AK_onp: 112.62,
      AP_quinta: 0,
      AQ_rem_neta: 753.71,
      AR_movilidad: 61.33,
      neto_previo: 815.04,
      adelanto: 200.0,
      neto_total_excel: 615.04,
    });

    const res = ejecutarCalculo({ fila, periodo: { anio: 2026, mes: 9 }, vinculo, rmv: 1130 });
    expect(res.estado).toBe("LISTO");
    expect(res.totales.neto_boleta).toBe(615.04);
    expect(res.jornada.dias_laborados).toBe(23);
    expect(res.jornada.horas_ordinarias).toBe(160); // 20 días L-S del 8 al 30 set 2026 * 8h = 160h (editable si hubo día no programado/feriado)
    const l0605 = res.lineas.find((l) => l.codigo === "0605");
    expect(l0605).toBeDefined();
    expect(l0605?.importe).toBe(0);
    const l0804 = res.lineas.find((l) => l.codigo === "0804");
    expect(l0804?.importe).toBe(101.7); // 9% de RMV 1130
  });

  it("Caso 2: Variante antigua con AT=50 (alimentación) y AR=100 (movilidad) -> 0914=50 y 0909=100", () => {
    const fila = crearFilaBase({
      AR_movilidad: 100,
      AT_asistencia_perfecta: null,
      AU_alimentacion: 50,
      neto_previo: 1220.1,
      neto_total_excel: 1220.1,
    });
    const res = ejecutarCalculo({ fila, variante: "ANTIGUA" });
    expect(res.lineas.find((l) => l.codigo === "0914")?.importe).toBe(50);
    expect(res.lineas.find((l) => l.codigo === "0909")?.importe).toBe(100);
  });

  it("Caso 3: Variante nueva con AR=150, AT=50, AS=80 en Grupo Bax -> 0909=200 y 1002=80 (sin umbral S/ 300)", () => {
    const fila = crearFilaBase({
      AR_movilidad: 150,
      AT_asistencia_perfecta: 50,
      AS_serv_esp_no_rem: 80,
      neto_previo: 1350.1,
      neto_total_excel: 1350.1,
    });
    const res = ejecutarCalculo({ fila, variante: "NUEVA_ASISTENCIA_PERFECTA" });
    expect(res.estado).toBe("LISTO");
    expect(res.lineas.find((l) => l.codigo === "0909")?.importe).toBe(200);
    expect(res.lineas.find((l) => l.codigo === "1002")?.importe).toBe(80);
  });

  it("Caso 4: AR=200 y AS=100 en Bax S.A.C., sin asistencia perfecta -> 0909=200 y 1006=100", () => {
    const vinculo = crearVinculo({ empresa_interna_id: 2 });
    const fila = crearFilaBase({
      empresa_raw: "BAX SAC",
      AR_movilidad: 200,
      AS_serv_esp_no_rem: 100,
      AT_asistencia_perfecta: 0,
      neto_previo: 1370.1,
      neto_total_excel: 1370.1,
    });
    const res = ejecutarCalculo({ fila, vinculo });
    expect(res.estado).toBe("LISTO");
    expect(res.lineas.find((l) => l.codigo === "0909")?.importe).toBe(200);
    expect(res.lineas.find((l) => l.codigo === "1006")?.importe).toBe(100);
  });

  it("Caso 5: AD y N por 107, M informado, enfermedad -> Suspensión 21 y 0916 por 107 una sola vez", () => {
    const fila = crearFilaBase({
      M_subsidio_dias: 3,
      N_subsidio_monto: 107,
      AD_serv_esp_rem: 107,
      Y_basico: 1123,
      AJ_total_bruto: 1230, // ya contiene AD=107
      AK_onp: 159.9,
      AQ_rem_neta: 1070.1,
      neto_previo: 1070.1,
      neto_total_excel: 1070.1,
    });

    // Sin clasificación -> pendiente
    const resPend = ejecutarCalculo({ fila });
    expect(resPend.estado).toBe("PENDIENTE");
    expect(resPend.motivos_pendientes.some((m) => m.codigo === "SUBSIDIO_CLASIFICACION_PENDIENTE")).toBe(true);

    // Con clasificación Enfermedad + base EsSalud validada
    const resOk = ejecutarCalculo({
      fila,
      decisiones: {
        subsidios: [{ tipo: "ENFERMEDAD", dias: 3, monto: 107 }],
        base_essalud_subsidio: 1123,
      },
    });
    expect(resOk.estado).toBe("LISTO");
    expect(resOk.suspensiones.find((s) => s.tipo === "21")?.dias).toBe(3);
    expect(resOk.lineas.find((l) => l.codigo === "0916")?.importe).toBe(107);
    // AD no se duplica como 1006
    expect(resOk.lineas.find((l) => l.codigo === "1006")).toBeUndefined();
    expect(resOk.totales.neto_boleta).toBe(1070.1);
  });

  it("Caso 6: O positivo sin P -> Pendiente hasta completar bruto y validar deducciones", () => {
    const fila = crearFilaBase({
      O_vacaciones_dias: 15,
      P_vacaciones_monto: null,
    });
    const res1 = ejecutarCalculo({ fila });
    expect(res1.estado).toBe("PENDIENTE");
    expect(res1.motivos_pendientes.some((m) => m.codigo === "VAC_FALTA_IMPORTE")).toBe(true);

    // Completando bruto sin validar deducciones -> sigue pendiente
    const res2 = ejecutarCalculo({
      fila,
      decisiones: { vacaciones_bruto_manual: 615 },
    });
    expect(res2.estado).toBe("PENDIENTE");
    expect(res2.motivos_pendientes.some((m) => m.codigo === "VAC_VALIDAR_DEDUCCIONES")).toBe(true);

    // Completando bruto y validando deducciones -> Listo con 0118 y suspensión 23
    const res3 = ejecutarCalculo({
      fila,
      decisiones: {
        vacaciones_bruto_manual: 615,
        vacaciones_deducciones_validadas: true,
        vacaciones_nota_conciliacion: "Pagado aparte en quincena",
      },
    });
    expect(res3.estado).toBe("LISTO");
    expect(res3.lineas.find((l) => l.codigo === "0118")?.importe).toBe(615);
    expect(res3.suspensiones.find((s) => s.tipo === "23")?.dias).toBe(15);
  });

  it("Caso 7: R=1 y S=2 -> Una suspensión 05 de tres días", () => {
    const fila = crearFilaBase({ R_lic_sin_goce: 1, S_fj_permiso: 2 });
    const res = ejecutarCalculo({ fila });
    const s05 = res.suspensiones.filter((s) => s.tipo === "05");
    expect(s05).toHaveLength(1);
    expect(s05[0].dias).toBe(3);
  });

  it("Caso 8: Cuatro descuentos 0706 (10, 15, 20, 5) -> Una línea 0706 por 50; adelanto y judicial separados", () => {
    const fila = crearFilaBase({
      adelanto: 300,
      desc_exceso: 10,
      desc_prestamo: 15,
      desc_perdida: 20,
      desc_alimentacion: 5,
      mandato_judicial: 200,
      neto_total_excel: 520.1,
    });
    const res = ejecutarCalculo({ fila });
    expect(res.estado).toBe("LISTO");
    expect(res.lineas.filter((l) => l.codigo === "0706")).toHaveLength(1);
    expect(res.lineas.find((l) => l.codigo === "0706")?.importe).toBe(50);
    expect(res.lineas.find((l) => l.codigo === "0701")?.importe).toBe(300);
    expect(res.lineas.find((l) => l.codigo === "0703")?.importe).toBe(200);
    expect(res.totales.neto_boleta).toBe(520.1);
  });

  it("Caso 9: W=28.8333 y T=1 en mes completo de 31 días -> 30 días laborados y sin descuento monetario adicional", () => {
    const fila = crearFilaBase({
      T_fi: 1,
      W_dias_base30: 28.8333,
    });
    const res = ejecutarCalculo({ fila, periodo: { anio: 2026, mes: 10 } });
    expect(res.jornada.dias_laborados).toBe(30);
    expect(res.jornada.dias_no_laborados).toBe(1);
    expect(res.suspensiones.find((s) => s.tipo === "07")?.dias).toBe(1);
    expect(res.lineas.find((l) => l.codigo === "0705")).toBeUndefined();
  });

  it("Caso 10: Jornada completa de 4 horas diarias sin incidencias todo el mes -> 90 horas ordinarias", () => {
    const vinculo = crearVinculo({
      sueldo_basico: 615,
      jornadas: [{ vinculo_laboral_id: 101, horas_diarias: 4, origen: "MAESTRO", vigente_desde: "2026-01-01" }],
    });
    const fila = crearFilaBase({
      X_sueldo_ref: 615,
      Y_basico: 615,
      AJ_total_bruto: 615,
      AK_onp: 79.95,
      AQ_rem_neta: 535.05,
      neto_previo: 535.05,
      neto_total_excel: 535.05,
    });
    const res = ejecutarCalculo({ fila, vinculo, periodo: { anio: 2026, mes: 10 } });
    expect(res.estado).toBe("LISTO");
    expect(res.jornada.horas_ordinarias).toBe(90);
    expect(res.jornada.minutos_ordinarios).toBe(0);
  });

  it("Caso 11: Base afecta de 615 en octubre 2026 regular -> 0804=110.70 (9% de RMV 1230) y tres seguros completos", () => {
    const vinculo = crearVinculo({
      jornadas: [{ vinculo_laboral_id: 101, horas_diarias: 4, origen: "MAESTRO", vigente_desde: "2026-01-01" }],
    });
    const fila = crearFilaBase({
      X_sueldo_ref: 615,
      Y_basico: 615,
      AJ_total_bruto: 615,
      AK_onp: 79.95,
      AQ_rem_neta: 535.05,
      neto_previo: 535.05,
      neto_total_excel: 535.05,
    });
    const res = ejecutarCalculo({ fila, vinculo, periodo: { anio: 2026, mes: 10 }, rmv: 1230 });
    expect(res.lineas.find((l) => l.codigo === "0804")?.importe).toBe(110.7);
    expect(res.lineas.find((l) => l.codigo === "0803")?.importe).toBe(3.75);
    expect(res.lineas.find((l) => l.codigo === "0805")?.importe).toBe(6.18);
    expect(res.lineas.find((l) => l.codigo === "0810")?.importe).toBe(7.34);
  });

  it("Caso 12: Cambio de seguro en noviembre -> Snapshot emitido de octubre conserva importes originales", () => {
    const vinculo = crearVinculo();
    const fila = crearFilaBase();
    const segurosOct = crearSeguros(1);
    const calcOct = ejecutarCalculo({ fila, vinculo, seguros: segurosOct });
    const snapOct = construirSnapshotBoletaR08({
      periodo: { anio: 2026, mes: 10 },
      empresa: EMPRESAS[0],
      vinculo,
      calculo: calcOct,
      seguros: segurosOct,
      rmv: 1230,
      tasaEssalud: 0.09,
      firma: null,
      version: 1,
    });

    // Cambiar seguros para noviembre (ej. 0803 sube a 4.50)
    const segurosNov: SegurosEmpresaPeriodo = { ...segurosOct, vida_ley_0803: 4.5 };
    const calcNov = ejecutarCalculo({ fila, vinculo, periodo: { anio: 2026, mes: 11 }, seguros: segurosNov });

    expect(calcNov.lineas.find((l) => l.codigo === "0803")?.importe).toBe(4.5);
    expect(snapOct.lineas.find((l) => l.codigo === "0803")?.importe).toBe(3.75);
    expect(snapOct.parametros_usados.seguros.vida_ley_0803).toBe(3.75);
  });

  it("Caso 13: Neto cero válido se emite, cese confirmado pasa a CESE_LIQUIDACION, traslado no bloquea", () => {
    // 1. Neto cero válido
    const filaCero = crearFilaBase({
      adelanto: 1070.1,
      neto_total_excel: 0,
    });
    const resCero = ejecutarCalculo({ fila: filaCero });
    expect(resCero.estado).toBe("LISTO");
    expect(resCero.totales.neto_boleta).toBe(0);

    // 2. Cese confirmado -> CESE_LIQUIDACION (fuera del lote ordinario)
    const filaCese = crearFilaBase({ observaciones: "RENUNCIA 15-10-26" });
    const resCesePend = ejecutarCalculo({ fila: filaCese });
    expect(resCesePend.estado).toBe("PENDIENTE");
    expect(resCesePend.posible_cese_detectado).toBe(true);

    const resCeseConf = ejecutarCalculo({
      fila: filaCese,
      decisiones: { cese_confirmado: true },
    });
    expect(resCeseConf.estado).toBe("CESE_LIQUIDACION");

    // 3. Traslado puro -> NO bloquea
    const filaTraslado = crearFilaBase({ observaciones: "TRASLADO DE SEDE A CALLAO" });
    const resTras = ejecutarCalculo({ fila: filaTraslado });
    expect(resTras.estado).toBe("LISTO");
    expect(resTras.posible_cese_detectado).toBe(false);
  });

  it("Caso 14: Reimportación idempotente -> Sin segundas emisiones ni pérdida de decisiones manuales", () => {
    const fila = crearFilaBase({ Q_lic_con_goce: "3 FALLECIMIENTO" });
    const hash = calcularHashDatosRelevantes(fila);
    const decisionesGuardadas: DecisionesUsuarioFila = {
      licencias_con_goce: [{ codigo_suspension: "32", dias: 3 }],
    };

    const diffIgual = compararReimportacionFila(fila, {
      id: 1,
      clave_unica: "vinculo:101",
      vinculo_laboral_id: 101,
      hash_datos_relevantes: hash,
      decisiones_json: decisionesGuardadas,
      estado: "GENERADO",
      version_vigente: 1,
    });
    expect(diffIgual.accion).toBe("SIN_CAMBIOS");
    expect(diffIgual.ya_generada).toBe(true);
    expect(diffIgual.requiere_reconfirmacion).toBe(false);
    expect(diffIgual.decisiones_resultantes).toEqual(decisionesGuardadas);

    // Si cambia un monto en la reimportación -> pide reconfirmación sin borrar decisiones previas
    const filaModificada = { ...fila, Y_basico: 1300 };
    const diffCambio = compararReimportacionFila(
      filaModificada,
      {
        id: 1,
        clave_unica: "vinculo:101",
        vinculo_laboral_id: 101,
        hash_datos_relevantes: hash,
        decisiones_json: decisionesGuardadas,
        estado: "GENERADO",
        version_vigente: 1,
      },
      fila
    );
    expect(diffCambio.accion).toBe("CAMBIO_REQUIERE_RECONFIRMACION");
    expect(diffCambio.requiere_reconfirmacion).toBe(true);
    expect(diffCambio.campos_cambiados).toContain("Y_basico");
    expect(diffCambio.decisiones_resultantes).toEqual(decisionesGuardadas);
  });
});

describe("Controles adicionales: Office Mac, saldos negativos, PLAME y PDF", () => {
  it("Office Mac con importe en Z o AD bloquea por código POR_CONFIRMAR", () => {
    const vinculo = crearVinculo({ empresa_interna_id: 3 });
    const fila = crearFilaBase({
      empresa_raw: "OFFICE MAC",
      Z_nocturno: 105,
      AJ_total_bruto: 1335,
      AK_onp: 173.55,
      AQ_rem_neta: 1161.45,
      neto_previo: 1161.45,
      neto_total_excel: 1161.45,
    });
    const res = ejecutarCalculo({ fila, vinculo });
    expect(res.estado).toBe("PENDIENTE");
    expect(res.motivos_pendientes.some((m) => m.codigo === "CONCEPTO_Z_SIN_CODIGO")).toBe(true);
  });

  it("Saldo negativo enmascarado como 0 en Excel NO se oculta y queda en revisión", () => {
    const fila = crearFilaBase({
      adelanto: 1150,
      neto_total_excel: 0, // Excel ocultó -79.90 como 0
    });
    const res = ejecutarCalculo({ fila });
    expect(res.estado).toBe("PENDIENTE");
    expect(res.totales.neto_boleta).toBe(-79.9);
    expect(res.motivos_pendientes.some((m) => m.codigo === "NETO_NEGATIVO")).toBe(true);
  });

  it("Nomenclatura PLAME conserva RUC, YYYYMM, tipo doc SUNAT y ceros iniciales", () => {
    expect(
      construirNombreArchivoPlame({
        ruc: "20545781485",
        anio: 2026,
        mes: 10,
        codigoDocumentoSunat: "01",
        numeroDocumento: "02888876",
      })
    ).toBe("20545781485_202610_01_02888876_r08.pdf");

    expect(
      construirNombreArchivoPlame({
        ruc: "20545781728",
        anio: 2026,
        mes: 10,
        codigoDocumentoSunat: "04",
        numeroDocumento: "004470061",
        version: 1,
        esVigente: false,
      })
    ).toBe("20545781728_202610_04_004470061_r08_v1.pdf");
  });

  it("Parser detecta hoja 'PLANILLA ' con espacios, variante y rechaza temporales ~$ ", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [],
      [null, "PLANILLA MENSUAL OCTUBRE 2026"],
      [],
    ]);
    // Construir encabezados en fila 3 y una fila en fila 4
    ws["B3"] = { t: "s", v: "EMPRESA PAGO" };
    ws["C3"] = { t: "s", v: "APELLIDOS Y NOMBRES" };
    ws["D3"] = { t: "s", v: "DOCUMENTO" };
    ws["AJ3"] = { t: "s", v: "TOTAL REM. BRUTA" };
    ws["AT3"] = { t: "s", v: "ASISTENCIA PERFECTA" };
    ws["AU3"] = { t: "s", v: "ALIMENTACIÓN" };
    ws["AV3"] = { t: "s", v: "NETO" };
    ws["BB3"] = { t: "s", v: "NETO TOTAL" };

    ws["B4"] = { t: "s", v: "GRUPO BAX " };
    ws["C4"] = { t: "s", v: "PEREZ LOPEZ JUAN" };
    ws["D4"] = { t: "s", v: "03892222" };
    ws["Y4"] = { t: "n", v: 1230 };
    ws["AJ4"] = { t: "n", v: 1230 };
    ws["AQ4"] = { t: "n", v: 1070.1 };
    ws["AR4"] = { t: "n", v: 100 };
    ws["AT4"] = { t: "n", v: 50 };
    ws["AV4"] = { t: "n", v: 1220.1 };
    ws["BB4"] = { t: "n", v: 1220.1 };
    ws["!ref"] = "A1:BN10";

    XLSX.utils.book_append_sheet(wb, ws, "PLANILLA ");
    const parsed = parsearWorkbookPlanilla(wb, { anio: 2026, mes: 10 }, "10. P. FDM OCT 2026.xlsx");
    expect(parsed.ok).toBe(true);
    expect(parsed.variante).toBe("NUEVA_ASISTENCIA_PERFECTA");
    expect(parsed.periodo_coincide).toBe(true);
    expect(parsed.filas).toHaveLength(1);
    expect(parsed.filas[0].documento_raw).toBe("03892222");

    const parsedTemp = parsearWorkbookPlanilla(wb, { anio: 2026, mes: 10 }, "~$10. P. FDM OCT 2026.xlsx");
    expect(parsedTemp.ok).toBe(false);
  });

  it("Genera PDF A4 horizontal R08 sin errores y con tamaño razonable", () => {
    const vinculo = crearVinculo({ fecha_ingreso: "2026-09-08" });
    const fila = crearFilaBase({
      fila_excel: 107,
      fecha_ingreso_raw: "2026-09-08",
      X_sueldo_ref: 1130,
      Y_basico: 866.33,
      AJ_total_bruto: 866.33,
      AK_onp: 112.62,
      AQ_rem_neta: 753.71,
      AR_movilidad: 61.33,
      neto_previo: 815.04,
      adelanto: 200.0,
      neto_total_excel: 615.04,
    });
    const seguros = crearSeguros(1);
    const calc = ejecutarCalculo({ fila, periodo: { anio: 2026, mes: 9 }, vinculo, rmv: 1130 });
    const snap = construirSnapshotBoletaR08({
      periodo: { anio: 2026, mes: 9 },
      empresa: EMPRESAS[0],
      vinculo,
      calculo: calc,
      seguros,
      rmv: 1130,
      tasaEssalud: 0.09,
      firma: null,
      version: 1,
    });
    const pdf = generarPdfBoletaIndividual(snap, null);
    expect(pdf.getNumberOfPages()).toBe(1);
    const arr = pdf.output("arraybuffer");
    expect(arr.byteLength).toBeGreaterThan(1500);
  });

  it("Vinculación manual autorizada resuelve DNI mal digitado en Excel dentro de la misma empresa y rechaza otra empresa", () => {
    const vinculoReal = crearVinculo(); // Doc real 17443266 en Grupo Bax (id=1)
    const filaDniErrado = crearFilaBase({
      fila_excel: 467,
      documento_raw: "21130927", // DNI mal digitado en Excel
    });

    // Sin vinculación manual -> NO_ENCONTRADO
    const vincAuto = vincularFilasConMaestros(
      [filaDniErrado],
      EMPRESAS,
      [vinculoReal],
      { anio: 2026, mes: 10 }
    ).get(467)!;
    expect(vincAuto.estado_vinculacion).toBe("NO_ENCONTRADO");

    // Con vinculación manual a vínculo de la misma empresa -> VINCULADO y usa DNI oficial del maestro en snapshot/PLAME
    const manualMap = new Map<number, number>([[467, vinculoReal.id]]);
    const vincManual = vincularFilasConMaestros(
      [filaDniErrado],
      EMPRESAS,
      [vinculoReal],
      { anio: 2026, mes: 10 },
      undefined,
      manualMap
    ).get(467)!;
    expect(vincManual.estado_vinculacion).toBe("VINCULADO");
    expect(vincManual.vinculado_manualmente).toBe(true);

    const calc = calcularFilaR08({
      fila: filaDniErrado,
      variante: "NUEVA_ASISTENCIA_PERFECTA",
      periodo: { anio: 2026, mes: 10 },
      vinculacion: vincManual,
      decisiones: { vinculo_laboral_id_manual: vinculoReal.id },
      parametros: crearParametros(1230),
      conceptosEmpresa: CONCEPTOS_EMPRESA,
      segurosEmpresa: crearSeguros(1),
    });
    expect(calc.estado).toBe("LISTO");

    const snap = construirSnapshotBoletaR08({
      periodo: { anio: 2026, mes: 10 },
      empresa: EMPRESAS[0],
      vinculo: vinculoReal,
      calculo: calc,
      seguros: crearSeguros(1),
      rmv: 1230,
      tasaEssalud: 0.09,
      firma: null,
      version: 1,
    });
    expect(snap.trabajador.numero_documento).toBe("17443266");
    expect(snap.nombre_archivo_plame).toBe("20545781485_202610_01_17443266_r08.pdf");

    // Intentar vincular manualmente a un vínculo de OTRA empresa (Bax S.A.C. id=2) -> rechazado
    const vinculoOtraEmp = crearVinculo({ id: 999, empresa_interna_id: 2 });
    const vincRechazada = vincularFilasConMaestros(
      [filaDniErrado],
      EMPRESAS,
      [vinculoOtraEmp],
      { anio: 2026, mes: 10 },
      undefined,
      new Map<number, number>([[467, 999]])
    ).get(467)!;
    expect(vincRechazada.estado_vinculacion).toBe("NO_ENCONTRADO");
    expect(vincRechazada.motivos.some((m) => m.codigo === "VINC_MANUAL_OTRA_EMPRESA")).toBe(true);
  });
});
