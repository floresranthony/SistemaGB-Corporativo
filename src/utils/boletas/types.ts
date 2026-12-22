export type VariantePlanilla = "ANTIGUA" | "NUEVA_ASISTENCIA_PERFECTA";

export type SeccionBoleta =
  | "INGRESO"
  | "DESCUENTO"
  | "APORTE_TRABAJADOR"
  | "APORTE_EMPLEADOR";

export type EstadoFilaBoleta =
  | "LISTO"
  | "PENDIENTE"
  | "CESE_LIQUIDACION"
  | "GENERADO";

export type EstadoVinculacion =
  | "VINCULADO"
  | "SIN_EMPRESA"
  | "SIN_DOCUMENTO"
  | "NO_ENCONTRADO"
  | "AMBIGUO"
  | "DUPLICADO_EXCEL"
  | "FECHA_INCOMPATIBLE";

export type ClaveConceptoEmpresa =
  | "Z_NOCTURNO"
  | "AD_SERV_ESP"
  | "AG_REINTEGRO"
  | "AS_BONO_EXT"
  | "AH_DEV_5TA"
  | "AI_UTILIDADES";

export interface PeriodoSeleccionado {
  anio: number;
  mes: number; // 1..12
}

export interface EmpresaMaestro {
  id: number;
  ruc: string;
  razon_social: string;
  aliases_planilla: string[];
  logo_url?: string | null;
  activo?: boolean;
}

export interface TipoDocumentoMaestro {
  id: number;
  codigo: string;
  nombre: string;
  codigo_sunat?: string | null;
}

export interface SistemaPensionMaestro {
  id: number;
  nombre: string;
  tipo: "ONP" | "AFP" | "NINGUNO";
  nombre_boleta?: string | null;
  aliases_planilla?: string[];
}

export interface JornadaVigenciaMaestro {
  id?: number;
  vinculo_laboral_id: number;
  horas_diarias: number;
  horas_mensuales_fijas?: number | null;
  origen: "MAESTRO" | "ESTIMADO_CONFIRMADO" | "MANUAL";
  vigente_desde: string; // YYYY-MM-DD
  vigente_hasta?: string | null;
}

export interface VinculoMaestro {
  id: number;
  persona_id: number;
  empresa_interna_id: number;
  tipo_trabajador_nombre: string;
  cargo_nombre?: string | null;
  regimen_laboral_nombre?: string | null;
  dias_vacaciones_anual?: number; // 30 = GENERAL, 15 = ESPECIAL
  fecha_ingreso: string | null; // YYYY-MM-DD
  fecha_cese: string | null; // YYYY-MM-DD
  estado: string;
  sueldo_basico: number;
  persona: {
    id: number;
    tipo_documento_id: number;
    tipo_documento_codigo: string;
    tipo_documento_sunat: string;
    numero_documento: string;
    nombres: string;
    apellidos: string;
    sistema_pension_id: number;
    sistema_pension_nombre: string;
    sistema_pension_boleta: string;
    sistema_pension_tipo: "ONP" | "AFP" | "NINGUNO";
    sistema_pension_aliases: string[];
    codigo_cuss_afp: string | null;
    condicion_domicilio: string;
    otros_empleadores_quinta: boolean;
  };
  jornadas?: JornadaVigenciaMaestro[];
}

export interface ConceptoEmpresaConfig {
  id?: number;
  empresa_interna_id: number;
  clave_origen: ClaveConceptoEmpresa;
  codigo: string | null; // 4 chars
  nombre_boleta: string;
  afecto_essalud: boolean;
  estado: "CONFIRMADO" | "POR_CONFIRMAR";
  vigente_desde: string;
  vigente_hasta?: string | null;
}

export interface SegurosEmpresaPeriodo {
  empresa_interna_id: number;
  vida_ley_0803: number | null;
  sctr_pension_0805: number | null;
  sctr_salud_0810: number | null;
  confirmado: boolean;
  version?: number;
}

export interface ParametrosPeriodoConfig {
  rmv: number; // e.g., 1130 up to Sep 2026, 1230 from Oct 2026
  tasa_essalud: number; // 0.09
  basico_referencia_jornada: number; // e.g., 1130 or 1230
  feriados_mes: string[]; // YYYY-MM-DD dates in selected month
  catalogo_conceptos: Record<
    string,
    { nombre: string; seccion: SeccionBoleta; afecto_essalud: boolean }
  >;
  catalogo_suspensiones: Record<string, { nombre: string; categoria: string }>;
}

