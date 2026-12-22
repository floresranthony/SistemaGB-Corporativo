import Decimal from "decimal.js";
import { diasEnMes, formatIsoDate, MESES_ES } from "./constants";
import { montoALetrasSoles } from "./numeroALetrasSoles";
import type {
  InputsLiquidacion,
  LiquidacionIntegradaR08,
  ResultadoLiquidacion,
  TasaPensionVigencia,
} from "./types";

function parseIsoParts(iso: string): { y: number; m: number; d: number } {
  const match = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return { y: 2026, m: 1, d: 1 };
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/**
 * Calcula días entre dos fechas en base comercial peruana de 30 días por mes (360 días/año).
 * Ejemplo verificado: 2026-06-10 a 2026-09-10 -> Jun(21) + Jul(30) + Ago(30) + Set(10) = 91 días.
 */
export function calcularDiasComerciales30(
  fechaInicioIso: string,
  fechaFinIso: string
): number {
  if (!fechaInicioIso || !fechaFinIso || fechaFinIso < fechaInicioIso) {
    return 0;
  }
  const ini = parseIsoParts(fechaInicioIso);
  const fin = parseIsoParts(fechaFinIso);

  const diasMesIni = diasEnMes(ini.y, ini.m);
  const diasMesFin = diasEnMes(fin.y, fin.m);

  // Mismo mes y año
  if (ini.y === fin.y && ini.m === fin.m) {
    if (ini.d === 1 && fin.d >= diasMesFin) return 30;
    return Math.min(30, fin.d - ini.d + 1);
  }

  // Mes inicial (en base 30)
  const dIni = ini.d === 1 ? 30 : Math.max(1, 30 - ini.d + 1);

  // Meses intermedios completos
  const mesesTotales = (fin.y - ini.y) * 12 + (fin.m - ini.m);
  const mesesIntermedios = Math.max(0, mesesTotales - 1);

  // Mes final (en base 30)
  const dFin = fin.d >= diasMesFin ? 30 : Math.min(30, fin.d);

  return dIni + mesesIntermedios * 30 + dFin;
}

export function descomponerDiasBase30(totalDias: number): {
  anios: number;
  meses: number;
  dias: number;
} {
  const safe = Math.max(0, Math.round(totalDias));
  const anios = Math.floor(safe / 360);
  const remAnios = safe - anios * 360;
  const meses = Math.floor(remAnios / 30);
  const dias = remAnios - meses * 30;
  return { anios, meses, dias };
}

/**
 * Inicio del semestre de CTS (1 de mayo o 1 de noviembre) vigente a la fecha de cese.
 */
export function obtenerInicioSemestreCts(fechaCeseIso: string): string {
  const { y, m } = parseIsoParts(fechaCeseIso);
  if (m >= 5 && m <= 10) return `${y}-05-01`;
  if (m >= 11) return `${y}-11-01`;
  return `${y - 1}-11-01`;
}

/**
 * Inicio del semestre de Gratificación (1 de enero o 1 de julio) vigente a la fecha de cese.
 */
export function obtenerInicioSemestreGratificacion(fechaCeseIso: string): string {
  const { y, m } = parseIsoParts(fechaCeseIso);
  return m <= 6 ? `${y}-01-01` : `${y}-07-01`;
}

/**
 * Último aniversario de ingreso <= fecha de cese (para inicio del periodo vacacional trunco).
 */
export function obtenerInicioAnioVacacionalTrunco(
  fechaInicioIso: string,
  fechaCeseIso: string
): string {
  const ini = parseIsoParts(fechaInicioIso);
  const fin = parseIsoParts(fechaCeseIso);
  if (fechaCeseIso < fechaInicioIso) return fechaInicioIso;

  let anivY = fin.y;
  const maxDayThisYear = diasEnMes(anivY, ini.m);
  let cand = formatIsoDate(anivY, ini.m, Math.min(ini.d, maxDayThisYear));
  if (cand > fechaCeseIso) {
    anivY = fin.y - 1;
    const maxDayPrev = diasEnMes(anivY, ini.m);
    cand = formatIsoDate(anivY, ini.m, Math.min(ini.d, maxDayPrev));
  }
  return cand < fechaInicioIso ? fechaInicioIso : cand;
}

/**
 * Cuenta únicamente meses calendario completos trabajados dentro de [desdeIso, hastaIso].
 * Un mes cuenta si el trabajador estuvo cubierto desde el día 1 hasta el último día de ese mes.
 */
export function contarMesesCalendarioCompletos(
  desdeIso: string,
  hastaIso: string
): number {
  if (!desdeIso || !hastaIso || hastaIso < desdeIso) return 0;
  const ini = parseIsoParts(desdeIso);
  const fin = parseIsoParts(hastaIso);

  let count = 0;
  let y = ini.y;
  let m = ini.m;

  while (y < fin.y || (y === fin.y && m <= fin.m)) {
    const firstDay = formatIsoDate(y, m, 1);
    const lastDay = formatIsoDate(y, m, diasEnMes(y, m));
    if (desdeIso <= firstDay && hastaIso >= lastDay) {
      count++;
    }
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return count;
}

export function formatearFechaLargaEs(iso: string): string {
  const { y, m, d } = parseIsoParts(iso);
  const mesNombre = MESES_ES[m - 1] || "";
  return `${String(d).padStart(2, "0")} DE ${mesNombre} DEL ${y}`;
}

export function resolverTasaPensionVigente(
  codigoRegimen: string,
  fechaIso: string,
  tasas: TasaPensionVigencia[]
): TasaPensionVigencia | null {
  const norm = (codigoRegimen || "").trim().toUpperCase();
  const matches = tasas.filter(
    (t) =>
      t.codigo_regimen.trim().toUpperCase() === norm &&
      t.vigente_desde <= fechaIso &&
      (!t.vigente_hasta || t.vigente_hasta >= fechaIso)
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
  return matches[0];
}

export function calcularLiquidacion(inputs: InputsLiquidacion): ResultadoLiquidacion {
  const d = (v: number | null | undefined) =>
    new Decimal(Number.isFinite(Number(v)) ? Number(v) : 0);

  const esEspecial = inputs.regimen_tipo === "ESPECIAL";
  const divAnual = esEspecial ? 24 : 12; // 12 General, 24 Especial (mitad)
  const divGrati = esEspecial ? 12 : 6; // 6 General, 12 Especial (mitad)
  const factorAnioVac = esEspecial ? 0.5 : 1; // 1 sueldo por año General, 0.5 Especial

  // 1. Tiempo computable total (base comercial 30 días/mes)
  const totalDiasComerciales = calcularDiasComerciales30(
    inputs.fecha_inicio,
    inputs.fecha_cese
  );
  const diasNoLaborados = Math.max(0, Math.round(inputs.faltas_total_vinculo || 0));
  const diasEfectivos = Math.max(0, totalDiasComerciales - diasNoLaborados);
  const tiempoComputable = descomponerDiasBase30(diasEfectivos);

  // Regla confirmada: < 1 mes (< 30 días efectivos) -> NO corresponde liquidación de beneficios sociales
  const aplicaBeneficios = diasEfectivos >= 30;

  // 2. Promedios variables de últimos 6 meses (regularidad >= 3 meses -> suma / 6)
  const ultimos6 = (inputs.meses_variables || []).slice(0, 6);
  const mesesConHE = ultimos6.filter((m) => Number(m.horas_extras || 0) > 0).length;
  const sumaHE = ultimos6.reduce(
    (acc, m) => acc.plus(d(m.horas_extras)),
    new Decimal(0)
  );
  const promedioHE =
    mesesConHE >= 3 ? sumaHE.div(6).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0);

  const mesesConNoct = ultimos6.filter((m) => Number(m.nocturnidad || 0) > 0).length;
  const sumaNoct = ultimos6.reduce(
    (acc, m) => acc.plus(d(m.nocturnidad)),
    new Decimal(0)
  );
  const promedioNoct =
    mesesConNoct >= 3
      ? sumaNoct.div(6).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0);

  const basico = d(inputs.sueldo_basico);
  const asigFam = d(inputs.asignacion_familiar);
  const sextoGrati = d(inputs.ultima_gratificacion_percibida).gt(0)
    ? d(inputs.ultima_gratificacion_percibida)
        .div(6)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : new Decimal(0);

  // Separación exacta confirmada: 1/6 de gratificación percibida suma SOLO para CTS
  const rcVac = basico.plus(asigFam).plus(promedioHE).plus(promedioNoct);
  const rcGrat = rcVac;
  const rcCts = rcVac.plus(sextoGrati);

  // 3. Periodos de cálculo
  const inicioSemCts = obtenerInicioSemestreCts(inputs.fecha_cese);
  const ctsDesde =
    inputs.fecha_inicio > inicioSemCts ? inputs.fecha_inicio : inicioSemCts;

  const inicioAnioVac = obtenerInicioAnioVacacionalTrunco(
    inputs.fecha_inicio,
    inputs.fecha_cese
  );
  const vacDesde =
    inputs.dias_vacaciones_anios_anteriores > 0
      ? inputs.fecha_inicio
      : inicioAnioVac;

  const inicioSemGrati = obtenerInicioSemestreGratificacion(inputs.fecha_cese);
  const gratiDesde =
    inputs.fecha_inicio > inicioSemGrati ? inputs.fecha_inicio : inicioSemGrati;

  // 4. Ajustes manuales (siempre se permiten incluso si < 1 mes, ej. descuento de saldo de planilla)
  let totalOtrosIngresos = new Decimal(0);
  let totalOtrosDescuentos = new Decimal(0);
  for (const aj of inputs.ajustes || []) {
    const val = d(aj.monto);
    if (val.lte(0)) continue;
    if (aj.tipo === "INGRESO") totalOtrosIngresos = totalOtrosIngresos.plus(val);
    else totalOtrosDescuentos = totalOtrosDescuentos.plus(val);
  }

  if (!aplicaBeneficios) {
    const totalSinBen = Decimal.max(
      0,
      totalOtrosIngresos.minus(totalOtrosDescuentos)
    ).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    return {
      aplica_beneficios: false,
      motivo_no_aplica: `Tiempo efectivo laborado (${diasEfectivos} días) es menor a 1 mes (30 días): no corresponde liquidación de CTS, Vacaciones ni Gratificación trunca.`,
      total_dias_comerciales: totalDiasComerciales,
      dias_no_laborados: diasNoLaborados,
      dias_efectivos_laborados: diasEfectivos,
      tiempo_computable: tiempoComputable,
      meses_con_he: mesesConHE,
      promedio_he: promedioHE.toNumber(),
      meses_con_nocturnidad: mesesConNoct,
      promedio_nocturnidad: promedioNoct.toNumber(),
      sexto_gratificacion: sextoGrati.toNumber(),
      rem_computable_cts: rcCts.toDecimalPlaces(2).toNumber(),
      rem_computable_vacaciones: rcVac.toDecimalPlaces(2).toNumber(),
      rem_computable_gratificacion: rcGrat.toDecimalPlaces(2).toNumber(),
      cts: {
        periodo_desde: ctsDesde,
        periodo_hasta: inputs.fecha_cese,
        dias_computables: 0,
        meses: 0,
        dias: 0,
        base_imponible: 0,
        intereses: 0,
        neto: 0,
      },
      vacaciones: {
        periodo_desde: vacDesde,
        periodo_hasta: inputs.fecha_cese,
        anios: 0,
        meses: 0,
        dias: 0,
        bruto_anios: 0,
        bruto_meses: 0,
        bruto_dias: 0,
        base_imponible: 0,
        descuento_anios: 0,
        descuento_meses: 0,
        descuento_dias: 0,
        descuento_total: 0,
        desglose_pension: {
          onp_0607: 0,
          afp_comision_0601: 0,
          afp_prima_0606: 0,
          afp_aporte_0608: 0,
        },
        neto_anios: 0,
        neto_meses: 0,
        neto_dias: 0,
        neto: 0,
      },
      gratificacion: {
        periodo_desde: gratiDesde,
        periodo_hasta: inputs.fecha_cese,
        meses_completos: 0,
        base_gratificacion: 0,
        bonificacion_extraordinaria: 0,
        neto: 0,
      },
      total_otros_ingresos: totalOtrosIngresos.toDecimalPlaces(2).toNumber(),
      total_otros_descuentos: totalOtrosDescuentos.toDecimalPlaces(2).toNumber(),
      total_a_pagar: totalSinBen.toNumber(),
      total_en_letras: montoALetrasSoles(totalSinBen.toNumber()),
    };
  }

  // 5. 1° CTS TRUNCA (0904)
  const ctsDiasBrutos = calcularDiasComerciales30(ctsDesde, inputs.fecha_cese);
  const ctsDiasComp = Math.max(0, ctsDiasBrutos - Math.max(0, Math.round(inputs.faltas_semestre_cts || 0)));
  const ctsMeses = Math.floor(ctsDiasComp / 30);
  const ctsDias = ctsDiasComp % 30;

  const ctsBaseExacta = rcCts
    .times(ctsMeses)
    .div(divAnual)
    .plus(rcCts.times(ctsDias).div(divAnual * 30));
  const ctsBase = ctsBaseExacta.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const ctsIntereses = d(inputs.intereses_cts).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const ctsNeto = ctsBase.plus(ctsIntereses).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  // 6. 2° VACACIONES TRUNCAS (0114) = saldo días de años anteriores + periodo trunco del año en curso
  const vacDiasTruncosBrutos = calcularDiasComerciales30(
    inicioAnioVac,
    inputs.fecha_cese
  );
  const vacDiasTruncosNetos = Math.max(
    0,
    vacDiasTruncosBrutos - Math.max(0, Math.round(inputs.faltas_periodo_vacaciones || 0))
  );

  // Convertir días de vacaciones pendientes de años anteriores a días equivalentes de servicio (360/30 = 12 General; 360/15 = 24 Especial)
  const factorServicioPorDiaVac = esEspecial ? 24 : 12;
  const diasServicioAnteriores = Math.round(
    Math.max(0, inputs.dias_vacaciones_anios_anteriores || 0) * factorServicioPorDiaVac
  );

  const vacDesc = descomponerDiasBase30(diasServicioAnteriores + vacDiasTruncosNetos);

  const vacBrutoAnios = rcVac
    .times(vacDesc.anios)
    .times(factorAnioVac)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const vacBrutoMeses = rcVac
    .div(divAnual)
    .times(vacDesc.meses)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const vacBrutoDias = rcVac
    .div(divAnual)
    .div(30)
    .times(vacDesc.dias)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const vacBaseImponible = vacBrutoAnios
    .plus(vacBrutoMeses)
    .plus(vacBrutoDias)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const tasaTotal = d(inputs.tasa_total);
  const descAnios = vacBrutoAnios.times(tasaTotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const descMeses = vacBrutoMeses.times(tasaTotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const descDias = vacBrutoDias.times(tasaTotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const descTotal = descAnios.plus(descMeses).plus(descDias).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const netoAnios = vacBrutoAnios.minus(descAnios).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const netoMeses = vacBrutoMeses.minus(descMeses).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const netoDias = vacBrutoDias.minus(descDias).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const vacNeto = vacBaseImponible.minus(descTotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  // Desglose pensionario exacto (4 decimales para sumar con precisión al R08)
  let onp0607 = new Decimal(0);
  let afpCom0601 = new Decimal(0);
  let afpPrima0606 = new Decimal(0);
  let afpAporte0608 = new Decimal(0);

  if (inputs.tasa_pension_tipo === "ONP") {
    onp0607 = vacBaseImponible.times(d(inputs.tasa_aporte)).toDecimalPlaces(4);
  } else if (inputs.tasa_pension_tipo === "AFP") {
    afpCom0601 = vacBaseImponible.times(d(inputs.tasa_comision)).toDecimalPlaces(4);
    afpPrima0606 = vacBaseImponible.times(d(inputs.tasa_prima)).toDecimalPlaces(4);
    afpAporte0608 = vacBaseImponible.times(d(inputs.tasa_aporte)).toDecimalPlaces(4);
  }

  // 7. 3° GRATIFICACIÓN TRUNCA (0407) + BONIFICACIÓN EXTRAORDINARIA 9% (0313)
  const mesesGrati =
    inputs.meses_grati_completos_override !== undefined &&
    inputs.meses_grati_completos_override !== null
      ? Math.max(0, Math.round(inputs.meses_grati_completos_override))
      : contarMesesCalendarioCompletos(gratiDesde, inputs.fecha_cese);

  const gratiBase = rcGrat
    .div(divGrati)
    .times(mesesGrati)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const bonifExtraord = gratiBase
    .times(0.09)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const gratiNeto = gratiBase.plus(bonifExtraord).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  // 8. Total a Pagar
  const totalAPagar = ctsNeto
    .plus(vacNeto)
    .plus(gratiNeto)
    .plus(totalOtrosIngresos)
    .minus(totalOtrosDescuentos)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    aplica_beneficios: true,
    motivo_no_aplica: null,
    total_dias_comerciales: totalDiasComerciales,
    dias_no_laborados: diasNoLaborados,
    dias_efectivos_laborados: diasEfectivos,
    tiempo_computable: tiempoComputable,
    meses_con_he: mesesConHE,
    promedio_he: promedioHE.toNumber(),
    meses_con_nocturnidad: mesesConNoct,
    promedio_nocturnidad: promedioNoct.toNumber(),
    sexto_gratificacion: sextoGrati.toNumber(),
    rem_computable_cts: rcCts.toDecimalPlaces(2).toNumber(),
    rem_computable_vacaciones: rcVac.toDecimalPlaces(2).toNumber(),
    rem_computable_gratificacion: rcGrat.toDecimalPlaces(2).toNumber(),
    cts: {
      periodo_desde: ctsDesde,
      periodo_hasta: inputs.fecha_cese,
      dias_computables: ctsDiasComp,
      meses: ctsMeses,
      dias: ctsDias,
      base_imponible: ctsBase.toNumber(),
      intereses: ctsIntereses.toNumber(),
      neto: ctsNeto.toNumber(),
    },
    vacaciones: {
      periodo_desde: vacDesde,
      periodo_hasta: inputs.fecha_cese,
      anios: vacDesc.anios,
      meses: vacDesc.meses,
      dias: vacDesc.dias,
      bruto_anios: vacBrutoAnios.toNumber(),
      bruto_meses: vacBrutoMeses.toNumber(),
      bruto_dias: vacBrutoDias.toNumber(),
      base_imponible: vacBaseImponible.toNumber(),
      descuento_anios: descAnios.toNumber(),
      descuento_meses: descMeses.toNumber(),
      descuento_dias: descDias.toNumber(),
      descuento_total: descTotal.toNumber(),
      desglose_pension: {
        onp_0607: onp0607.toNumber(),
        afp_comision_0601: afpCom0601.toNumber(),
        afp_prima_0606: afpPrima0606.toNumber(),
        afp_aporte_0608: afpAporte0608.toNumber(),
      },
      neto_anios: netoAnios.toNumber(),
      neto_meses: netoMeses.toNumber(),
      neto_dias: netoDias.toNumber(),
      neto: vacNeto.toNumber(),
    },
    gratificacion: {
      periodo_desde: gratiDesde,
      periodo_hasta: inputs.fecha_cese,
      meses_completos: mesesGrati,
      base_gratificacion: gratiBase.toNumber(),
      bonificacion_extraordinaria: bonifExtraord.toNumber(),
      neto: gratiNeto.toNumber(),
    },
    total_otros_ingresos: totalOtrosIngresos.toDecimalPlaces(2).toNumber(),
    total_otros_descuentos: totalOtrosDescuentos.toDecimalPlaces(2).toNumber(),
    total_a_pagar: totalAPagar.toNumber(),
    total_en_letras: montoALetrasSoles(totalAPagar.toNumber()),
  };
}

export function construirIntegracionR08DesdeLiquidacion(params: {
  liquidacionId?: number | null;
  version: number;
  inputs: InputsLiquidacion;
  resultado: ResultadoLiquidacion;
}): LiquidacionIntegradaR08 {
  const r = params.resultado;
  const netoBeneficiosR08 = new Decimal(r.cts.base_imponible)
    .plus(r.vacaciones.neto)
    .plus(r.gratificacion.neto)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  return {
    liquidacion_id: params.liquidacionId ?? null,
    version: params.version,
    fecha_cese: params.inputs.fecha_cese,
    aplica_beneficios: r.aplica_beneficios,
    vacaciones_truncas_0114: r.vacaciones.base_imponible,
    bonif_extraord_0313: r.gratificacion.bonificacion_extraordinaria,
    grati_proporcional_0407: r.gratificacion.base_gratificacion,
    cts_trunca_0904: r.cts.base_imponible,
    onp_vacaciones_0607: r.vacaciones.desglose_pension.onp_0607,
    afp_comision_vacaciones_0601: r.vacaciones.desglose_pension.afp_comision_0601,
    afp_prima_vacaciones_0606: r.vacaciones.desglose_pension.afp_prima_0606,
    afp_aporte_vacaciones_0608: r.vacaciones.desglose_pension.afp_aporte_0608,
    neto_liquidacion: netoBeneficiosR08,
  };
}
