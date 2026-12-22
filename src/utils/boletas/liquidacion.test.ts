import { describe, expect, it } from "vitest";
import { calcularFilaR08 } from "./calculator";
import {
  DEFAULT_CATALOGO_CONCEPTOS,
  DEFAULT_CATALOGO_SUSPENSIONES,
} from "./constants";
import {
  calcularDiasComerciales30,
  calcularLiquidacion,
  construirIntegracionR08DesdeLiquidacion,
  contarMesesCalendarioCompletos,
} from "./liquidacionCalculator";
import { vincularFilasConMaestros } from "./matcher";
import { montoALetrasSoles } from "./numeroALetrasSoles";
import { construirSnapshotBoletaR08 } from "./snapshotBuilder";
import type {
  ConceptoEmpresaConfig,
  EmpresaMaestro,
  FilaExcelCompact,
  InputsLiquidacion,
  ParametrosPeriodoConfig,
  SegurosEmpresaPeriodo,
  VinculoMaestro,
} from "./types";

const BAX_EMP: EmpresaMaestro = {
  id: 2,
  ruc: "20545781728",
  razon_social: "BAX S.A.C.",
  aliases_planilla: ["BAX SAC"],
};

const CONCEPTOS_BAX: ConceptoEmpresaConfig[] = [
  { empresa_interna_id: 2, clave_origen: "Z_NOCTURNO", codigo: "1004", nombre_boleta: "BONIFICACIÓN NOCTURNA", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 2, clave_origen: "AD_SERV_ESP", codigo: "1005", nombre_boleta: "SERVICIO ESPECIAL REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 2, clave_origen: "AG_REINTEGRO", codigo: "1001", nombre_boleta: "REINTEGRO REMUNERATIVO", afecto_essalud: true, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
  { empresa_interna_id: 2, clave_origen: "AS_BONO_EXT", codigo: "1006", nombre_boleta: "BONIFICACION EXTRAORDINARIA NO REMUNERATIVA", afecto_essalud: false, estado: "CONFIRMADO", vigente_desde: "2026-01-01" },
];

const SEGUROS_BAX: SegurosEmpresaPeriodo = {
  empresa_interna_id: 2,
  vida_ley_0803: 3.72,
  sctr_pension_0805: 6.49,
  sctr_salud_0810: 7.93,
  confirmado: true,
};

const PARAMETROS_SET2026: ParametrosPeriodoConfig = {
  rmv: 1130,
  tasa_essalud: 0.09,
  basico_referencia_jornada: 1130,
  feriados_mes: [],
  catalogo_conceptos: DEFAULT_CATALOGO_CONCEPTOS,
  catalogo_suspensiones: DEFAULT_CATALOGO_SUSPENSIONES,
};

function crearInputsMarquezado(
  overrides?: Partial<InputsLiquidacion>
): InputsLiquidacion {
  return {
    fecha_inicio: "2026-06-10",
    fecha_cese: "2026-09-10",
    regimen_tipo: "GENERAL",
    motivo_cese: "Renuncia",
    sueldo_basico: 1300,
    asignacion_familiar: 113,
    ultima_gratificacion_percibida: 0,
    meses_variables: [],
    faltas_total_vinculo: 5,
    faltas_semestre_cts: 5,
    dias_vacaciones_anios_anteriores: 0,
    faltas_periodo_vacaciones: 5,
    intereses_cts: 0,
    ajustes: [],
    codigo_tasa_pension: "INTM",
    tasa_pension_nombre: "INTEGRA",
    tasa_pension_tipo: "AFP",
    tasa_aporte: 0.1,
    tasa_comision: 0,
    tasa_prima: 0.0137,
    tasa_total: 0.1137,
    integrar_en_r08: true,
    ...overrides,
  };
}

describe("Motor de Liquidaciones de Beneficios Sociales e Integración R08", () => {
  it("Caso real Marquezado Navarro (ejemplo liquidacion..xlsx + Boleta R08 BAJA) cuadra al céntimo en ambos documentos", () => {
    // 1. Verificar días comerciales 30 y meses completos grati
    expect(calcularDiasComerciales30("2026-06-10", "2026-09-10")).toBe(91);
    expect(contarMesesCalendarioCompletos("2026-07-01", "2026-09-10")).toBe(2);

    // 2. Calcular Liquidación
    const inputs = crearInputsMarquezado();
    const resLiq = calcularLiquidacion(inputs);

    expect(resLiq.aplica_beneficios).toBe(true);
    expect(resLiq.total_dias_comerciales).toBe(91);
    expect(resLiq.dias_efectivos_laborados).toBe(86);
    expect(resLiq.tiempo_computable).toEqual({ anios: 0, meses: 2, dias: 26 });

    expect(resLiq.rem_computable_cts).toBe(1413);
    expect(resLiq.rem_computable_vacaciones).toBe(1413);
    expect(resLiq.rem_computable_gratificacion).toBe(1413);

    // 1° CTS
    expect(resLiq.cts.base_imponible).toBe(337.55);
    expect(resLiq.cts.neto).toBe(337.55);

    // 2° Vacaciones Truncas
    expect(resLiq.vacaciones.meses).toBe(2);
    expect(resLiq.vacaciones.dias).toBe(26);
    expect(resLiq.vacaciones.bruto_meses).toBe(235.5);
    expect(resLiq.vacaciones.bruto_dias).toBe(102.05);
    expect(resLiq.vacaciones.base_imponible).toBe(337.55);
    expect(resLiq.vacaciones.descuento_total).toBe(38.38);
    expect(resLiq.vacaciones.neto).toBe(299.17);

    // 3° Gratificación Trunca + 9%
    expect(resLiq.gratificacion.meses_completos).toBe(2);
    expect(resLiq.gratificacion.base_gratificacion).toBe(471);
    expect(resLiq.gratificacion.bonificacion_extraordinaria).toBe(42.39);
    expect(resLiq.gratificacion.neto).toBe(513.39);

    // Total a pagar y texto en letras
    expect(resLiq.total_a_pagar).toBe(1150.11);
    expect(resLiq.total_en_letras).toBe("MIL CIENTO CINCUENTA CON 11/100 SOLES");

    // 3. Integración automática a Boleta R08 del mes de cese (09/2026)
    const integracion = construirIntegracionR08DesdeLiquidacion({
      liquidacionId: 1,
      version: 1,
      inputs,
      resultado: resLiq,
    });

    const vinculo: VinculoMaestro = {
      id: 77,
      persona_id: 77,
      empresa_interna_id: 2,
      tipo_trabajador_nombre: "OBRERO",
      cargo_nombre: "OPERARIO DE LIMPIEZA INDUSTRIAL",
      regimen_laboral_nombre: "Régimen General",
      dias_vacaciones_anual: 30,
      fecha_ingreso: "2026-06-10",
      fecha_cese: "2026-09-10",
      estado: "Inactivo",
      sueldo_basico: 1300,
      persona: {
        id: 77,
        tipo_documento_id: 1,
        tipo_documento_codigo: "DNI",
        tipo_documento_sunat: "01",
        numero_documento: "61145341",
        nombres: "VICTOR DANIEL",
        apellidos: "MARQUEZADO NAVARRO",
        sistema_pension_id: 2,
        sistema_pension_nombre: "AFP INTEGRA",
        sistema_pension_boleta: "SPP INTEGRA",
        sistema_pension_tipo: "AFP",
        sistema_pension_aliases: ["INTM", "INTF"],
        codigo_cuss_afp: "689911VMNQA5",
        condicion_domicilio: "Domiciliado",
        otros_empleadores_quinta: false,
      },
    };

    const filaPlanilla: FilaExcelCompact = {
      fila_excel: 200,
      empresa_raw: "BAX SAC",
      nombre_raw: "MARQUEZADO NAVARRO VICTOR DANIEL",
      documento_raw: "61145341",
      fecha_ingreso_raw: "2026-06-10",
      T_fi: 4,
      W_dias_base30: 5.33,
      X_sueldo_ref: 1300,
      Y_basico: 231.11,
      AA_asig_familiar: 113.0,
      AF_feriados: 86.66,
      AJ_total_bruto: 430.77,
      AL_afp_codigo: "INTM",
      AM_comision_afp: 0,
      AN_prima_afp: 5.901549,
      AO_aporte_afp: 43.077,
      AP_quinta: 0,
      AQ_rem_neta: 381.79,
      AS_serv_esp_no_rem: 18.21,
      neto_previo: 400.0,
      adelanto: 400.0,
      neto_total_excel: 0,
      observaciones: "RENUNCIA 10-09",
    };

    const vincMap = vincularFilasConMaestros([filaPlanilla], [BAX_EMP], [vinculo], {
      anio: 2026,
      mes: 9,
    });
    const calcR08 = calcularFilaR08({
      fila: filaPlanilla,
      variante: "NUEVA_ASISTENCIA_PERFECTA",
      periodo: { anio: 2026, mes: 9 },
      vinculacion: vincMap.get(200)!,
      decisiones: {
        liquidacion_aprobada: integracion,
        horas_ordinarias_override: 48,
      },
      parametros: PARAMETROS_SET2026,
      conceptosEmpresa: CONCEPTOS_BAX,
      segurosEmpresa: SEGUROS_BAX,
    });

    expect(calcR08.estado).toBe("LISTO");
    expect(calcR08.jornada.dias_intervalo).toBe(10);
    expect(calcR08.jornada.dias_laborados).toBe(6);
    expect(calcR08.jornada.dias_no_laborados).toBe(4);
    expect(calcR08.lineas.find((l) => l.codigo === "0114")?.importe).toBe(337.55);
    expect(calcR08.lineas.find((l) => l.codigo === "0313")?.importe).toBe(42.39);
    expect(calcR08.lineas.find((l) => l.codigo === "0407")?.importe).toBe(471);
    expect(calcR08.lineas.find((l) => l.codigo === "0904")?.importe).toBe(337.55);
    expect(calcR08.lineas.find((l) => l.codigo === "0606")?.importe).toBe(10.53);
    expect(calcR08.lineas.find((l) => l.codigo === "0608")?.importe).toBe(76.83);
    expect(calcR08.lineas.find((l) => l.codigo === "0804")?.importe).toBe(101.7);
    expect(calcR08.totales.neto_boleta).toBe(1150.11);

    const snap = construirSnapshotBoletaR08({
      periodo: { anio: 2026, mes: 9 },
      empresa: BAX_EMP,
      vinculo,
      calculo: calcR08,
      seguros: SEGUROS_BAX,
      rmv: 1130,
      tasaEssalud: 0.09,
      firma: null,
      version: 1,
      esBaja: true,
    });
    expect(snap.trabajador.situacion).toBe("BAJA");
  });

  it("Menos de 1 mes (< 30 días efectivos) -> no corresponde CTS, Vacaciones ni Gratificación", () => {
    const res = calcularLiquidacion(
      crearInputsMarquezado({
        fecha_inicio: "2026-09-01",
        fecha_cese: "2026-09-20",
        faltas_total_vinculo: 0,
      })
    );
    expect(res.aplica_beneficios).toBe(false);
    expect(res.cts.neto).toBe(0);
    expect(res.vacaciones.neto).toBe(0);
    expect(res.gratificacion.neto).toBe(0);
    expect(res.total_a_pagar).toBe(0);
  });

  it("Régimen Especial (Pequeña Empresa) aplica /24 en CTS y Vacaciones y /12 en Gratificación Trunca", () => {
    const res = calcularLiquidacion(
      crearInputsMarquezado({
        regimen_tipo: "ESPECIAL",
      })
    );
    // Exactamente la mitad de General (337.55 / 2 = 168.78; 471 / 2 = 235.50)
    expect(res.cts.base_imponible).toBe(168.78);
    expect(res.vacaciones.base_imponible).toBe(168.78);
    expect(res.gratificacion.base_gratificacion).toBe(235.5);
    expect(res.gratificacion.bonificacion_extraordinaria).toBe(21.2);
  });

  it("Regularidad de Horas Extras y Nocturnidad (solo si >= 3 meses en últimos 6, suma/6) y 1/6 grati solo para CTS", () => {
    // Caso A: solo 2 meses con HE -> promedio 0; 3 meses con Nocturnidad (100+200+300=600) -> 600/6 = 100; Grati 1200 -> 1/6 = 200 solo en CTS
    const res = calcularLiquidacion(
      crearInputsMarquezado({
        ultima_gratificacion_percibida: 1200,
        meses_variables: [
          { anio: 2026, mes: 4, etiqueta: "2026-04", horas_extras: 120, nocturnidad: 100, faltas_dias: 0, origen: "PLANILLA" },
          { anio: 2026, mes: 5, etiqueta: "2026-05", horas_extras: 0, nocturnidad: 0, faltas_dias: 0, origen: "PLANILLA" },
          { anio: 2026, mes: 6, etiqueta: "2026-06", horas_extras: 180, nocturnidad: 200, faltas_dias: 0, origen: "PLANILLA" },
          { anio: 2026, mes: 7, etiqueta: "2026-07", horas_extras: 0, nocturnidad: 0, faltas_dias: 0, origen: "PLANILLA" },
          { anio: 2026, mes: 8, etiqueta: "2026-08", horas_extras: 0, nocturnidad: 300, faltas_dias: 0, origen: "PLANILLA" },
          { anio: 2026, mes: 9, etiqueta: "2026-09", horas_extras: 0, nocturnidad: 0, faltas_dias: 0, origen: "PLANILLA" },
        ],
      })
    );

    expect(res.meses_con_he).toBe(2);
    expect(res.promedio_he).toBe(0);
    expect(res.meses_con_nocturnidad).toBe(3);
    expect(res.promedio_nocturnidad).toBe(100);
    expect(res.sexto_gratificacion).toBe(200);
    // RC Vacaciones y Gratificación = 1300 + 113 + 0 + 100 = 1513 (sin 1/6 grati)
    expect(res.rem_computable_vacaciones).toBe(1513);
    expect(res.rem_computable_gratificacion).toBe(1513);
    // RC CTS = 1513 + 200 = 1713
    expect(res.rem_computable_cts).toBe(1713);
  });

  it("Suma saldo de vacaciones de años anteriores + ajustes manuales de liquidación", () => {
    const res = calcularLiquidacion(
      crearInputsMarquezado({
        dias_vacaciones_anios_anteriores: 30, // 1 año completo adicional en Régimen General
        ajustes: [
          { descripcion: "Descuento adelanto excedido", tipo: "DESCUENTO", monto: 150.11 },
        ],
      })
    );
    expect(res.vacaciones.anios).toBe(1);
    expect(res.vacaciones.meses).toBe(2);
    expect(res.vacaciones.dias).toBe(26);
    expect(res.vacaciones.bruto_anios).toBe(1413);
    expect(res.total_otros_descuentos).toBe(150.11);
  });

  it("Convierte importes a letras en formato oficial de soles", () => {
    expect(montoALetrasSoles(1150.11)).toBe("MIL CIENTO CINCUENTA CON 11/100 SOLES");
    expect(montoALetrasSoles(0)).toBe("CERO CON 00/100 SOLES");
    expect(montoALetrasSoles(2345.05)).toBe("DOS MIL TRESCIENTOS CUARENTA Y CINCO CON 05/100 SOLES");
  });
});