export interface ValorCeldaRaw {
  raw: string | number | null;
  texto?: string;
  esErrorFormula?: boolean;
  errorCodigo?: string;
}

export interface FilaExcelCompact {
  fila_excel: number;
  empresa_raw: string;
  nombre_raw: string;
  documento_raw: string;
  unidad?: string;
  ubicacion?: string;
  horario?: string;
  fecha_ingreso_raw?: string | null; // ISO YYYY-MM-DD if parsed or original text
  cargo?: string;
  banco?: string;
  // Incidencias L..W
  L_dm?: string | number | null;
  M_subsidio_dias?: string | number | null;
  N_subsidio_monto?: string | number | null;
  O_vacaciones_dias?: string | number | null;
  P_vacaciones_monto?: string | number | null;
  Q_lic_con_goce?: string | number | null;
  R_lic_sin_goce?: string | number | null;
  S_fj_permiso?: string | number | null;
  T_fi?: string | number | null;
  U_sancion?: string | number | null;
  V_horas_desc?: string | number | null;
  W_dias_base30?: string | number | null;
  // Remuneraciones X..AI
  X_sueldo_ref?: number | null;
  Y_basico?: number | null;
  Z_nocturno?: number | null;
  AA_asig_familiar?: number | null;
  AB_he_25?: number | null;
  AC_he_35?: number | null;
  AD_serv_esp_rem?: number | null;
  AE_descanso_trab?: number | null;
  AF_feriados?: number | null;
  AG_reintegro?: number | null;
  AH_dev_quinta?: number | null;
  AI_utilidades?: number | null;
  // Controles y pensiones AJ..AQ
  AJ_total_bruto?: number | null;
  AK_onp?: number | null;
  AL_afp_codigo?: string | null;
  AM_comision_afp?: number | null;
  AN_prima_afp?: number | null;
  AO_aporte_afp?: number | null;
  AP_quinta?: number | null;
  AQ_rem_neta?: number | null;
  // No remunerativos y neto previo
  AR_movilidad?: number | null;
  AS_serv_esp_no_rem?: number | null;
  AT_asistencia_perfecta?: number | null; // solo en NUEVA_ASISTENCIA_PERFECTA
  AU_alimentacion?: number | null; // AT en ANTIGUA, AU en NUEVA
  neto_previo?: number | null; // AU en ANTIGUA, AV en NUEVA
  // Descuentos
  adelanto?: number | null; // AV en ANTIGUA, AW en NUEVA
  desc_exceso?: number | null; // AW / AX
  desc_prestamo?: number | null; // AX / AY
  desc_perdida?: number | null; // AY / AZ
  desc_alimentacion?: number | null; // AZ / BA
  neto_total_excel?: number | null; // BA / BB
  mandato_judicial?: number | null; // BB / BC
  // Observaciones
  observaciones?: string | null;
  motivo_descuento?: string | null;
  // Errores de fórmula en celdas relevantes de la fila
  errores_formula?: Array<{ columna: string; valor: string }>;
}

export interface ControlInternoExcel {
  diff_bruto: number; // AJ - sum(Y..AI)
  diff_neto_rem: number; // AQ - (AJ - AK - AM - AN - AO - AP)
  diff_neto_previo: number; // neto_previo - (AQ + AR + AS + AT + alim)
  diff_neto_final: number; // neto_total_excel - (neto_previo - descuentos - judicial)
  neto_final_esperado: number;
}

export interface ResultadoParseoExcel {
  ok: boolean;
  error_fatal?: string;
  hoja_detectada: string;
  titulo_b2: string;
  periodo_b2?: { anio: number; mes: number } | null;
  periodo_coincide: boolean;
  variante: VariantePlanilla;
  filas: FilaExcelCompact[];
  incidencias_globales: string[];
  conteo_por_empresa_raw: Record<string, number>;
  filas_ignoradas: number;
}

export interface DesgloseLicenciaGoce {
  codigo_suspension: string; // e.g., '28', '32', '26'
  dias: number;
}

