import Decimal from "decimal.js";
import {
  DEFAULT_CATALOGO_CONCEPTOS,
  DEFAULT_CATALOGO_SUSPENSIONES,
  diasEnMes,
  formatIsoDate,
  normalizarCodigo4,
} from "./constants";
import { calcularControlInternoExcel } from "./excelParser";
import type { ResultadoVinculacionFila } from "./matcher";
import {
  detectarMencionVacacionesEnObs,
  detectarPosibleCese,
  parsearMagnitudHorasV,
  parsearNumeroOIncidenciaTexto,
} from "./rulesDetector";
import type {
  ClaveConceptoEmpresa,
  ConceptoEmpresaConfig,
  DecisionesUsuarioFila,
  EstadoFilaBoleta,
  FilaExcelCompact,
  JornadaCalculada,
  LineaConceptoBoleta,
  MotivoPendiente,
  ParametrosPeriodoConfig,
  PeriodoSeleccionado,
  ResultadoCalculoFila,
  SeccionBoleta,
  SegurosEmpresaPeriodo,
  SuspensionBoleta,
  VariantePlanilla,
  VinculoMaestro,
} from "./types";

export interface ContextoCalculoFila {
  fila: FilaExcelCompact;
  variante: VariantePlanilla;
  periodo: PeriodoSeleccionado;
  vinculacion: ResultadoVinculacionFila;
  decisiones: DecisionesUsuarioFila;
  parametros: ParametrosPeriodoConfig;
  conceptosEmpresa: ConceptoEmpresaConfig[];
  segurosEmpresa: SegurosEmpresaPeriodo | null;
  yaGenerada?: boolean;
  requiereReconfirmacion?: boolean;
}

const ORDEN_SECCION: Record<SeccionBoleta, number> = {
  INGRESO: 1,
  DESCUENTO: 2,
  APORTE_TRABAJADOR: 3,
  APORTE_EMPLEADOR: 4,
};

function d(val: number | string | null | undefined): Decimal {
  if (val === null || val === undefined || val === "") return new Decimal(0);
  const n = Number(val);
  return Number.isFinite(n) ? new Decimal(n) : new Decimal(0);
}

function resolverConceptoEmpresa(
  empresaId: number | null,
  clave: ClaveConceptoEmpresa,
  conceptosEmpresa: ConceptoEmpresaConfig[],
  finMesIso: string
): ConceptoEmpresaConfig | null {
  if (!empresaId) return null;
  const candidatos = conceptosEmpresa.filter(
    (c) =>
      c.empresa_interna_id === empresaId &&
      c.clave_origen === clave &&
      c.vigente_desde <= finMesIso &&
      (!c.vigente_hasta || c.vigente_hasta >= finMesIso)
  );
  if (candidatos.length === 0) return null;
  candidatos.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
  return candidatos[0];
}

function contarDiasHabilesEnIntervalo(
  anio: number,
  mes: number,
  diaInicio: number,
  diaFin: number,
  feriadosSet: Set<string>
): number {
  let habiles = 0;
  for (let dia = diaInicio; dia <= diaFin; dia++) {
    const dt = new Date(anio, mes - 1, dia);
    const dow = dt.getDay(); // 0 = domingo
    if (dow === 0) continue;
    const iso = formatIsoDate(anio, mes, dia);
    if (feriadosSet.has(iso)) continue;
    habiles++;
  }
  return habiles;
}

function obtenerJornadaMaestroVigente(
  vinculo: VinculoMaestro | null,
  finMesIso: string
): { horas_diarias: number; horas_mensuales_fijas: number | null } | null {
  if (!vinculo?.jornadas || vinculo.jornadas.length === 0) return null;
  const vigentes = vinculo.jornadas.filter(
    (j) =>
      j.vigente_desde <= finMesIso &&
      (!j.vigente_hasta || j.vigente_hasta >= finMesIso)
  );
  if (vigentes.length === 0) return null;
  vigentes.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
  return {
    horas_diarias: Number(vigentes[0].horas_diarias),
    horas_mensuales_fijas:
      vigentes[0].horas_mensuales_fijas !== undefined &&
      vigentes[0].horas_mensuales_fijas !== null
        ? Number(vigentes[0].horas_mensuales_fijas)
        : null,
  };
}

