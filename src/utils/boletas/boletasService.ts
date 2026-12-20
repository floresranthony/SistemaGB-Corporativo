import { supabase } from "../supabase";
import {
  DEFAULT_CATALOGO_CONCEPTOS,
  DEFAULT_CATALOGO_SUSPENSIONES,
  diasEnMes,
  formatIsoDate,
} from "./constants";
import type { FirmaImagenCargada } from "./pdfGenerator";
import type {
  ClaveConceptoEmpresa,
  ConceptoEmpresaConfig,
  DecisionesUsuarioFila,
  EmpresaMaestro,
  EstadoFilaBoleta,
  FilaExcelCompact,
  ParametrosPeriodoConfig,
  PeriodoSeleccionado,
  SegurosEmpresaPeriodo,
  SnapshotBoletaR08,
  VariantePlanilla,
  VinculoMaestro,
} from "./types";

export interface PeriodoBoletaRow {
  id: number;
  anio: number;
  mes: number;
  estado: "ABIERTO" | "EN_PROCESO" | "CERRADO";
  empresas_incluidas: number[];
  observaciones?: string | null;
}

export interface FirmaVigenciaRow {
  id: number;
  empresa_interna_id: number;
  firmante_nombre: string;
  firmante_cargo: string | null;
  storage_path: string;
  vigente_desde: string;
  vigente_hasta: string | null;
  activo: boolean;
  creado_en: string;
}

export interface ParametroVigenciaRow {
  id: number;
  clave: "RMV" | "ESSALUD_TASA" | "BASICO_REFERENCIA_JORNADA";
  valor_numerico: number;
  vigente_desde: string;
  vigente_hasta: string | null;
  observacion: string | null;
}

export interface FeriadoRow {
  id: number;
  fecha: string;
  nombre: string;
  empresa_interna_id: number | null;
  activo: boolean;
}

export interface BoletaFilaDbRow {
  id: number;
  periodo_id: number;
  importacion_id: number;
  empresa_interna_id: number | null;
  empresa_excel: string | null;
  fila_excel: number;
  documento_excel: string | null;
  nombre_excel: string | null;
  clave_unica: string;
  persona_id: number | null;
  vinculo_laboral_id: number | null;
  estado_vinculacion: string;
  hash_datos_relevantes: string;
  datos_excel_compact: FilaExcelCompact;
  decisiones_json: DecisionesUsuarioFila;
  lineas_calculadas: any[];
  suspensiones_calculadas: any[];
  totales_calculados: any;
  estado: EstadoFilaBoleta;
  motivos_pendientes: any[];
  advertencias_calculo: string[];
  requiere_reconfirmacion: boolean;
  version_vigente: number;
  actualizado_en: string;
}

export interface BoletaEmisionDbRow {
  id: number;
  boleta_fila_id: number;
  periodo_id: number;
  empresa_interna_id: number;
  persona_id: number;
  vinculo_laboral_id: number;
  version: number;
  es_vigente: boolean;
  template_version: string;
  nombre_archivo_plame: string;
  firma_vigencia_id: number | null;
  snapshot_boleta: SnapshotBoletaR08;
  motivo_reemision: string | null;
  emitido_por_id: number | null;
  emitido_en: string;
}

export async function obtenerOCrearPeriodo(
  anio: number,
  mes: number,
  empresasDefault: number[],
  usuarioId?: number | null
): Promise<PeriodoBoletaRow> {
  const { data: existing, error: selErr } = await supabase
    .from("boletas_periodos")
    .select("*")
    .eq("anio", anio)
    .eq("mes", mes)
    .maybeSingle();

  if (selErr) throw selErr;
  if (existing) return existing as PeriodoBoletaRow;

  const { data: created, error: insErr } = await supabase
    .from("boletas_periodos")
    .insert({
      anio,
      mes,
      estado: "ABIERTO",
      empresas_incluidas: empresasDefault,
      creado_por_id: usuarioId ?? null,
    })
    .select("*")
    .single();

  if (insErr) throw insErr;
  return created as PeriodoBoletaRow;
}