export interface DesgloseSubsidio {
  tipo: "ENFERMEDAD" | "MATERNIDAD"; // 21/0916 vs 22/0915
  dias: number;
  monto: number;
}

export interface DecisionesUsuarioFila {
  // Vinculación manual autorizada (cuando el Excel trae error de digitación en DNI o ambigüedad)
  vinculo_laboral_id_manual?: number | null;
  motivo_vinculacion_manual?: string | null;

  // Subsidios
  subsidios?: DesgloseSubsidio[];
  ad_incluye_subsidio?: boolean; // Si AD y N son ambos positivos y diferentes, usuario aclara
  ad_remanente_remunerativo?: number | null; // Si AD > N y ambos coexisten
  base_essalud_subsidio?: number | null; // Base proporcional validada por planillas para 0804 con subsidio

  // Licencias con goce (Q) y aclaraciones de texto en incidencias
  licencias_con_goce?: DesgloseLicenciaGoce[];
  aclaracion_s_dias?: number | null; // Cuando S trae texto como '7NP' o '7NT'
  aclaracion_r_dias?: number | null;
  aclaracion_incidencias_notas?: string | null;

  // Vacaciones pagadas aparte
  vacaciones_dias_manual?: number | null;
  vacaciones_bruto_manual?: number | null;
  vacaciones_deducciones_validadas?: boolean;
  vacaciones_ajuste_onp?: number | null;
  vacaciones_ajuste_afp_com?: number | null;
  vacaciones_ajuste_afp_prima?: number | null;
  vacaciones_ajuste_afp_aporte?: number | null;
  vacaciones_ajuste_quinta?: number | null;
  vacaciones_nota_conciliacion?: string | null;

  // Jornada y días
  jornada_diaria_override?: number | null;
  jornada_confirmada?: boolean;
  guardar_jornada_con_vigencia?: boolean;
  dias_laborados_override?: number | null;
  horas_ordinarias_override?: number | null;
  minutos_ordinarios_override?: number | null;

  // Ceses y observaciones
  cese_confirmado?: boolean | null; // true = cese confirmado (pendiente liquidación), false = descartado (sigue ordinario)
  fecha_cese_confirmada?: string | null;
  nota_cese?: string | null;

  // Revisión de diferencias / discrepancias / saldos
  discrepancia_maestro_revisada?: boolean;
  regimen_pension_revisado?: boolean;
  diferencia_neto_autorizada?: boolean;
  motivo_diferencia_neto?: string | null;

  // Conceptos especiales (AH / AI)
  ah_codigo_confirmado?: string | null;
  ah_afecto_essalud?: boolean;
  ai_codigo_confirmado?: string | null;
  ai_afecto_essalud?: boolean;

  // Liquidación de Beneficios Sociales aprobada e integrada en R08
  liquidacion_aprobada?: LiquidacionIntegradaR08 | null;
}

export type RegimenLiquidacion = "GENERAL" | "ESPECIAL";

export interface TasaPensionVigencia {
  id?: number;
  codigo_regimen: string; // ONP, INTM, PRIM, PROM, HABM, INTF, PRIF, PROF, HABF, -
  nombre_mostrar: string;
  tipo: "ONP" | "AFP" | "NINGUNO";
  tasa_aporte: number;
  tasa_comision: number;
  tasa_prima: number;
  tasa_total: number;
  vigente_desde: string;
  vigente_hasta?: string | null;
  observacion?: string | null;
}

export interface MesHistoricoVariable {
  anio: number;
  mes: number;
  etiqueta: string; // ej. '2026-08'
  horas_extras: number;
  nocturnidad: number;
  faltas_dias: number;
  origen: "PLANILLA" | "TAREO" | "MANUAL";
}

export interface AjusteManualLiquidacion {
  descripcion: string;
  tipo: "INGRESO" | "DESCUENTO";
  monto: number;
}

export interface InputsLiquidacion {
  fecha_inicio: string; // YYYY-MM-DD
  fecha_cese: string; // YYYY-MM-DD
  regimen_tipo: RegimenLiquidacion;
  motivo_cese?: string;

  // Sueldo y variables
  sueldo_basico: number;
  asignacion_familiar: number;
  ultima_gratificacion_percibida: number;
  meses_variables: MesHistoricoVariable[]; // últimos 6 meses para HE y Nocturnidad