export function calcularFilaR08(ctx: ContextoCalculoFila): ResultadoCalculoFila {
  const {
    fila,
    variante,
    periodo,
    vinculacion,
    decisiones,
    parametros,
    conceptosEmpresa,
    segurosEmpresa,
    yaGenerada,
    requiereReconfirmacion,
  } = ctx;

  const motivos: MotivoPendiente[] = [...vinculacion.motivos];
  const advertencias: string[] = [...vinculacion.advertencias];
  const controlExcel = calcularControlInternoExcel(fila);

  const diasMes = diasEnMes(periodo.anio, periodo.mes);
  const inicioMesIso = formatIsoDate(periodo.anio, periodo.mes, 1);
  const finMesIso = formatIsoDate(periodo.anio, periodo.mes, diasMes);
  const catalogoConceptos = {
    ...DEFAULT_CATALOGO_CONCEPTOS,
    ...parametros.catalogo_conceptos,
  };
  const catalogoSuspensiones = {
    ...DEFAULT_CATALOGO_SUSPENSIONES,
    ...parametros.catalogo_suspensiones,
  };

  if (requiereReconfirmacion) {
    motivos.push({
      codigo: "REIMPORT_RECONFIRMAR",
      categoria: "RECONFIRMACION",
      mensaje:
        "Los datos de días o montos cambiaron al reimportar la planilla. Reconfirme las decisiones manuales antes de emitir.",
      accion_requerida: "Revisar cambios y guardar confirmación.",
      bloqueante: true,
    });
  }

  // Errores de fórmula en la fila
  if (fila.errores_formula && fila.errores_formula.length > 0) {
    for (const err of fila.errores_formula) {
      motivos.push({
        codigo: "EXCEL_ERROR_FORMULA",
        categoria: "CONSISTENCIA",
        mensaje: `Error de fórmula (${err.valor}) en columna ${err.columna}. No se interpreta como cero.`,
        columna: err.columna,
        dato_observado: err.valor,
        accion_requerida: "Corregir o validar el valor real antes de emitir.",
        bloqueante: true,
      });
    }
  }

  // Discrepancia de régimen pensionario entre Excel y maestro
  const discRegimen = vinculacion.discrepancias_maestro.find(
    (x) => x.campo === "Régimen pensionario"
  );
  if (discRegimen && !decisiones.regimen_pension_revisado) {
    motivos.push({
      codigo: "MAESTRO_DISCREPANCIA_AFP",
      categoria: "CONSISTENCIA",
      mensaje: `Discrepancia de régimen pensionario: Excel "${discRegimen.valor_excel}" vs Maestro "${discRegimen.valor_maestro}".`,
      columna: "AL",
      dato_observado: discRegimen.valor_excel,
      accion_requerida:
        "Verificar régimen vigente del periodo (no se modifica el maestro automáticamente).",
      bloqueante: true,
    });
  }

  // --------------------------------------------------------------------------
  // 1. Detección de cese y liquidación integrada
  // --------------------------------------------------------------------------
  const liqIntegrada = decisiones.liquidacion_aprobada || null;
  const ceseInfo = detectarPosibleCese(fila, vinculacion.vinculo, periodo);
  const esCeseConfirmadoSinLiq = decisiones.cese_confirmado === true && !liqIntegrada;
  if (
    ceseInfo.detectado &&
    decisiones.cese_confirmado === undefined &&
    !liqIntegrada
  ) {
    motivos.push({
      codigo: "CESE_POR_CONFIRMAR",
      categoria: "CESE",
      mensaje: `Posible cese detectado (${ceseInfo.terminos.join(", ")}).`,
      columna: "BN",
      dato_observado: fila.observaciones || fila.motivo_descuento || "",
      accion_requerida:
        "Confirmar si corresponde a cese pendiente de liquidación o descartar para emitir en lote ordinario.",
      bloqueante: true,
    });
  }

  // --------------------------------------------------------------------------
  // 2. Acumulador de líneas (una sola línea por sección + código de 4 dígitos)
  // --------------------------------------------------------------------------
  const lineasMap = new Map<
    string,
    {
      codigo: string;
      concepto: string;
      seccion: SeccionBoleta;
      importeExacto: Decimal;
      afecto_essalud: boolean;
      detalle_origen: Array<{ columna: string; valor: number }>;
      forzarMostrarEnCero?: boolean;
    }
  >();

  const agregarConcepto = (params: {
    codigo: string;
    seccion: SeccionBoleta;
    valor: Decimal;
    columna: string;
    nombreCustom?: string;
    afectoEssaludOverride?: boolean;
    forzarMostrarEnCero?: boolean;
  }) => {
    const cod = normalizarCodigo4(params.codigo);
    if (!params.forzarMostrarEnCero && params.valor.abs().lt(0.00001)) {
      return;
    }
    const key = `${params.seccion}:${cod}`;
    const cat = catalogoConceptos[cod];
    const existente = lineasMap.get(key);
    if (existente) {
      existente.importeExacto = existente.importeExacto.plus(params.valor);
      if (!params.valor.isZero() || params.forzarMostrarEnCero) {
        existente.detalle_origen.push({
          columna: params.columna,
          valor: params.valor.toDecimalPlaces(4).toNumber(),
        });
      }
      if (params.forzarMostrarEnCero) existente.forzarMostrarEnCero = true;
    } else {
      lineasMap.set(key, {
        codigo: cod,
        concepto: params.nombreCustom || cat?.nombre || `CONCEPTO ${cod}`,
        seccion: params.seccion,
        importeExacto: params.valor,
        afecto_essalud:
          params.afectoEssaludOverride ?? cat?.afecto_essalud ?? false,
        detalle_origen: [
          {
            columna: params.columna,
            valor: params.valor.toDecimalPlaces(4).toNumber(),
          },
        ],
        forzarMostrarEnCero: params.forzarMostrarEnCero,
      });
    }
  };

  // --------------------------------------------------------------------------
  // 3. Incidencias y Suspensiones (L..U)
  // --------------------------------------------------------------------------
  const suspensionesMap = new Map<string, number>();
  const agregarSuspension = (codigo: string, dias: number) => {
    if (!Number.isFinite(dias) || dias <= 0) return;
    suspensionesMap.set(codigo, (suspensionesMap.get(codigo) || 0) + dias);
  };

  // L: Descanso médico -> 20
  const dmParsed = parsearNumeroOIncidenciaTexto(fila.L_dm);
  if (dmParsed.esTexto) {
    motivos.push({
      codigo: "INC_TEXTO_L",
      categoria: "LICENCIA",
      mensaje: `Columna L (Descanso médico) contiene texto: "${dmParsed.textoOriginal}".`,
      columna: "L",
      dato_observado: dmParsed.textoOriginal,
      accion_requerida: "Aclarar días numéricos de descanso médico.",
      bloqueante: true,
    });
  } else if (dmParsed.numero > 0) {
    agregarSuspension("20", dmParsed.numero);
  }

  // M y N: Subsidios
  const mParsed = parsearNumeroOIncidenciaTexto(fila.M_subsidio_dias);
  const nParsed = parsearNumeroOIncidenciaTexto(fila.N_subsidio_monto);
  const hayIndicioSubsidio =
    mParsed.esTexto ||
    nParsed.esTexto ||
    mParsed.numero > 0 ||
    nParsed.numero > 0 ||
    (decisiones.subsidios && decisiones.subsidios.length > 0);

  let diasSubsidiadosTotal = 0;
  let montoSubsidioTotal = new Decimal(0);

  if (hayIndicioSubsidio) {
    if (mParsed.esTexto || nParsed.esTexto) {
      motivos.push({
        codigo: "SUBSIDIO_TEXTO",
        categoria: "SUBSIDIO",
        mensaje: `Subsidio contiene texto no numérico (M="${mParsed.textoOriginal || fila.M_subsidio_dias}", N="${nParsed.textoOriginal || fila.N_subsidio_monto}").`,
        columna: mParsed.esTexto ? "M" : "N",
        dato_observado: String(mParsed.textoOriginal || nParsed.textoOriginal || ""),
        accion_requerida: "Aclarar días, monto y tipo de subsidio.",
        bloqueante: true,
      });
    }

    const listaSub = decisiones.subsidios || [];
    if (listaSub.length === 0) {
      motivos.push({
        codigo: "SUBSIDIO_CLASIFICACION_PENDIENTE",
        categoria: "SUBSIDIO",
        mensaje: `Se detectó subsidio (días M=${mParsed.numero}, monto N=${nParsed.numero.toFixed(2)}). Debe clasificar el tipo.`,
        columna: mParsed.numero > 0 ? "M" : "N",
        dato_observado: `M=${mParsed.numero}, N=${nParsed.numero}`,
        accion_requerida:
          "Seleccionar Enfermedad/Incapacidad (21/0916) o Maternidad (22/0915) y validar días y monto.",
        bloqueante: true,
      });
    } else {
      let sumDias = 0;
      let sumMonto = new Decimal(0);
      for (const s of listaSub) {
        if (s.dias <= 0 || s.monto <= 0) {
          motivos.push({
            codigo: "SUBSIDIO_DATOS_INCOMPLETOS",
            categoria: "SUBSIDIO",
            mensaje: "Todo subsidio debe tener días > 0, importe > 0 y tipo.",
            columna: "M/N",
            dato_observado: `${s.tipo}: ${s.dias}d / S/ ${s.monto}`,
            accion_requerida: "Completar días e importe del subsidio.",
            bloqueante: true,
          });
        } else {
          sumDias += s.dias;
          sumMonto = sumMonto.plus(s.monto);
          const codSusp = s.tipo === "MATERNIDAD" ? "22" : "21";
          const codIng = s.tipo === "MATERNIDAD" ? "0915" : "0916";
          agregarSuspension(codSusp, s.dias);
          agregarConcepto({
            codigo: codIng,
            seccion: "INGRESO",
            valor: new Decimal(s.monto),
            columna: "N",
          });
        }
      }
      diasSubsidiadosTotal = sumDias;
      montoSubsidioTotal = sumMonto;

      // Validar suma contra M y N cuando ambos están informados numéricamente
      if (mParsed.numero > 0 && Math.abs(sumDias - mParsed.numero) > 0.01) {
        motivos.push({
          codigo: "SUBSIDIO_SUMA_DIAS",
          categoria: "SUBSIDIO",
          mensaje: `La suma de días desglosados (${sumDias}) no coincide con columna M (${mParsed.numero}).`,
          columna: "M",
          dato_observado: String(mParsed.numero),
          accion_requerida: "Ajustar desglose de días subsidiados.",
          bloqueante: true,
        });
      }
      if (
        nParsed.numero > 0 &&
        sumMonto.minus(nParsed.numero).abs().gt(0.01)
      ) {
        motivos.push({
          codigo: "SUBSIDIO_SUMA_MONTO",
          categoria: "SUBSIDIO",
          mensaje: `La suma de montos desglosados (S/ ${sumMonto.toFixed(2)}) no coincide con columna N (S/ ${nParsed.numero.toFixed(2)}).`,
          columna: "N",
          dato_observado: String(nParsed.numero),
          accion_requerida: "Ajustar desglose de importes de subsidio.",
          bloqueante: true,
        });
      }
    }
  }

  // O y P: Vacaciones
  const oParsed = parsearNumeroOIncidenciaTexto(fila.O_vacaciones_dias);
  const pParsed = parsearNumeroOIncidenciaTexto(fila.P_vacaciones_monto);
  const diasVac = decisiones.vacaciones_dias_manual ?? oParsed.numero;
  const montoVac = d(
    decisiones.vacaciones_bruto_manual !== undefined &&
      decisiones.vacaciones_bruto_manual !== null
      ? decisiones.vacaciones_bruto_manual
      : pParsed.numero
  );
  const mencionVacObs = detectarMencionVacacionesEnObs(fila);
  const huboIngresoManualVac =
    (decisiones.vacaciones_bruto_manual !== undefined &&
      decisiones.vacaciones_bruto_manual !== null) ||
    (decisiones.vacaciones_dias_manual !== undefined &&
      decisiones.vacaciones_dias_manual !== null);

  if (oParsed.esTexto || pParsed.esTexto) {
    motivos.push({
      codigo: "VAC_TEXTO",
      categoria: "VACACIONES",
      mensaje: `Vacaciones contiene texto no numérico (O="${fila.O_vacaciones_dias}", P="${fila.P_vacaciones_monto}").`,
      columna: oParsed.esTexto ? "O" : "P",
      dato_observado: String(oParsed.textoOriginal || pParsed.textoOriginal || ""),
      accion_requerida: "Ingresar días y monto vacacional bruto validados.",
      bloqueante: true,
    });
  } else if (diasVac > 0 && montoVac.lte(0)) {
    motivos.push({
      codigo: "VAC_FALTA_IMPORTE",
      categoria: "VACACIONES",
      mensaje: `Registra ${diasVac} días de vacaciones (col. O) sin importe bruto en col. P.`,
      columna: "P",
      dato_observado: `O=${diasVac}, P=0`,
      accion_requerida:
        "Ingresar el bruto vacacional (0118) y validar aportes/retenciones correspondientes.",
      bloqueante: true,
    });
  } else if (montoVac.gt(0) && diasVac <= 0) {
    motivos.push({
      codigo: "VAC_FALTA_DIAS",
      categoria: "VACACIONES",
      mensaje: `Registra importe vacacional S/ ${montoVac.toFixed(2)} (col. P) sin días en col. O.`,
      columna: "O",
      dato_observado: `O=0, P=${montoVac.toFixed(2)}`,
      accion_requerida: "Ingresar los días de vacaciones (suspensión 23).",
      bloqueante: true,
    });
  } else if (diasVac > 0 && montoVac.gt(0)) {
    agregarSuspension("23", diasVac);
    agregarConcepto({
      codigo: "0118",
      seccion: "INGRESO",
      valor: montoVac,
      columna: huboIngresoManualVac ? "P (manual)" : "P",
    });
    if (huboIngresoManualVac && !decisiones.vacaciones_deducciones_validadas) {
      motivos.push({
        codigo: "VAC_VALIDAR_DEDUCCIONES",
        categoria: "VACACIONES",
        mensaje:
          "Se completó el importe vacacional manualmente. Falta confirmar si aportes y retenciones ya incluyen la parte vacacional.",
        columna: "P",
        dato_observado: `0118 = S/ ${montoVac.toFixed(2)}`,
        accion_requerida:
          "Validar deducciones/aportes de vacaciones y registrar conciliación si fueron pagadas aparte.",
        bloqueante: true,
      });
    }
  } else if (mencionVacObs && !decisiones.vacaciones_nota_conciliacion) {
    advertencias.push(
      `Observación menciona vacaciones ("${fila.observaciones}"), pero O y P están en cero. Revisar posible omisión.`
    );
  }

  // Q: Licencia con goce
  const qParsed = parsearNumeroOIncidenciaTexto(fila.Q_lic_con_goce);
  const tieneQ = qParsed.esTexto || qParsed.numero > 0;
  if (tieneQ) {
    const licList = decisiones.licencias_con_goce || [];
    if (licList.length === 0) {
      motivos.push({
        codigo: "LIC_GOCE_MOTIVO_PENDIENTE",
        categoria: "LICENCIA",
        mensaje: `Licencia con goce (col. Q = "${fila.Q_lic_con_goce}") requiere elegir el motivo del catálogo SUNAT (ej. 28 paternidad, 32 fallecimiento).`,
        columna: "Q",
        dato_observado: String(fila.Q_lic_con_goce),
        accion_requerida: "Seleccionar motivo(s) y confirmar días de licencia con goce.",
        bloqueante: true,
      });
    } else {
      let sumQ = 0;
      for (const lic of licList) {
        if (lic.dias > 0 && lic.codigo_suspension) {
          sumQ += lic.dias;
          agregarSuspension(lic.codigo_suspension, lic.dias);
        }
      }
      if (!qParsed.esTexto && qParsed.numero > 0 && Math.abs(sumQ - qParsed.numero) > 0.01) {
        motivos.push({
          codigo: "LIC_GOCE_SUMA_DIAS",
          categoria: "LICENCIA",
          mensaje: `La suma de días de licencia con goce (${sumQ}) no coincide con col. Q (${qParsed.numero}).`,
          columna: "Q",
          dato_observado: String(qParsed.numero),
          accion_requerida: "Ajustar desglose de días en licencias con goce.",
          bloqueante: true,
        });
      }
    }
  }

  // R + S: Licencia sin goce y falta justificada/permiso -> 05 (sumar días)
  const rParsed = parsearNumeroOIncidenciaTexto(fila.R_lic_sin_goce);
  const sParsed = parsearNumeroOIncidenciaTexto(fila.S_fj_permiso);
  let diasR = rParsed.numero;
  let diasS = sParsed.numero;

  if (rParsed.esTexto) {
    if (decisiones.aclaracion_r_dias !== undefined && decisiones.aclaracion_r_dias !== null) {
      diasR = decisiones.aclaracion_r_dias;
    } else {
      motivos.push({
        codigo: "INC_TEXTO_R",
        categoria: "LICENCIA",
        mensaje: `Columna R (Licencia sin goce) contiene texto: "${rParsed.textoOriginal}".`,
        columna: "R",
        dato_observado: rParsed.textoOriginal,
        accion_requerida: "Aclarar días numéricos para suspensión 05.",
        bloqueante: true,
      });
    }
  }

  if (sParsed.esTexto) {
    if (decisiones.aclaracion_s_dias !== undefined && decisiones.aclaracion_s_dias !== null) {
      diasS = decisiones.aclaracion_s_dias;
    } else {
      motivos.push({
        codigo: "INC_TEXTO_S",
        categoria: "LICENCIA",
        mensaje: `Columna S (FJ-Permiso) contiene texto: "${sParsed.textoOriginal}".`,
        columna: "S",
        dato_observado: sParsed.textoOriginal,
        accion_requerida: "Aclarar días numéricos para suspensión 05 (o 0 si no aplica).",
        bloqueante: true,
      });
    }
  }

  if (diasR + diasS > 0) {
    agregarSuspension("05", diasR + diasS);
  }

  // T: Falta injustificada -> 07 (solo días de falta, nunca W)
  const tParsed = parsearNumeroOIncidenciaTexto(fila.T_fi);
  if (tParsed.esTexto) {
    motivos.push({
      codigo: "INC_TEXTO_T",
      categoria: "LICENCIA",
      mensaje: `Columna T (Falta injustificada) contiene texto: "${tParsed.textoOriginal}".`,
      columna: "T",
      dato_observado: tParsed.textoOriginal,
      accion_requerida: "Aclarar días de falta injustificada.",
      bloqueante: true,
    });
  } else if (tParsed.numero > 0) {
    agregarSuspension("07", tParsed.numero);
  }

  // U: Sanción disciplinaria -> 01
  const uParsed = parsearNumeroOIncidenciaTexto(fila.U_sancion);
  if (uParsed.esTexto) {
    motivos.push({
      codigo: "INC_TEXTO_U",
      categoria: "LICENCIA",
      mensaje: `Columna U (Sanción disciplinaria) contiene texto: "${uParsed.textoOriginal}".`,
      columna: "U",
      dato_observado: uParsed.textoOriginal,
      accion_requerida: "Aclarar días de sanción disciplinaria.",
      bloqueante: true,
    });
  } else if (uParsed.numero > 0) {
    agregarSuspension("01", uParsed.numero);
  }

  // --------------------------------------------------------------------------
  // 4. Ingresos (Y..AI + AR..AU)
  // --------------------------------------------------------------------------
  const empId = vinculacion.empresa?.id ?? null;

  // Y -> 0121 Básico bruto (ya incluye DM y descuentos de planilla)
  agregarConcepto({
    codigo: "0121",
    seccion: "INGRESO",
    valor: d(fila.Y_basico),
    columna: "Y",
  });

  // Z -> Nocturnidad según empresa (1004 en Grupo Bax/Bax; por confirmar en Office Mac)
  const zVal = d(fila.Z_nocturno);
  if (zVal.gt(0)) {
    const cfgZ = resolverConceptoEmpresa(empId, "Z_NOCTURNO", conceptosEmpresa, finMesIso);
    if (!cfgZ || cfgZ.estado !== "CONFIRMADO" || !cfgZ.codigo) {
      motivos.push({
        codigo: "CONCEPTO_Z_SIN_CODIGO",
        categoria: "CONCEPTO_PENDIENTE",
        mensaje: `Importe de nocturnidad (Z = S/ ${zVal.toFixed(2)}) sin código confirmado para ${vinculacion.empresa?.razon_social || fila.empresa_raw}.`,
        columna: "Z",
        dato_observado: zVal.toFixed(2),
        accion_requerida: "Confirmar código de concepto en Configuración por Empresa (no reutilizar de otra empresa).",
        bloqueante: true,
      });
    } else {
      agregarConcepto({
        codigo: cfgZ.codigo,
        seccion: "INGRESO",
        valor: zVal,
        columna: "Z",
        nombreCustom: cfgZ.nombre_boleta,
        afectoEssaludOverride: cfgZ.afecto_essalud,
      });
    }
  }

  // AA -> 0201 Asignación familiar
  agregarConcepto({
    codigo: "0201",
    seccion: "INGRESO",
    valor: d(fila.AA_asig_familiar),
    columna: "AA",
  });

  // AB -> 0105 HE 25%, AC -> 0106 HE 35%
  agregarConcepto({
    codigo: "0105",
    seccion: "INGRESO",
    valor: d(fila.AB_he_25),
    columna: "AB",
  });
  agregarConcepto({
    codigo: "0106",
    seccion: "INGRESO",
    valor: d(fila.AC_he_35),
    columna: "AC",
  });

  // AD -> Servicio especial remunerativo, excepto coincidencia con subsidio N
  const adVal = d(fila.AD_serv_esp_rem);
  if (adVal.gt(0)) {
    const nVal = d(nParsed.numero);
    const adIgualAN =
      hayIndicioSubsidio &&
      nVal.gt(0) &&
      adVal.minus(nVal).abs().lte(0.005);

    if (adIgualAN) {
      // Regla 7: Si AD y N son positivos e iguales a céntimos, incluir N solo como subsidio y omitir AD como servicio especial
    } else if (hayIndicioSubsidio && nVal.gt(0)) {
      // Ambos positivos y diferentes -> pedir desglose para evitar duplicidad
      if (decisiones.ad_incluye_subsidio === undefined) {
        motivos.push({
          codigo: "SUBSIDIO_CONFLICTO_AD",
          categoria: "SUBSIDIO",
          mensaje: `AD (S/ ${adVal.toFixed(2)}) y subsidio N (S/ ${nVal.toFixed(2)}) son positivos y diferentes. Aclare si AD incluye el subsidio para evitar duplicidad.`,
          columna: "AD",
          dato_observado: `AD=${adVal.toFixed(2)}, N=${nVal.toFixed(2)}`,
          accion_requerida: "Indicar remanente remunerativo de AD o confirmar que son independientes.",
          bloqueante: true,
        });
      } else {
        const adRemanente = decisiones.ad_incluye_subsidio
          ? d(decisiones.ad_remanente_remunerativo ?? adVal.minus(nVal).toNumber())
          : adVal;
        if (adRemanente.gt(0)) {
          const cfgAD = resolverConceptoEmpresa(empId, "AD_SERV_ESP", conceptosEmpresa, finMesIso);
          if (!cfgAD || cfgAD.estado !== "CONFIRMADO" || !cfgAD.codigo) {
            motivos.push({
              codigo: "CONCEPTO_AD_SIN_CODIGO",
              categoria: "CONCEPTO_PENDIENTE",
              mensaje: `Servicio especial remunerativo (AD = S/ ${adRemanente.toFixed(2)}) sin código confirmado para ${vinculacion.empresa?.razon_social || fila.empresa_raw}.`,
              columna: "AD",
              dato_observado: adRemanente.toFixed(2),
              accion_requerida: "Confirmar código de AD para esta empresa.",
              bloqueante: true,
            });
          } else {
            agregarConcepto({
              codigo: cfgAD.codigo,
              seccion: "INGRESO",
              valor: adRemanente,
              columna: "AD",
              nombreCustom: cfgAD.nombre_boleta,
              afectoEssaludOverride: cfgAD.afecto_essalud,
            });
          }
        }
      }
    } else {
      // Caso ordinario sin subsidio
      const cfgAD = resolverConceptoEmpresa(empId, "AD_SERV_ESP", conceptosEmpresa, finMesIso);
      if (!cfgAD || cfgAD.estado !== "CONFIRMADO" || !cfgAD.codigo) {
        motivos.push({
          codigo: "CONCEPTO_AD_SIN_CODIGO",
          categoria: "CONCEPTO_PENDIENTE",
          mensaje: `Servicio especial remunerativo (AD = S/ ${adVal.toFixed(2)}) sin código confirmado para ${vinculacion.empresa?.razon_social || fila.empresa_raw}.`,
          columna: "AD",
          dato_observado: adVal.toFixed(2),
          accion_requerida: "Confirmar código de AD en Configuración por Empresa.",
          bloqueante: true,
        });
      } else {
        agregarConcepto({
          codigo: cfgAD.codigo,
          seccion: "INGRESO",
          valor: adVal,
          columna: "AD",
          nombreCustom: cfgAD.nombre_boleta,
          afectoEssaludOverride: cfgAD.afecto_essalud,
        });
      }
    }
  }

  // AE + AF -> 0107 (Descanso trabajado + feriados en una sola línea)
  agregarConcepto({
    codigo: "0107",
    seccion: "INGRESO",
    valor: d(fila.AE_descanso_trab),
    columna: "AE",
  });
  agregarConcepto({
    codigo: "0107",
    seccion: "INGRESO",
    valor: d(fila.AF_feriados),
    columna: "AF",
  });

  // AG -> Reintegro remunerativo según empresa
  const agVal = d(fila.AG_reintegro);
  if (agVal.gt(0)) {
    const cfgAG = resolverConceptoEmpresa(empId, "AG_REINTEGRO", conceptosEmpresa, finMesIso);
    if (!cfgAG || cfgAG.estado !== "CONFIRMADO" || !cfgAG.codigo) {
      motivos.push({
        codigo: "CONCEPTO_AG_SIN_CODIGO",
        categoria: "CONCEPTO_PENDIENTE",
        mensaje: `Reintegro remunerativo (AG = S/ ${agVal.toFixed(2)}) sin código confirmado.`,
        columna: "AG",
        dato_observado: agVal.toFixed(2),
        accion_requerida: "Confirmar código de reintegro para esta empresa.",
        bloqueante: true,
      });
    } else {
      agregarConcepto({
        codigo: cfgAG.codigo,
        seccion: "INGRESO",
        valor: agVal,
        columna: "AG",
        nombreCustom: cfgAG.nombre_boleta,
        afectoEssaludOverride: cfgAG.afecto_essalud,
      });
    }
  }

  // AH (devolución 5ta) y AI (utilidades) -> validar código si aparecen con valor
  const ahVal = d(fila.AH_dev_quinta);
  if (ahVal.gt(0)) {
    if (!decisiones.ah_codigo_confirmado) {
      motivos.push({
        codigo: "CONCEPTO_AH_VALIDAR",
        categoria: "CONCEPTO_PENDIENTE",
        mensaje: `Devolución de quinta (AH = S/ ${ahVal.toFixed(2)}) requiere validar naturaleza y código antes de emitir.`,
        columna: "AH",
        dato_observado: ahVal.toFixed(2),
        accion_requerida: "Asignar código validado para AH.",
        bloqueante: true,
      });
    } else {
      agregarConcepto({
        codigo: decisiones.ah_codigo_confirmado,
        seccion: "INGRESO",
        valor: ahVal,
        columna: "AH",
        afectoEssaludOverride: decisiones.ah_afecto_essalud ?? false,
      });
    }
  }

  const aiVal = d(fila.AI_utilidades);
  if (aiVal.gt(0)) {
    if (!decisiones.ai_codigo_confirmado) {
      motivos.push({
        codigo: "CONCEPTO_AI_VALIDAR",
        categoria: "CONCEPTO_PENDIENTE",
        mensaje: `Utilidades (AI = S/ ${aiVal.toFixed(2)}) requiere validar naturaleza y código (no se asigna 0911 automáticamente).`,
        columna: "AI",
        dato_observado: aiVal.toFixed(2),
        accion_requerida: "Asignar código validado para AI.",
        bloqueante: true,
      });
    } else {
      agregarConcepto({
        codigo: decisiones.ai_codigo_confirmado,
        seccion: "INGRESO",
        valor: aiVal,
        columna: "AI",
        afectoEssaludOverride: decisiones.ai_afecto_essalud ?? false,
      });
    }
  }

  // AR (+ AT en variante nueva) -> 0909 Movilidad supeditada a asistencia
  agregarConcepto({
    codigo: "0909",
    seccion: "INGRESO",
    valor: d(fila.AR_movilidad),
    columna: "AR",
  });
  if (variante === "NUEVA_ASISTENCIA_PERFECTA") {
    agregarConcepto({
      codigo: "0909",
      seccion: "INGRESO",
      valor: d(fila.AT_asistencia_perfecta),
      columna: "AT",
    });
  }

  // AS -> Bonificación extraordinaria no remunerativa (siempre separada de 0909, sin umbral S/ 300)
  const asVal = d(fila.AS_serv_esp_no_rem);
  if (asVal.gt(0)) {
    const cfgAS = resolverConceptoEmpresa(empId, "AS_BONO_EXT", conceptosEmpresa, finMesIso);
    if (!cfgAS || cfgAS.estado !== "CONFIRMADO" || !cfgAS.codigo) {
      motivos.push({
        codigo: "CONCEPTO_AS_SIN_CODIGO",
        categoria: "CONCEPTO_PENDIENTE",
        mensaje: `Servicio especial no remunerativo (AS = S/ ${asVal.toFixed(2)}) sin código confirmado.`,
        columna: "AS",
        dato_observado: asVal.toFixed(2),
        accion_requerida: "Confirmar código de bonificación extraordinaria para esta empresa.",
        bloqueante: true,
      });
    } else {
      agregarConcepto({
        codigo: cfgAS.codigo,
        seccion: "INGRESO",
        valor: asVal,
        columna: "AS",
        nombreCustom: cfgAS.nombre_boleta,
        afectoEssaludOverride: false,
      });
    }
  }

  // Alimentación (AT en antigua, AU en nueva) -> 0914
  agregarConcepto({
    codigo: "0914",
    seccion: "INGRESO",
    valor: d(fila.AU_alimentacion),
    columna: variante === "NUEVA_ASISTENCIA_PERFECTA" ? "AU" : "AT",
  });

  // Conceptos de Liquidación de Beneficios Sociales integrados automáticamente
  if (liqIntegrada && liqIntegrada.aplica_beneficios) {
    agregarConcepto({
      codigo: "0114",
      seccion: "INGRESO",
      valor: d(liqIntegrada.vacaciones_truncas_0114),
      columna: "LIQ",
      afectoEssaludOverride: true,
    });
    agregarConcepto({
      codigo: "0313",
      seccion: "INGRESO",
      valor: d(liqIntegrada.bonif_extraord_0313),
      columna: "LIQ",
      afectoEssaludOverride: false,
    });
    agregarConcepto({
      codigo: "0407",
      seccion: "INGRESO",
      valor: d(liqIntegrada.grati_proporcional_0407),
      columna: "LIQ",
      afectoEssaludOverride: false,
    });
    agregarConcepto({
      codigo: "0904",
      seccion: "INGRESO",
      valor: d(liqIntegrada.cts_trunca_0904),
      columna: "LIQ",
      afectoEssaludOverride: false,
    });
  }

  // --------------------------------------------------------------------------
  // 5. Descuentos y Aportes del Trabajador
  // --------------------------------------------------------------------------
  const colAdelanto = variante === "NUEVA_ASISTENCIA_PERFECTA" ? "AW" : "AV";
  const colJudicial = variante === "NUEVA_ASISTENCIA_PERFECTA" ? "BC" : "BB";
  const colsOtros =
    variante === "NUEVA_ASISTENCIA_PERFECTA"
      ? ["AX", "AY", "AZ", "BA"]
      : ["AW", "AX", "AY", "AZ"];

  // 0701 Adelanto íntegro
  agregarConcepto({
    codigo: "0701",
    seccion: "DESCUENTO",
    valor: d(fila.adelanto),
    columna: colAdelanto,
  });

  // 0706 Otros descuentos en una sola línea
  agregarConcepto({
    codigo: "0706",
    seccion: "DESCUENTO",
    valor: d(fila.desc_exceso),
    columna: colsOtros[0],
  });
  agregarConcepto({
    codigo: "0706",
    seccion: "DESCUENTO",
    valor: d(fila.desc_prestamo),
    columna: colsOtros[1],
  });
  agregarConcepto({
    codigo: "0706",
    seccion: "DESCUENTO",
    valor: d(fila.desc_perdida),
    columna: colsOtros[2],
  });
  agregarConcepto({
    codigo: "0706",
    seccion: "DESCUENTO",
    valor: d(fila.desc_alimentacion),
    columna: colsOtros[3],
  });

  // 0703 Mandato judicial por alimentos
  agregarConcepto({
    codigo: "0703",
    seccion: "DESCUENTO",
    valor: d(fila.mandato_judicial),
    columna: colJudicial,
  });

  // Aportes del trabajador: ONP / AFP / 5ta (sumando aportes de liquidación 0114 si existen)
  const onpVal = d(fila.AK_onp)
    .plus(d(decisiones.vacaciones_ajuste_onp))
    .plus(d(liqIntegrada?.onp_vacaciones_0607));
  const comAfpVal = d(fila.AM_comision_afp)
    .plus(d(decisiones.vacaciones_ajuste_afp_com))
    .plus(d(liqIntegrada?.afp_comision_vacaciones_0601));
  const primaAfpVal = d(fila.AN_prima_afp)
    .plus(d(decisiones.vacaciones_ajuste_afp_prima))
    .plus(d(liqIntegrada?.afp_prima_vacaciones_0606));
  const aporteAfpVal = d(fila.AO_aporte_afp)
    .plus(d(decisiones.vacaciones_ajuste_afp_aporte))
    .plus(d(liqIntegrada?.afp_aporte_vacaciones_0608));
  const quintaVal = d(fila.AP_quinta).plus(d(decisiones.vacaciones_ajuste_quinta));

  const tieneOnp = onpVal.gt(0);
  const tieneAfp = comAfpVal.gt(0) || primaAfpVal.gt(0) || aporteAfpVal.gt(0);
  const tipoRegimenMaestro = vinculacion.vinculo?.persona.sistema_pension_tipo;

  // Validar concordancia régimen vs descuentos pensionarios
  if (tieneOnp && tieneAfp && !decisiones.regimen_pension_revisado) {
    motivos.push({
      codigo: "PENSION_AFP_Y_ONP_SIMULTANEO",
      categoria: "CONSISTENCIA",
      mensaje: "La fila registra descuentos simultáneos de ONP y AFP. No se suman automáticamente.",
      columna: "AK/AM-AO",
      dato_observado: `ONP=${onpVal.toFixed(2)}, AFP=${comAfpVal.plus(primaAfpVal).plus(aporteAfpVal).toFixed(2)}`,
      accion_requerida: "Revisar régimen pensionario y descuentos en la fila origen.",
      bloqueante: true,
    });
  } else if (
    tipoRegimenMaestro === "ONP" &&
    tieneAfp &&
    !decisiones.regimen_pension_revisado
  ) {
    motivos.push({
      codigo: "PENSION_INCONGRUENTE_ONP",
      categoria: "CONSISTENCIA",
      mensaje: "Maestro indica ONP pero Excel trae aportes AFP.",
      columna: "AL",
      dato_observado: `AL=${fila.AL_afp_codigo || ""}`,
      accion_requerida: "Confirmar régimen correcto del periodo.",
      bloqueante: true,
    });
  } else if (
    tipoRegimenMaestro === "AFP" &&
    tieneOnp &&
    !decisiones.regimen_pension_revisado
  ) {
    motivos.push({
      codigo: "PENSION_INCONGRUENTE_AFP",
      categoria: "CONSISTENCIA",
      mensaje: "Maestro indica AFP pero Excel trae descuento ONP.",
      columna: "AK",
      dato_observado: `ONP=${onpVal.toFixed(2)}`,
      accion_requerida: "Confirmar régimen correcto del periodo.",
      bloqueante: true,
    });
  } else if (
    tipoRegimenMaestro === "NINGUNO" &&
    (tieneOnp || tieneAfp) &&
    !decisiones.regimen_pension_revisado
  ) {
    motivos.push({
      codigo: "PENSION_SIN_REGIMEN_CON_DESCUENTO",
      categoria: "CONSISTENCIA",
      mensaje: "Maestro indica Sin Régimen Pensionario pero existen descuentos pensionarios.",
      columna: "AK/AL",
      dato_observado: `ONP=${onpVal.toFixed(2)}, AFP=${comAfpVal.plus(primaAfpVal).plus(aporteAfpVal).toFixed(2)}`,
      accion_requerida: "Verificar ausencia de descuentos o actualizar régimen.",
      bloqueante: true,
    });
  }

  // 0605 Quinta categoría: SIEMPRE mostrar 0.00 si está vacío o en cero (patrón R08)
  agregarConcepto({
    codigo: "0605",
    seccion: "APORTE_TRABAJADOR",
    valor: quintaVal,
    columna: "AP",
    forzarMostrarEnCero: true,
  });

  // 0607 ONP o tres líneas de AFP (0601, 0606, 0608 incluso comisión 0.00)
  const mostrarAfp =
    tipoRegimenMaestro === "AFP" ||
    (!tipoRegimenMaestro && tieneAfp) ||
    (tieneAfp && !tieneOnp);
  const mostrarOnp =
    tipoRegimenMaestro === "ONP" ||
    (!tipoRegimenMaestro && tieneOnp) ||
    (tieneOnp && !tieneAfp);

  if (mostrarOnp && !mostrarAfp) {
    agregarConcepto({
      codigo: "0607",
      seccion: "APORTE_TRABAJADOR",
      valor: onpVal,
      columna: "AK",
      forzarMostrarEnCero: tipoRegimenMaestro === "ONP" && onpVal.isZero(),
    });
  } else if (mostrarAfp && !mostrarOnp) {
    // Mostrar las 3 líneas AFP incluso comisión cero
    agregarConcepto({
      codigo: "0601",
      seccion: "APORTE_TRABAJADOR",
      valor: comAfpVal,
      columna: "AM",
      forzarMostrarEnCero: true,
    });
    agregarConcepto({
      codigo: "0606",
      seccion: "APORTE_TRABAJADOR",
      valor: primaAfpVal,
      columna: "AN",
      forzarMostrarEnCero: true,
    });
    agregarConcepto({
      codigo: "0608",
      seccion: "APORTE_TRABAJADOR",
      valor: aporteAfpVal,
      columna: "AO",
      forzarMostrarEnCero: true,
    });
  }

  // --------------------------------------------------------------------------
  // 6. Días y Jornada Ordinaria
  // --------------------------------------------------------------------------
  const fechaIngresoEfectiva =
    vinculacion.vinculo?.fecha_ingreso || fila.fecha_ingreso_raw || null;
  const fechaCeseEfectiva =
    liqIntegrada?.fecha_cese ||
    decisiones.fecha_cese_confirmada ||
    vinculacion.vinculo?.fecha_cese ||
    null;

  let diaInicio = 1;
  if (fechaIngresoEfectiva && fechaIngresoEfectiva > inicioMesIso) {
    if (fechaIngresoEfectiva <= finMesIso) {
      diaInicio = Number(fechaIngresoEfectiva.slice(8, 10));
    } else {
      diaInicio = diasMes + 1;
    }
  }
  let diaFin = diasMes;
  if (fechaCeseEfectiva && fechaCeseEfectiva < finMesIso) {
    if (fechaCeseEfectiva >= inicioMesIso) {
      diaFin = Number(fechaCeseEfectiva.slice(8, 10));
    } else {
      diaFin = 0;
    }
  }

  const diasIntervalo = Math.max(0, diaFin - diaInicio + 1);
  const esMesCompleto = diaInicio === 1 && diaFin === diasMes;

  const suspensiones: SuspensionBoleta[] = Array.from(suspensionesMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tipo, dias]) => ({
      tipo,
      motivo: catalogoSuspensiones[tipo]?.nombre || `SUSPENSIÓN ${tipo}`,
      dias,
    }));

  const diasSubsidiados = suspensiones
    .filter((s) => s.tipo === "21" || s.tipo === "22")
    .reduce((acc, s) => acc + s.dias, 0);

  const diasNoLaborados = suspensiones
    .filter((s) => s.tipo !== "21" && s.tipo !== "22")
    .reduce((acc, s) => acc + s.dias, 0);

  const diasLaboradosCalc =
    decisiones.dias_laborados_override !== undefined &&
    decisiones.dias_laborados_override !== null
      ? decisiones.dias_laborados_override
      : Math.max(0, diasIntervalo - diasNoLaborados - diasSubsidiados);

  if (diasLaboradosCalc + diasNoLaborados + diasSubsidiados !== diasIntervalo) {
    motivos.push({
      codigo: "DIAS_SUMA_INTERVALO",
      categoria: "JORNADA",
      mensaje: `Días laborados (${diasLaboradosCalc}) + no laborados (${diasNoLaborados}) + subsidiados (${diasSubsidiados}) no suman el intervalo activo del mes (${diasIntervalo}).`,
      columna: "L-U",
      dato_observado: `${diasLaboradosCalc}+${diasNoLaborados}+${diasSubsidiados} ≠ ${diasIntervalo}`,
      accion_requerida: "Revisar fechas del vínculo y días de suspensión.",
      bloqueante: true,
    });
  }

  // Parseo de horas descontadas V
  const vParsed = parsearMagnitudHorasV(fila.V_horas_desc);
  if (vParsed.invalido) {
    motivos.push({
      codigo: "HORAS_V_TEXTO_INVALIDO",
      categoria: "JORNADA",
      mensaje: `Columna V (Horas descontadas) tiene formato no interpretable: "${vParsed.textoOriginal}".`,
      columna: "V",
      dato_observado: vParsed.textoOriginal,
      accion_requerida: "Editar manualmente la jornada ordinaria del periodo.",
      bloqueante: true,
    });
  }

  // Determinar jornada diaria (prioridad: override usuario -> maestro vigente -> estimación desde X)
  const jornadaMaestro = obtenerJornadaMaestroVigente(vinculacion.vinculo, finMesIso);
  let jornadaDiaria: number | null = null;
  let jornadaEstimada = false;
  let horasMensualesFijas: number | null = null;

  if (
    decisiones.jornada_diaria_override !== undefined &&
    decisiones.jornada_diaria_override !== null
  ) {
    jornadaDiaria = decisiones.jornada_diaria_override;
  } else if (jornadaMaestro) {
    jornadaDiaria = jornadaMaestro.horas_diarias;
    horasMensualesFijas = jornadaMaestro.horas_mensuales_fijas;
  } else {
    const sueldoX = d(fila.X_sueldo_ref);
    const basicoRef = d(parametros.basico_referencia_jornada || parametros.rmv || 1230);
    if (sueldoX.gt(0) && basicoRef.gt(0)) {
      jornadaEstimada = true;
      if (sueldoX.gte(basicoRef)) {
        jornadaDiaria = 8;
      } else {
        jornadaDiaria = sueldoX.div(basicoRef).times(8).toDecimalPlaces(2).toNumber();
      }
    }
  }

  const esJornadaEstandar =
    jornadaDiaria !== null && [4, 5, 6, 8].includes(jornadaDiaria);

  if (jornadaDiaria === null) {
    motivos.push({
      codigo: "JORNADA_FALTANTE",
      categoria: "JORNADA",
      mensaje: "No se pudo determinar la jornada diaria (falta en maestro y sueldo X de referencia).",
      columna: "X",
      dato_observado: String(fila.X_sueldo_ref ?? "(vacío)"),
      accion_requerida: "Confirmar jornada diaria y horas ordinarias.",
      bloqueante: true,
    });
  } else if (jornadaEstimada && !esJornadaEstandar && !decisiones.jornada_confirmada) {
    motivos.push({
      codigo: "JORNADA_FRACCIONARIA_POR_CONFIRMAR",
      categoria: "JORNADA",
      mensaje: `Jornada diaria estimada desde X (${fila.X_sueldo_ref}) resultó fraccionaria o especial: ${jornadaDiaria} h/día.`,
      columna: "X",
      dato_observado: `${jornadaDiaria} h/día`,
      accion_requerida: "Confirmar o ajustar jornada diaria y horas del mes.",
      bloqueante: true,
    });
  }

  // Calcular horas y minutos ordinarios
  let horasOrdinarias: number | null = null;
  let minutosOrdinarios = 0;

  if (
    decisiones.horas_ordinarias_override !== undefined &&
    decisiones.horas_ordinarias_override !== null
  ) {
    horasOrdinarias = decisiones.horas_ordinarias_override;
    minutosOrdinarios = decisiones.minutos_ordinarios_override ?? 0;
  } else if (jornadaDiaria !== null && diasIntervalo > 0) {
    const feriadosSet = new Set(parametros.feriados_mes || []);
    const sinIncidencias = diasNoLaborados === 0 && diasSubsidiados === 0;

    let horasBrutasDecimal: Decimal | null = null;
    if (horasMensualesFijas !== null && esMesCompleto && sinIncidencias) {
      horasBrutasDecimal = new Decimal(horasMensualesFijas);
    } else if (jornadaDiaria === 4) {
      if (esMesCompleto && sinIncidencias) {
        horasBrutasDecimal = new Decimal(90);
      } else {
        // Regla 6: Si jornada de 4 horas es parcial o con incidencias -> proponer revisión editable
        const habiles = contarDiasHabilesEnIntervalo(
          periodo.anio,
          periodo.mes,
          diaInicio,
          diaFin,
          feriadosSet
        );
        const habilesNetos = Math.max(0, habiles - diasNoLaborados - diasSubsidiados);
        horasBrutasDecimal = new Decimal(habilesNetos).times(4);
        if (!decisiones.jornada_confirmada) {
          motivos.push({
            codigo: "JORNADA_4H_PARCIAL",
            categoria: "JORNADA",
            mensaje:
              "Jornada de 4 horas en mes parcial o con incidencias: requiere confirmar horas ordinarias editables.",
            columna: "G/X",
            dato_observado: `Propuesta: ${horasBrutasDecimal.minus(vParsed.horas).toFixed(2)}h`,
            accion_requerida: "Confirmar o editar horas y minutos ordinarios.",
            bloqueante: true,
          });
        }
      }
    } else {
      const habiles = contarDiasHabilesEnIntervalo(
        periodo.anio,
        periodo.mes,
        diaInicio,
        diaFin,
        feriadosSet
      );
      const diasAusenciaTotal = diasNoLaborados + diasSubsidiados;
      const habilesEfectivos = Math.max(0, habiles - diasAusenciaTotal);
      horasBrutasDecimal = new Decimal(habilesEfectivos).times(jornadaDiaria);
    }

    if (horasBrutasDecimal !== null) {
      const netas = horasBrutasDecimal.minus(vParsed.horas);
      if (netas.lt(0)) {
        horasOrdinarias = 0;
        minutosOrdinarios = 0;
        motivos.push({
          codigo: "JORNADA_HORAS_NEGATIVAS",
          categoria: "JORNADA",
          mensaje: `El cálculo de horas ordinarias resultó negativo (${netas.toFixed(2)} h).`,
          columna: "V",
          dato_observado: String(fila.V_horas_desc ?? ""),
          accion_requerida: "Corregir manualmente horas y minutos ordinarios.",
          bloqueante: true,
        });
      } else {
        const totalMinutos = netas.times(60).round().toNumber();
        horasOrdinarias = Math.floor(totalMinutos / 60);
        minutosOrdinarios = totalMinutos % 60;
      }
    }
  } else {
    horasOrdinarias = 0;
    minutosOrdinarios = 0;
  }

  const jornada: JornadaCalculada = {
    dias_intervalo: diasIntervalo,
    dias_laborados: diasLaboradosCalc,
    dias_no_laborados: diasNoLaborados,
    dias_subsidiados: diasSubsidiados,
    jornada_diaria_aplicada: jornadaDiaria,
    jornada_estimada: jornadaEstimada,
    horas_ordinarias: horasOrdinarias,
    minutos_ordinarios: minutosOrdinarios,
    horas_descontadas_v: vParsed.horas,
  };

  // --------------------------------------------------------------------------
  // 7. Aportes del Empleador (0803, 0804, 0805, 0810)
  // --------------------------------------------------------------------------
  // Calcular base afecta a EsSalud a partir de los ingresos afectos desduplicados
  let baseAfectaEssalud = new Decimal(0);
  for (const item of lineasMap.values()) {
    if (item.seccion === "INGRESO" && item.afecto_essalud) {
      baseAfectaEssalud = baseAfectaEssalud.plus(
        item.importeExacto.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      );
    }
  }

  // Seguros mensuales obligatorios por empresa (sin prorrateo)
  if (
    !segurosEmpresa ||
    !segurosEmpresa.confirmado ||
    segurosEmpresa.vida_ley_0803 === null ||
    segurosEmpresa.sctr_pension_0805 === null ||
    segurosEmpresa.sctr_salud_0810 === null
  ) {
    motivos.push({
      codigo: "CONFIG_SEGUROS_INCOMPLETOS",
      categoria: "CONFIGURACION",
      mensaje: `Faltan confirmar los seguros mensuales (0803, 0805, 0810) para ${vinculacion.empresa?.razon_social || fila.empresa_raw} en ${String(periodo.mes).padStart(2, "0")}/${periodo.anio}.`,
      accion_requerida: "Ir a Configuración Mensual, ingresar y confirmar los tres seguros de la empresa.",
      bloqueante: true,
    });
  } else {
    agregarConcepto({
      codigo: "0803",
      seccion: "APORTE_EMPLEADOR",
      valor: new Decimal(segurosEmpresa.vida_ley_0803),
      columna: "CONFIG",
      forzarMostrarEnCero: true,
    });
    agregarConcepto({
      codigo: "0805",
      seccion: "APORTE_EMPLEADOR",
      valor: new Decimal(segurosEmpresa.sctr_pension_0805),
      columna: "CONFIG",
      forzarMostrarEnCero: true,
    });
    agregarConcepto({
      codigo: "0810",
      seccion: "APORTE_EMPLEADOR",
      valor: new Decimal(segurosEmpresa.sctr_salud_0810),
      columna: "CONFIG",
      forzarMostrarEnCero: true,
    });
  }

  // EsSalud 0804
  const tasaEssalud = new Decimal(parametros.tasa_essalud || 0.09);
  const rmv = new Decimal(parametros.rmv || 1230);

  if (hayIndicioSubsidio || diasSubsidiadosTotal > 0 || montoSubsidioTotal.gt(0)) {
    // Excepción por subsidio: exige base proporcional validada
    if (
      decisiones.base_essalud_subsidio === undefined ||
      decisiones.base_essalud_subsidio === null
    ) {
      motivos.push({
        codigo: "SUBSIDIO_BASE_ESSALUD_PENDIENTE",
        categoria: "SUBSIDIO",
        mensaje:
          "Periodo con subsidio: SUNAT determina base mínima proporcional a días no subsidiados. Ingrese la base afecta validada.",
        columna: "M/N",
        dato_observado: `Base remunerativa: S/ ${baseAfectaEssalud.toFixed(2)}`,
        accion_requerida: "Ingresar la base EsSalud ajustada validada por planillas.",
        bloqueante: true,
      });
    } else {
      const baseSub = new Decimal(decisiones.base_essalud_subsidio);
      const aporte0804 = baseSub.times(tasaEssalud);
      agregarConcepto({
        codigo: "0804",
        seccion: "APORTE_EMPLEADOR",
        valor: aporte0804,
        columna: "ESSALUD_SUBSIDIO",
        forzarMostrarEnCero: true,
      });
      baseAfectaEssalud = baseSub;
    }
  } else if (baseAfectaEssalud.lte(0)) {
    // Periodo sin remuneración afecta -> revisar aparte
    if (
      decisiones.base_essalud_subsidio !== undefined &&
      decisiones.base_essalud_subsidio !== null
    ) {
      const baseManual = new Decimal(decisiones.base_essalud_subsidio);
      agregarConcepto({
        codigo: "0804",
        seccion: "APORTE_EMPLEADOR",
        valor: baseManual.times(tasaEssalud),
        columna: "ESSALUD_MANUAL",
        forzarMostrarEnCero: true,
      });
    } else {
      motivos.push({
        codigo: "ESSALUD_SIN_BASE_AFECTA",
        categoria: "CONSISTENCIA",
        mensaje:
          "Trabajador sin remuneración afecta en el periodo. Revisar base EsSalud antes de emitir.",
        columna: "Y-AJ",
        dato_observado: "Base afecta = 0.00",
        accion_requerida: "Confirmar base EsSalud (0.00 o monto aplicable) en el panel de revisión.",
        bloqueante: true,
      });
    }
  } else {
    // EsSalud ordinario: 9% del mayor entre base afecta y RMV vigente al último día del periodo
    const baseFinal = Decimal.max(baseAfectaEssalud, rmv);
    const aporte0804 = baseFinal.times(tasaEssalud);
    agregarConcepto({
      codigo: "0804",
      seccion: "APORTE_EMPLEADOR",
      valor: aporte0804,
      columna: "ESSALUD_ORD",
      forzarMostrarEnCero: true,
    });
  }

  // --------------------------------------------------------------------------
  // 8. Consolidación de líneas redondeadas a 2 decimales y cálculo del Neto R08
  // --------------------------------------------------------------------------
  const lineas: LineaConceptoBoleta[] = Array.from(lineasMap.values())
    .map((item) => ({
      codigo: item.codigo,
      concepto: item.concepto,
      seccion: item.seccion,
      importe: item.importeExacto
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber(),
      afecto_essalud: item.afecto_essalud,
      detalle_origen: item.detalle_origen,
    }))
    .sort((a, b) => {
      const sDiff = ORDEN_SECCION[a.seccion] - ORDEN_SECCION[b.seccion];
      if (sDiff !== 0) return sDiff;
      return a.codigo.localeCompare(b.codigo);
    });

  let totalIngresos = new Decimal(0);
  let totalDescuentos = new Decimal(0);
  let totalAportesTrabajador = new Decimal(0);
  let totalAportesEmpleador = new Decimal(0);

  for (const l of lineas) {
    const val = new Decimal(l.importe);
    if (l.seccion === "INGRESO") totalIngresos = totalIngresos.plus(val);
    else if (l.seccion === "DESCUENTO") totalDescuentos = totalDescuentos.plus(val);
    else if (l.seccion === "APORTE_TRABAJADOR")
      totalAportesTrabajador = totalAportesTrabajador.plus(val);
    else if (l.seccion === "APORTE_EMPLEADOR")
      totalAportesEmpleador = totalAportesEmpleador.plus(val);
  }

  const netoBoleta = totalIngresos
    .minus(totalDescuentos)
    .minus(totalAportesTrabajador)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const netoExcel = d(fila.neto_total_excel).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP
  );
  const diferenciaNeto = netoBoleta.minus(netoExcel).toDecimalPlaces(2);
  const absDiff = diferenciaNeto.abs();

  // Controles de neto (Section 9)
  if (netoBoleta.lt(0)) {
    motivos.push({
      codigo: "NETO_NEGATIVO",
      categoria: "CONSISTENCIA",
      mensaje: `El neto calculado es negativo (S/ ${netoBoleta.toFixed(2)}; Excel muestra S/ ${netoExcel.toFixed(2)}). No se oculta convirtiéndolo a cero.`,
      columna: variante === "NUEVA_ASISTENCIA_PERFECTA" ? "BB" : "BA",
      dato_observado: `Neto R08: ${netoBoleta.toFixed(2)} vs Excel: ${netoExcel.toFixed(2)}`,
      accion_requerida: "Revisar descuentos/renuncia en planilla antes de emitir.",
      bloqueante: true,
    });
  } else if (absDiff.gt(0.01)) {
    // Verificar si la diferencia está explicada por vacaciones pagadas aparte (0118) o subsidio o diferencia autorizada
    const diferenciaPorVacaciones =
      montoVac.gt(0) &&
      diferenciaNeto
        .minus(
          montoVac
            .minus(d(decisiones.vacaciones_ajuste_onp))
            .minus(d(decisiones.vacaciones_ajuste_afp_com))
            .minus(d(decisiones.vacaciones_ajuste_afp_prima))
            .minus(d(decisiones.vacaciones_ajuste_afp_aporte))
            .minus(d(decisiones.vacaciones_ajuste_quinta))
        )
        .abs()
        .lte(0.05);

    const diferenciaPorSubsidio =
      montoSubsidioTotal.gt(0) &&
      diferenciaNeto.minus(montoSubsidioTotal).abs().lte(0.05);

    const diferenciaPorLiquidacion =
      liqIntegrada !== null &&
      diferenciaNeto.minus(d(liqIntegrada.neto_liquidacion)).abs().lte(0.05);

    if (diferenciaPorLiquidacion) {
      advertencias.push(
        `Boleta de baja con Liquidación v${liqIntegrada.version} integrada (Neto liquidación: S/ ${liqIntegrada.neto_liquidacion.toFixed(2)} + Neto planilla: S/ ${netoExcel.toFixed(2)} = S/ ${netoBoleta.toFixed(2)}).`
      );
    } else if (diferenciaPorVacaciones) {
      advertencias.push(
        `Conciliación explicada por vacaciones pagadas aparte (0118 = S/ ${montoVac.toFixed(2)}): Neto boleta S/ ${netoBoleta.toFixed(2)} vs Neto planilla S/ ${netoExcel.toFixed(2)}.`
      );
    } else if (diferenciaPorSubsidio) {
      advertencias.push(
        `Diferencia de S/ ${diferenciaNeto.toFixed(2)} explicada por subsidio (N = S/ ${montoSubsidioTotal.toFixed(2)}) no sumado en el neto ordinario de Excel.`
      );
    } else if (decisiones.diferencia_neto_autorizada) {
      advertencias.push(
        `Diferencia de neto autorizada (S/ ${diferenciaNeto.toFixed(2)}): ${decisiones.motivo_diferencia_neto || "Autorizado por planillas"}.`
      );
    } else {
      motivos.push({
        codigo: "NETO_DIFERENCIA_SIN_SUSTENTO",
        categoria: "CONSISTENCIA",
        mensaje: `Diferencia de S/ ${diferenciaNeto.toFixed(2)} entre neto R08 (S/ ${netoBoleta.toFixed(2)}) y neto Excel (S/ ${netoExcel.toFixed(2)}).`,
        columna: variante === "NUEVA_ASISTENCIA_PERFECTA" ? "BB" : "BA",
        dato_observado: `R08=${netoBoleta.toFixed(2)} vs Excel=${netoExcel.toFixed(2)}`,
        accion_requerida:
          "Revisar importes de origen o registrar sustento de conciliación (vacaciones/concepto aparte).",
        bloqueante: true,
      });
    }
  } else if (absDiff.eq(0.01)) {
    advertencias.push(
      `Diferencia de S/ 0.01 por redondeo entre neto R08 (S/ ${netoBoleta.toFixed(2)}) y Excel (S/ ${netoExcel.toFixed(2)}).`
    );
  }

  // Controles internos del Excel (solo advertencia si diff_bruto/neto_rem/neto_previo > 0.01)
  if (Math.abs(controlExcel.diff_bruto) > 0.01) {
    advertencias.push(
      `Control interno Excel: AJ difiere de suma(Y..AI) en S/ ${controlExcel.diff_bruto.toFixed(2)}.`
    );
  }
  if (Math.abs(controlExcel.diff_neto_rem) > 0.01) {
    advertencias.push(
      `Control interno Excel: AQ difiere del cálculo remunerativo neto en S/ ${controlExcel.diff_neto_rem.toFixed(2)}.`
    );
  }
  if (Math.abs(controlExcel.diff_neto_previo) > 0.01) {
    advertencias.push(
      `Control interno Excel: neto previo difiere en S/ ${controlExcel.diff_neto_previo.toFixed(2)}.`
    );
  }

  // --------------------------------------------------------------------------
  // 9. Estado final de la fila
  // --------------------------------------------------------------------------
  const tieneBloqueantes = motivos.some((m) => m.bloqueante);
  let estado: EstadoFilaBoleta;
  if (esCeseConfirmadoSinLiq) {
    estado = "CESE_LIQUIDACION";
  } else if (tieneBloqueantes) {
    estado = "PENDIENTE";
  } else if (yaGenerada && !requiereReconfirmacion) {
    estado = "GENERADO";
  } else {
    estado = "LISTO";
  }

  return {
    estado,
    lineas,
    suspensiones,
    jornada,
    totales: {
      total_ingresos: totalIngresos.toDecimalPlaces(2).toNumber(),
      total_descuentos: totalDescuentos.toDecimalPlaces(2).toNumber(),
      total_aportes_trabajador: totalAportesTrabajador
        .toDecimalPlaces(2)
        .toNumber(),
      neto_boleta: netoBoleta.toNumber(),
      neto_excel: netoExcel.toNumber(),
      diferencia_neto: diferenciaNeto.toNumber(),
      base_afecta_essalud: baseAfectaEssalud.toDecimalPlaces(2).toNumber(),
      total_aportes_empleador: totalAportesEmpleador
        .toDecimalPlaces(2)
        .toNumber(),
    },
    control_excel: controlExcel,
    motivos_pendientes: motivos,
    advertencias,
    posible_cese_detectado: ceseInfo.detectado,
    terminos_cese_encontrados: ceseInfo.terminos,
  };
}