export async function actualizarEmpresasPeriodo(
  periodoId: number,
  empresasIncluidas: number[]
): Promise<void> {
  const { error } = await supabase
    .from("boletas_periodos")
    .update({
      empresas_incluidas: empresasIncluidas,
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", periodoId);
  if (error) throw error;
}

export async function cargarMaestrosBoletas(): Promise<{
  empresas: EmpresaMaestro[];
  vinculos: VinculoMaestro[];
  parametrosVigencia: ParametroVigenciaRow[];
  conceptosEmpresa: ConceptoEmpresaConfig[];
  firmas: FirmaVigenciaRow[];
  feriados: FeriadoRow[];
  catalogoConceptos: Record<string, { nombre: string; seccion: any; afecto_essalud: boolean }>;
  catalogoSuspensiones: Record<string, { nombre: string; categoria: string }>;
}> {
  const [
    empRes,
    vincRes,
    jornRes,
    paramRes,
    concEmpRes,
    firmasRes,
    ferRes,
    catConcRes,
    catSuspRes,
  ] = await Promise.all([
    supabase
      .from("empresas_internas")
      .select("id, ruc, razon_social, aliases_planilla, activo")
      .eq("activo", true)
      .order("razon_social"),
    supabase
      .from("vinculos_laborales")
      .select(`
        id,
        persona_id,
        empresa_interna_id,
        fecha_ingreso,
        fecha_cese,
        estado,
        sueldo_basico,
        tipos_trabajador ( nombre ),
        personas!inner (
          id,
          tipo_documento_id,
          numero_documento,
          nombres,
          apellidos,
          sistema_pension_id,
          codigo_cuss_afp,
          condicion_domicilio,
          otros_empleadores_quinta,
          tipos_documento ( codigo, nombre, codigo_sunat ),
          sistemas_pension ( id, nombre, tipo, nombre_boleta, aliases_planilla )
        )
      `),
    supabase
      .from("vinculo_jornadas_vigencia")
      .select("*")
      .order("vigente_desde", { ascending: false }),
    supabase
      .from("boletas_parametros_vigencia")
      .select("*")
      .order("vigente_desde", { ascending: false }),
    supabase
      .from("boletas_conceptos_empresa")
      .select("*")
      .order("empresa_interna_id")
      .order("clave_origen"),
    supabase
      .from("empresa_firmas_vigencia")
      .select("*")
      .eq("activo", true)
      .order("vigente_desde", { ascending: false }),
    supabase
      .from("calendario_feriados")
      .select("*")
      .eq("activo", true)
      .order("fecha"),
    supabase.from("boletas_conceptos_catalogo").select("*").eq("activo", true),
    supabase.from("catalogo_tipos_suspension").select("*").eq("activo", true),
  ]);

  if (empRes.error) throw empRes.error;
  if (vincRes.error) throw vincRes.error;
  if (paramRes.error) throw paramRes.error;
  if (concEmpRes.error) throw concEmpRes.error;
  if (firmasRes.error) throw firmasRes.error;
  if (ferRes.error) throw ferRes.error;

  const jornadasPorVinculo = new Map<number, any[]>();
  for (const j of jornRes.data || []) {
    const arr = jornadasPorVinculo.get(j.vinculo_laboral_id) || [];
    arr.push(j);
    jornadasPorVinculo.set(j.vinculo_laboral_id, arr);
  }

  const vinculos: VinculoMaestro[] = (vincRes.data || []).map((v: any) => {
    const p = Array.isArray(v.personas) ? v.personas[0] : v.personas;
    const td = Array.isArray(p?.tipos_documento)
      ? p.tipos_documento[0]
      : p?.tipos_documento;
    const sp = Array.isArray(p?.sistemas_pension)
      ? p.sistemas_pension[0]
      : p?.sistemas_pension;
    const tt = Array.isArray(v.tipos_trabajador)
      ? v.tipos_trabajador[0]
      : v.tipos_trabajador;

    return {
      id: v.id,
      persona_id: v.persona_id,
      empresa_interna_id: v.empresa_interna_id,
      tipo_trabajador_nombre: tt?.nombre || "OBRERO",
      fecha_ingreso: v.fecha_ingreso,
      fecha_cese: v.fecha_cese,
      estado: v.estado || "Activo",
      sueldo_basico: Number(v.sueldo_basico || 0),
      persona: {
        id: p.id,
        tipo_documento_id: p.tipo_documento_id,
        tipo_documento_codigo: td?.codigo || "DNI",
        tipo_documento_sunat: td?.codigo_sunat || "01",
        numero_documento: String(p.numero_documento || "").trim(),
        nombres: p.nombres || "",
        apellidos: p.apellidos || "",
        sistema_pension_id: p.sistema_pension_id,
        sistema_pension_nombre: sp?.nombre || "",
        sistema_pension_boleta: sp?.nombre_boleta || sp?.nombre || "",
        sistema_pension_tipo: sp?.tipo || "ONP",
        sistema_pension_aliases: sp?.aliases_planilla || [],
        codigo_cuss_afp: p.codigo_cuss_afp || null,
        condicion_domicilio: p.condicion_domicilio || "Domiciliado",
        otros_empleadores_quinta: Boolean(p.otros_empleadores_quinta),
      },
      jornadas: jornadasPorVinculo.get(v.id) || [],
    };
  });

  const catalogoConceptos = { ...DEFAULT_CATALOGO_CONCEPTOS };
  for (const c of catConcRes.data || []) {
    catalogoConceptos[c.codigo] = {
      nombre: c.nombre,
      seccion: c.seccion,
      afecto_essalud: Boolean(c.afecto_essalud),
    };
  }

  const catalogoSuspensiones = { ...DEFAULT_CATALOGO_SUSPENSIONES };
  for (const s of catSuspRes.data || []) {
    catalogoSuspensiones[s.codigo] = {
      nombre: s.nombre,
      categoria: s.categoria,
    };
  }

  return {
    empresas: (empRes.data || []).map((e: any) => ({
      id: e.id,
      ruc: e.ruc,
      razon_social: e.razon_social,
      aliases_planilla: e.aliases_planilla || [],
      activo: e.activo,
    })),
    vinculos,
    parametrosVigencia: (paramRes.data || []).map((p: any) => ({
      ...p,
      valor_numerico: Number(p.valor_numerico),
    })),
    conceptosEmpresa: (concEmpRes.data || []) as ConceptoEmpresaConfig[],
    firmas: (firmasRes.data || []) as FirmaVigenciaRow[],
    feriados: (ferRes.data || []) as FeriadoRow[],
    catalogoConceptos,
    catalogoSuspensiones,
  };
}

export function resolverParametrosParaPeriodo(
  periodo: PeriodoSeleccionado,
  parametrosVigencia: ParametroVigenciaRow[],
  feriados: FeriadoRow[],
  catalogoConceptos: Record<string, { nombre: string; seccion: any; afecto_essalud: boolean }>,
  catalogoSuspensiones: Record<string, { nombre: string; categoria: string }>,
  empresaId?: number | null
): ParametrosPeriodoConfig {
  const finMes = formatIsoDate(
    periodo.anio,
    periodo.mes,
    diasEnMes(periodo.anio, periodo.mes)
  );
  const prefijoMes = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`;

  const buscar = (clave: ParametroVigenciaRow["clave"], fallback: number) => {
    const matches = parametrosVigencia.filter(
      (p) =>
        p.clave === clave &&
        p.vigente_desde <= finMes &&
        (!p.vigente_hasta || p.vigente_hasta >= finMes)
    );
    if (matches.length === 0) return fallback;
    matches.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
    return Number(matches[0].valor_numerico);
  };

  const feriadosMes = feriados
    .filter(
      (f) =>
        f.activo &&
        f.fecha.startsWith(prefijoMes) &&
        (f.empresa_interna_id === null || f.empresa_interna_id === empresaId)
    )
    .map((f) => f.fecha);

  return {
    rmv: buscar("RMV", periodo.anio >= 2026 && periodo.mes >= 10 ? 1230 : 1130),
    tasa_essalud: buscar("ESSALUD_TASA", 0.09),
    basico_referencia_jornada: buscar(
      "BASICO_REFERENCIA_JORNADA",
      periodo.anio >= 2026 && periodo.mes >= 10 ? 1230 : 1130
    ),
    feriados_mes: Array.from(new Set(feriadosMes)),
    catalogo_conceptos: catalogoConceptos,
    catalogo_suspensiones: catalogoSuspensiones,
  };
}

export function resolverFirmaVigenteEmpresa(
  empresaId: number,
  periodo: PeriodoSeleccionado,
  firmas: FirmaVigenciaRow[]
): FirmaVigenciaRow | null {
  const finMes = formatIsoDate(
    periodo.anio,
    periodo.mes,
    diasEnMes(periodo.anio, periodo.mes)
  );
  const candidatas = firmas.filter(
    (f) =>
      f.activo &&
      f.empresa_interna_id === empresaId &&
      f.vigente_desde <= finMes &&
      (!f.vigente_hasta || f.vigente_hasta >= finMes)
  );
  if (candidatas.length === 0) return null;
  candidatas.sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
  return candidatas[0];
}

export async function cargarSegurosPeriodo(
  periodoId: number
): Promise<Map<number, SegurosEmpresaPeriodo & { id?: number; confirmado_en?: string | null }>> {
  const { data, error } = await supabase
    .from("boletas_seguros_mensuales")
    .select("*")
    .eq("periodo_id", periodoId);
  if (error) throw error;

  const map = new Map<number, SegurosEmpresaPeriodo & { id?: number; confirmado_en?: string | null }>();
  for (const row of data || []) {
    map.set(row.empresa_interna_id, {
      id: row.id,
      empresa_interna_id: row.empresa_interna_id,
      vida_ley_0803: row.vida_ley_0803 !== null ? Number(row.vida_ley_0803) : null,
      sctr_pension_0805:
        row.sctr_pension_0805 !== null ? Number(row.sctr_pension_0805) : null,
      sctr_salud_0810:
        row.sctr_salud_0810 !== null ? Number(row.sctr_salud_0810) : null,
      confirmado: Boolean(row.confirmado),
      version: row.version || 1,
      confirmado_en: row.confirmado_en,
    });
  }
  return map;
}

export async function guardarSegurosEmpresa(params: {
  periodoId: number;
  empresaId: number;
  vidaLey: number | null;
  sctrPension: number | null;
  sctrSalud: number | null;
  confirmar: boolean;
  usuarioId?: number | null;
  versionActual?: number;
  copiadoDePeriodoId?: number | null;
}): Promise<void> {
  const { error } = await supabase.from("boletas_seguros_mensuales").upsert(
    {
      periodo_id: params.periodoId,
      empresa_interna_id: params.empresaId,
      vida_ley_0803: params.vidaLey,
      sctr_pension_0805: params.sctrPension,
      sctr_salud_0810: params.sctrSalud,
      confirmado: params.confirmar,
      confirmado_por_id: params.confirmar ? params.usuarioId ?? null : null,
      confirmado_en: params.confirmar ? new Date().toISOString() : null,
      version: (params.versionActual || 0) + 1,
      copiado_de_periodo_id: params.copiadoDePeriodoId ?? null,
      actualizado_en: new Date().toISOString(),
    },
    { onConflict: "periodo_id,empresa_interna_id" }
  );
  if (error) throw error;
}

export async function obtenerSegurosMesAnterior(
  anio: number,
  mes: number
): Promise<{
  periodoAnteriorId: number | null;
  seguros: Map<number, SegurosEmpresaPeriodo>;
}> {
  const prevMes = mes === 1 ? 12 : mes - 1;
  const prevAnio = mes === 1 ? anio - 1 : anio;

  const { data: prevPer } = await supabase
    .from("boletas_periodos")
    .select("id")
    .eq("anio", prevAnio)
    .eq("mes", prevMes)
    .maybeSingle();

  if (!prevPer) return { periodoAnteriorId: null, seguros: new Map() };

  const segs = await cargarSegurosPeriodo(prevPer.id);
  return { periodoAnteriorId: prevPer.id, seguros: segs };
}

export async function subirFirmaEmpresaPrivada(params: {
  empresaId: number;
  empresaRuc: string;
  file: File;
  firmanteNombre: string;
  firmanteCargo: string;
  vigenteDesde: string;
  usuarioId?: number | null;
}): Promise<FirmaVigenciaRow> {
  const ext = (params.file.name.split(".").pop() || "png").toLowerCase();
  const safeExt = ["png", "jpg", "jpeg", "webp"].includes(ext) ? ext : "png";
  const ts = Date.now();
  const storagePath = `empresa_${params.empresaRuc}/firma_${ts}.${safeExt}`;

  const { error: upErr } = await supabase.storage
    .from("boletas-firmas")
    .upload(storagePath, params.file, {
      contentType: params.file.type || `image/${safeExt}`,
      upsert: false,
    });
  if (upErr) throw upErr;

  const { data, error: insErr } = await supabase
    .from("empresa_firmas_vigencia")
    .insert({
      empresa_interna_id: params.empresaId,
      firmante_nombre: params.firmanteNombre.trim(),
      firmante_cargo: params.firmanteCargo.trim() || "GERENTE",
      storage_path: storagePath,
      vigente_desde: params.vigenteDesde,
      activo: true,
      creado_por_id: params.usuarioId ?? null,
    })
    .select("*")
    .single();
  if (insErr) throw insErr;

  return data as FirmaVigenciaRow;
}

export async function descargarFirmaComoDataUrl(
  storagePath: string
): Promise<FirmaImagenCargada | null> {
  const { data, error } = await supabase.storage
    .from("boletas-firmas")
    .download(storagePath);
  if (error || !data) return null;

  const dataUrl: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo leer la imagen de firma"));
    reader.readAsDataURL(data);
  });

  const mime = (data.type || "").toLowerCase();
  const format: "PNG" | "JPEG" | "WEBP" = mime.includes("jpeg") || mime.includes("jpg")
    ? "JPEG"
    : mime.includes("webp")
      ? "WEBP"
      : "PNG";

  const dims = await new Promise<{ w?: number; h?: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve({});
    img.src = dataUrl;
  });

  return { dataUrl, format, widthPx: dims.w, heightPx: dims.h };
}

export async function guardarParametroVigencia(params: {
  clave: "RMV" | "ESSALUD_TASA" | "BASICO_REFERENCIA_JORNADA";
  valorNumerico: number;
  vigenteDesde: string;
  vigenteHasta?: string | null;
  observacion?: string;
  usuarioId?: number | null;
}): Promise<void> {
  const { error } = await supabase.from("boletas_parametros_vigencia").upsert(
    {
      clave: params.clave,
      valor_numerico: params.valorNumerico,
      vigente_desde: params.vigenteDesde,
      vigente_hasta: params.vigenteHasta || null,
      observacion: params.observacion || null,
      creado_por_id: params.usuarioId ?? null,
    },
    { onConflict: "clave,vigente_desde" }
  );
  if (error) throw error;
}

export async function guardarFeriado(params: {
  fecha: string;
  nombre: string;
  empresaInternaId?: number | null;
  usuarioId?: number | null;
}): Promise<void> {
  const { error } = await supabase.from("calendario_feriados").insert({
    fecha: params.fecha,
    nombre: params.nombre.trim(),
    empresa_interna_id: params.empresaInternaId ?? null,
    activo: true,
    creado_por_id: params.usuarioId ?? null,
  });
  if (error) throw error;
}

export async function eliminarFeriado(id: number): Promise<void> {
  const { error } = await supabase
    .from("calendario_feriados")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

export async function confirmarConceptoEmpresa(params: {
  empresaId: number;
  claveOrigen: ClaveConceptoEmpresa;
  codigo: string;
  nombreBoleta: string;
  afectoEssalud: boolean;
  vigenteDesde: string;
  usuarioId?: number | null;
}): Promise<void> {
  const codigo4 = params.codigo.trim().padStart(4, "0");
  const { error } = await supabase.from("boletas_conceptos_empresa").upsert(
    {
      empresa_interna_id: params.empresaId,
      clave_origen: params.claveOrigen,
      codigo: codigo4,
      nombre_boleta: params.nombreBoleta.trim(),
      afecto_essalud: params.afectoEssalud,
      estado: "CONFIRMADO",
      vigente_desde: params.vigenteDesde,
      confirmado_por_id: params.usuarioId ?? null,
      confirmado_en: new Date().toISOString(),
    },
    { onConflict: "empresa_interna_id,clave_origen,vigente_desde" }
  );
  if (error) throw error;
}

export async function guardarJornadaVinculoVigencia(params: {
  vinculoId: number;
  horasDiarias: number;
  horasMensualesFijas?: number | null;
  vigenteDesde: string;
  usuarioId?: number | null;
}): Promise<void> {
  const { error } = await supabase.from("vinculo_jornadas_vigencia").upsert(
    {
      vinculo_laboral_id: params.vinculoId,
      horas_diarias: params.horasDiarias,
      horas_mensuales_fijas: params.horasMensualesFijas ?? null,
      origen: "ESTIMADO_CONFIRMADO",
      vigente_desde: params.vigenteDesde,
      confirmado_por_id: params.usuarioId ?? null,
      confirmado_en: new Date().toISOString(),
    },
    { onConflict: "vinculo_laboral_id,vigente_desde" }
  );
  if (error) throw error;
}

export async function cargarFilasYEmisionesPeriodo(periodoId: number): Promise<{
  filas: BoletaFilaDbRow[];
  emisiones: BoletaEmisionDbRow[];
  ultimaImportacion: any | null;
}> {
  const [filasRes, emiRes, impRes] = await Promise.all([
    supabase
      .from("boletas_filas")
      .select("*")
      .eq("periodo_id", periodoId)
      .order("fila_excel", { ascending: true }),
    supabase
      .from("boletas_emisiones")
      .select("*")
      .eq("periodo_id", periodoId)
      .order("version", { ascending: false }),
    supabase
      .from("boletas_importaciones")
      .select("*")
      .eq("periodo_id", periodoId)
      .order("creado_en", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (filasRes.error) throw filasRes.error;
  if (emiRes.error) throw emiRes.error;
  if (impRes.error) throw impRes.error;

  return {
    filas: (filasRes.data || []) as BoletaFilaDbRow[],
    emisiones: (emiRes.data || []) as BoletaEmisionDbRow[],
    ultimaImportacion: impRes.data || null,
  };
}

export async function registrarImportacionYFilas(params: {
  periodoId: number;
  nombreArchivo: string;
  archivoHash: string;
  hojaDetectada: string;
  tituloB2: string;
  variante: VariantePlanilla;
  totalFilas: number;
  resumenJson: Record<string, any>;
  advertenciasJson: string[];
  filasUpsert: Array<Record<string, any>>;
  usuarioId?: number | null;
}): Promise<number> {
  const { data: imp, error: impErr } = await supabase
    .from("boletas_importaciones")
    .insert({
      periodo_id: params.periodoId,
      nombre_archivo: params.nombreArchivo,
      archivo_hash: params.archivoHash,
      hoja_detectada: params.hojaDetectada,
      titulo_b2: params.tituloB2,
      variante_detectada: params.variante,
      total_filas_leidas: params.totalFilas,
      resumen_json: params.resumenJson,
      advertencias_json: params.advertenciasJson,
      estado: "VALIDADO",
      importado_por_id: params.usuarioId ?? null,
    })
    .select("id")
    .single();
  if (impErr) throw impErr;

  const importacionId = imp.id as number;
  const rowsWithImp = params.filasUpsert.map((r) => ({
    ...r,
    importacion_id: importacionId,
    actualizado_por_id: params.usuarioId ?? null,
    actualizado_en: new Date().toISOString(),
  }));

  // Obtener filas existentes antes del upsert para limpiar huérfanas no emitidas que desaparezcan al corregir DNI en Excel
  const { data: prevRows, error: prevErr } = await supabase
    .from("boletas_filas")
    .select("id, clave_unica, version_vigente, estado")
    .eq("periodo_id", params.periodoId);
  if (prevErr) throw prevErr;

  const nuevasClaves = new Set<string>(
    rowsWithImp.map((r: Record<string, any>) => String(r.clave_unica))
  );

  // Eliminar primero filas previas no emitidas cuya clave_unica ya no exista en el nuevo lote (evita fantasmas raw:... y colisiones si una fila pasó de raw a vinculo)
  const idsHuerfanas = (prevRows || [])
    .filter(
      (pr: any) =>
        !nuevasClaves.has(String(pr.clave_unica)) &&
        Number(pr.version_vigente || 0) === 0 &&
        pr.estado !== "GENERADO"
    )
    .map((pr: any) => pr.id);

  if (idsHuerfanas.length > 0) {
    const DEL_BATCH = 100;
    for (let i = 0; i < idsHuerfanas.length; i += DEL_BATCH) {
      const chunkIds = idsHuerfanas.slice(i, i + DEL_BATCH);
      const { error: delErr } = await supabase
        .from("boletas_filas")
        .delete()
        .in("id", chunkIds);
      if (delErr) throw delErr;
    }
  }

  // Upsert en lotes de 100 para no exceder límites de payload
  const BATCH = 100;
  for (let i = 0; i < rowsWithImp.length; i += BATCH) {
    const chunk = rowsWithImp.slice(i, i + BATCH);
    const { error: upErr } = await supabase
      .from("boletas_filas")
      .upsert(chunk, { onConflict: "periodo_id,clave_unica" });
    if (upErr) throw upErr;
  }

  await supabase.from("boletas_auditoria").insert({
    periodo_id: params.periodoId,
    accion: "IMPORTAR_EXCEL",
    valor_nuevo: {
      importacion_id: importacionId,
      nombre_archivo: params.nombreArchivo,
      variante: params.variante,
      total_filas: params.totalFilas,
      filas_huerfanas_limpiadas: idsHuerfanas.length,
    },
    usuario_id: params.usuarioId ?? null,
  });

  return importacionId;
}

export async function actualizarFilaCalculada(params: {
  filaId: number;
  periodoId: number;
  personaId?: number | null;
  vinculoLaboralId?: number | null;
  estadoVinculacion?: string;
  claveUnica?: string;
  decisiones: DecisionesUsuarioFila;
  lineas: any[];
  suspensiones: any[];
  totales: any;
  estado: EstadoFilaBoleta;
  motivosPendientes: any[];
  advertencias: string[];
  requiereReconfirmacion: boolean;
  valorAnterior?: any;
  motivoAuditoria?: string;
  accionAuditoria?: string;
  usuarioId?: number | null;
}): Promise<void> {
  if (params.claveUnica) {
    const { data: conflict } = await supabase
      .from("boletas_filas")
      .select("id, fila_excel, nombre_excel")
      .eq("periodo_id", params.periodoId)
      .eq("clave_unica", params.claveUnica)
      .neq("id", params.filaId)
      .maybeSingle();

    if (conflict) {
      throw new Error(
        `Ese trabajador ya está asignado a otra fila de este mismo periodo (Fila Excel #${conflict.fila_excel} - ${conflict.nombre_excel || ""}).`
      );
    }
  }

  const updatePayload: Record<string, any> = {
    decisiones_json: params.decisiones,
    lineas_calculadas: params.lineas,
    suspensiones_calculadas: params.suspensiones,
    totales_calculados: params.totales,
    estado: params.estado,
    motivos_pendientes: params.motivosPendientes,
    advertencias_calculo: params.advertencias,
    requiere_reconfirmacion: params.requiereReconfirmacion,
    actualizado_por_id: params.usuarioId ?? null,
    actualizado_en: new Date().toISOString(),
  };

  if (params.personaId !== undefined) updatePayload.persona_id = params.personaId;
  if (params.vinculoLaboralId !== undefined)
    updatePayload.vinculo_laboral_id = params.vinculoLaboralId;
  if (params.estadoVinculacion !== undefined)
    updatePayload.estado_vinculacion = params.estadoVinculacion;
  if (params.claveUnica !== undefined)
    updatePayload.clave_unica = params.claveUnica;

  const { error } = await supabase
    .from("boletas_filas")
    .update(updatePayload)
    .eq("id", params.filaId);
  if (error) throw error;

  await supabase.from("boletas_auditoria").insert({
    periodo_id: params.periodoId,
    boleta_fila_id: params.filaId,
    accion: params.accionAuditoria || "ACTUALIZAR_DECISION",
    valor_anterior: params.valorAnterior ?? null,
    valor_nuevo: params.decisiones,
    motivo: params.motivoAuditoria || "Actualización en mesa de revisión",
    usuario_id: params.usuarioId ?? null,
  });
}