  // Días y faltas (base comercial 30 días/mes)
  faltas_total_vinculo: number; // descuenta del tiempo computable total
  faltas_semestre_cts: number; // descuenta del periodo de CTS trunca
  dias_vacaciones_anios_anteriores: number; // saldo pendiente de periodos previos (desde ControlVacaciones)
  faltas_periodo_vacaciones: number; // faltas que descuentan del periodo vacacional trunco
  meses_grati_completos_override?: number | null; // override opcional para meses completos de gratificación trunca

  // Intereses CTS y ajustes libres (ej. saldo planilla)
  intereses_cts: number;
  ajustes: AjusteManualLiquidacion[];

  // Tasa pensionaria aplicable a Vacaciones Truncas (0114)
  codigo_tasa_pension: string;
  tasa_pension_nombre: string;
  tasa_pension_tipo: "ONP" | "AFP" | "NINGUNO";
  tasa_aporte: number;
  tasa_comision: number;
  tasa_prima: number;
  tasa_total: number;

  // Integración R08
  integrar_en_r08: boolean;
}

export interface ResultadoLiquidacion {
  aplica_beneficios: boolean; // false si días efectivos < 30 (< 1 mes)
  motivo_no_aplica?: string | null;

  // Tiempo computable total (base comercial 30)
  total_dias_comerciales: number;
  dias_no_laborados: number;
  dias_efectivos_laborados: number;
  tiempo_computable: { anios: number; meses: number; dias: number };

  // Promedios y Remuneración Computable
  meses_con_he: number;
  promedio_he: number;
  meses_con_nocturnidad: number;
  promedio_nocturnidad: number;
  sexto_gratificacion: number;
  rem_computable_cts: number;
  rem_computable_vacaciones: number;
  rem_computable_gratificacion: number;

  // 1° CTS Trunca (0904)
  cts: {
    periodo_desde: string;
    periodo_hasta: string;
    dias_computables: number;
    meses: number;
    dias: number;
    base_imponible: number; // 0904
    intereses: number;
    neto: number;
  };

  // 2° Vacaciones Truncas (0114)
  vacaciones: {
    periodo_desde: string;
    periodo_hasta: string;
    anios: number;
    meses: number;
    dias: number;
    bruto_anios: number;
    bruto_meses: number;
    bruto_dias: number;
    base_imponible: number; // 0114
    descuento_anios: number;
    descuento_meses: number;
    descuento_dias: number;
    descuento_total: number;
    desglose_pension: {
      onp_0607: number;
      afp_comision_0601: number;
      afp_prima_0606: number;
      afp_aporte_0608: number;
    };
    neto_anios: number;
    neto_meses: number;
    neto_dias: number;
    neto: number;
  };

  // 3° Gratificaciones Truncas (0407) + Bonif. Extraord. 9% (0313)
  gratificacion: {
    periodo_desde: string;
    periodo_hasta: string;
    meses_completos: number;
    base_gratificacion: number; // 0407
    bonificacion_extraordinaria: number; // 0313 (9%)
    neto: number;
  };

  // 4° Otros ajustes (ingresos/descuentos)
  total_otros_ingresos: number;
  total_otros_descuentos: number;

  // Total a pagar en hoja de liquidación
  total_a_pagar: number;
  total_en_letras: string;
}

export interface LiquidacionIntegradaR08 {
  liquidacion_id?: number | null;
  version: number;
  fecha_cese: string; // YYYY-MM-DD -> corta intervalo y pone Situación = BAJA
  aplica_beneficios: boolean;
  vacaciones_truncas_0114: number;
  bonif_extraord_0313: number;
  grati_proporcional_0407: number;
  cts_trunca_0904: number;
  onp_vacaciones_0607: number;
  afp_comision_vacaciones_0601: number;
  afp_prima_vacaciones_0606: number;
  afp_aporte_vacaciones_0608: number;
  neto_liquidacion: number;
}

export interface SnapshotLiquidacionPDF {
  template_version: string;
  version: number;
  aprobado_en_iso: string;
  empresa: {
    id: number;
    ruc: string;
    razon_social: string;
    logo_url?: string | null;
  };
  firma: {
    vigencia_id: number | null;
    storage_path: string | null;
    firmante_nombre: string | null;
    firmante_cargo: string | null;
  };
  trabajador: {
    persona_id: number;
    vinculo_laboral_id: number;
    apellidos_y_nombres: string;
    documento: string;
    ocupacion: string;
    fecha_inicio: string;
    fecha_cese: string;
    regimen_label: string; // 'GENERAL' | 'ESPECIAL'
  };
  inputs: InputsLiquidacion;
  resultado: ResultadoLiquidacion;
  nombre_archivo_pdf: string;
}

export interface MotivoPendiente {
  codigo: string;
  categoria:
    | "VINCULACION"
    | "SUBSIDIO"
    | "LICENCIA"
    | "VACACIONES"
    | "JORNADA"
    | "CESE"
    | "CONFIGURACION"
    | "CONSISTENCIA"
    | "CONCEPTO_PENDIENTE"
    | "RECONFIRMACION";
  mensaje: string;
  columna?: string;
  dato_observado?: string;
  accion_requerida: string;
  bloqueante: boolean;
}

export interface LineaConceptoBoleta {
  codigo: string; // 4 posiciones ej. '0121'
  concepto: string;
  seccion: SeccionBoleta;
  importe: number; // redondeado a 2 decimales
  afecto_essalud?: boolean;
  detalle_origen: Array<{ columna: string; valor: number }>;
}

export interface SuspensionBoleta {
  tipo: string; // '01', '05', '07', '20', '21', '22', '23', '28', '32'...
  motivo: string;
  dias: number;
}

export interface JornadaCalculada {
  dias_intervalo: number;
  dias_laborados: number;
  dias_no_laborados: number;
  dias_subsidiados: number;
  jornada_diaria_aplicada: number | null;
  jornada_estimada: boolean;
  horas_ordinarias: number | null;
  minutos_ordinarios: number;
  horas_descontadas_v: number;
}

export interface TotalesBoleta {
  total_ingresos: number;
  total_descuentos: number;
  total_aportes_trabajador: number;
  neto_boleta: number;
  neto_excel: number;
  diferencia_neto: number;
  base_afecta_essalud: number;
  total_aportes_empleador: number;
}

export interface ResultadoCalculoFila {
  estado: EstadoFilaBoleta;
  lineas: LineaConceptoBoleta[];
  suspensiones: SuspensionBoleta[];
  jornada: JornadaCalculada;
  totales: TotalesBoleta;
  control_excel: ControlInternoExcel;
  motivos_pendientes: MotivoPendiente[];
  advertencias: string[];
  posible_cese_detectado: boolean;
  terminos_cese_encontrados: string[];
}

export interface SnapshotBoletaR08 {
  template_version: string;
  version: number;
  emitido_en_iso: string;
  fecha_generacion_str: string; // DD/MM/YYYY
  hora_generacion_str: string; // HH:MM:SS
  periodo_anio: number;
  periodo_mes: number;
  periodo_str: string; // MM/YYYY
  numero_orden: string; // vacío si no existe
  empresa: {
    id: number;
    ruc: string;
    razon_social: string;
  };
  firma: {
    vigencia_id: number | null;
    storage_path: string | null;
    firmante_nombre: string | null;
    firmante_cargo: string | null;
  };
  trabajador: {
    persona_id: number;
    vinculo_laboral_id: number;
    tipo_documento: string; // DNI, CE, etc.
    codigo_documento_sunat: string; // '01', '04', ...
    numero_documento: string;
    nombre_completo: string;
    situacion: string; // 'ACTIVO O SUBSIDIADO'
    fecha_ingreso_str: string; // DD/MM/YYYY
    tipo_trabajador: string;
    regimen_pensionario: string;
    cuspp: string;
    condicion_domicilio: string;
    otros_empleadores_quinta: string; // 'No tiene' | 'Sí tiene'
  };
  asistencia: {
    dias_laborados: number;
    dias_no_laborados: number;
    dias_subsidiados: number;
    jornada_horas: number;
    jornada_minutos: number;
    suspensiones: SuspensionBoleta[];
  };
  lineas: LineaConceptoBoleta[];
  totales: TotalesBoleta;
  parametros_usados: {
    rmv: number;
    tasa_essalud: number;
    seguros: {
      vida_ley_0803: number;
      sctr_pension_0805: number;
      sctr_salud_0810: number;
    };
  };
  nombre_archivo_plame: string;
}