export async function emitirBoletaVersionada(params: {
  boletaFilaId: number;
  periodoId: number;
  empresaId: number;
  personaId: number;
  vinculoId: number;
  nuevaVersion: number;
  snapshot: SnapshotBoletaR08;
  motivoReemision?: string | null;
  usuarioId?: number | null;
}): Promise<BoletaEmisionDbRow> {
  // Si existían versiones previas, marcarlas no vigentes (nunca se borran)
  if (params.nuevaVersion > 1) {
    const { error: updPrevErr } = await supabase
      .from("boletas_emisiones")
      .update({ es_vigente: false })
      .eq("boleta_fila_id", params.boletaFilaId)
      .eq("es_vigente", true);
    if (updPrevErr) throw updPrevErr;
  }

  const { data: emision, error: insErr } = await supabase
    .from("boletas_emisiones")
    .insert({
      boleta_fila_id: params.boletaFilaId,
      periodo_id: params.periodoId,
      empresa_interna_id: params.empresaId,
      persona_id: params.personaId,
      vinculo_laboral_id: params.vinculoId,
      version: params.nuevaVersion,
      es_vigente: true,
      template_version: params.snapshot.template_version,
      nombre_archivo_plame: params.snapshot.nombre_archivo_plame,
      firma_vigencia_id: params.snapshot.firma.vigencia_id,
      snapshot_boleta: params.snapshot,
      motivo_reemision: params.motivoReemision || null,
      emitido_por_id: params.usuarioId ?? null,
    })
    .select("*")
    .single();
  if (insErr) throw insErr;

  const { error: filaErr } = await supabase
    .from("boletas_filas")
    .update({
      estado: "GENERADO",
      version_vigente: params.nuevaVersion,
      requiere_reconfirmacion: false,
      actualizado_por_id: params.usuarioId ?? null,
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", params.boletaFilaId);
  if (filaErr) throw filaErr;

  await supabase.from("boletas_auditoria").insert({
    periodo_id: params.periodoId,
    boleta_fila_id: params.boletaFilaId,
    accion: params.nuevaVersion > 1 ? "REEMITIR_VERSION" : "EMITIR_BOLETA",
    version: params.nuevaVersion,
    motivo: params.motivoReemision || "Emisión ordinaria R08",
    valor_nuevo: {
      emision_id: emision.id,
      nombre_archivo_plame: params.snapshot.nombre_archivo_plame,
      neto_boleta: params.snapshot.totales.neto_boleta,
    },
    usuario_id: params.usuarioId ?? null,
  });

  return emision as BoletaEmisionDbRow;
}
