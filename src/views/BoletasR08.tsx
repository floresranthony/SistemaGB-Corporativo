import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertOctagon,
  AlertTriangle,
  Archive,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Filter,
  Link2,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { useAuth } from "../utils/authContext";
import {
  actualizarEmpresasPeriodo,
  actualizarFilaCalculada,
  cargarFilasYEmisionesPeriodo,
  cargarLiquidacionesPeriodo,
  cargarLogoEmpresaComoDataUrl,
  cargarMaestrosBoletas,
  cargarSegurosPeriodo,
  descargarFirmaComoDataUrl,
  emitirBoletaVersionada,
  guardarJornadaVinculoVigencia,
  obtenerOCrearPeriodo,
  resolverFirmaVigenteEmpresa,
  resolverParametrosParaPeriodo,
  type BoletaEmisionDbRow,
  type BoletaFilaDbRow,
  type BoletaLiquidacionDbRow,
  type FeriadoRow,
  type FirmaVigenciaRow,
  type ParametroVigenciaRow,
  type PeriodoBoletaRow,
} from "../utils/boletas/boletasService";
import { calcularFilaR08 } from "../utils/boletas/calculator";
import {
  MESES_ES,
  RUCS_V1_PERMITIDOS,
  sanitizarNombreCarpeta,
} from "../utils/boletas/constants";
import { vincularFilasConMaestros } from "../utils/boletas/matcher";
import { construirClaveUnicaFila } from "../utils/boletas/reimportDiff";
import {
  generarPdfBoletaIndividual,
  generarPdfConsolidado,
  generarZipBoletasPlame,
  type FirmaImagenCargada,
} from "../utils/boletas/pdfGenerator";
import { generarPdfLiquidacion } from "../utils/boletas/liquidacionPdfGenerator";
import { construirSnapshotBoletaR08 } from "../utils/boletas/snapshotBuilder";
import type {
  ConceptoEmpresaConfig,
  DecisionesUsuarioFila,
  EmpresaMaestro,
  SegurosEmpresaPeriodo,
  SnapshotBoletaR08,
  TasaPensionVigencia,
  VariantePlanilla,
  VinculoMaestro,
} from "../utils/boletas/types";
import { ConfiguracionMensualPanel } from "../components/boletas/ConfiguracionMensualPanel";
import { ExportarPlameModal } from "../components/boletas/ExportarPlameModal";
import { ImportarPlanillaPanel } from "../components/boletas/ImportarPlanillaPanel";
import { LiquidacionModal } from "../components/boletas/LiquidacionModal";
import { PdfPreviewModal } from "../components/boletas/PdfPreviewModal";
import { RevisionFilaDrawer } from "../components/boletas/RevisionFilaDrawer";

type ActiveTab = "revision" | "configuracion" | "importar";

export function BoletasR08() {
  const { user, role } = useAuth();
  const currentRole = (role || "admin").toLowerCase();
  const canOperate = ["admin", "planilla", "rrhh"].includes(currentRole);
  const canManageConfig = ["admin", "planilla"].includes(currentRole);

  const hoy = new Date();
  const [anio, setAnio] = useState<number>(hoy.getFullYear());
  const [mes, setMes] = useState<number>(hoy.getMonth() + 1);
  const [activeTab, setActiveTab] = useState<ActiveTab>("revision");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [processingBatch, setProcessingBatch] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  // Maestros y configuración
  const [empresas, setEmpresas] = useState<EmpresaMaestro[]>([]);
  const [vinculos, setVinculos] = useState<VinculoMaestro[]>([]);
  const [parametrosVigencia, setParametrosVigencia] = useState<ParametroVigenciaRow[]>([]);
  const [conceptosEmpresa, setConceptosEmpresa] = useState<ConceptoEmpresaConfig[]>([]);
  const [firmas, setFirmas] = useState<FirmaVigenciaRow[]>([]);
  const [feriados, setFeriados] = useState<FeriadoRow[]>([]);
  const [tasasPension, setTasasPension] = useState<TasaPensionVigencia[]>([]);
  const [catalogoConceptos, setCatalogoConceptos] = useState<Record<string, any>>({});
  const [catalogoSuspensiones, setCatalogoSuspensiones] = useState<Record<string, any>>({});

  // Periodo actual
  const [periodoRow, setPeriodoRow] = useState<PeriodoBoletaRow | null>(null);
  const [segurosMap, setSegurosMap] = useState<
    Map<number, SegurosEmpresaPeriodo & { id?: number; confirmado_en?: string | null }>
  >(new Map());
  const [filas, setFilas] = useState<BoletaFilaDbRow[]>([]);
  const [emisiones, setEmisiones] = useState<BoletaEmisionDbRow[]>([]);
  const [liquidaciones, setLiquidaciones] = useState<BoletaLiquidacionDbRow[]>([]);
  const [ultimaImportacion, setUltimaImportacion] = useState<any | null>(null);

  // Filtros y selección
  const [search, setSearch] = useState("");
  const [filterEmpresaId, setFilterEmpresaId] = useState<string>("");
  const [filterEstado, setFilterEstado] = useState<string>("");
  const [filterCategoriaPend, setFilterCategoriaPend] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Drawer revisión, Modal Liquidación, Modal PLAME y Modal PDF
  const [drawerFila, setDrawerFila] = useState<BoletaFilaDbRow | null>(null);
  const [liqModalFila, setLiqModalFila] = useState<BoletaFilaDbRow | null>(null);
  const [plameModalOpen, setPlameModalOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    snapshot: SnapshotBoletaR08 | null;
    versiones: BoletaEmisionDbRow[];
    firmaImg: FirmaImagenCargada | null;
    esBorrador: boolean;
  }>({
    open: false,
    snapshot: null,
    versiones: [],
    firmaImg: null,
    esBorrador: false,
  });

  // Caché de imágenes de firma en memoria de sesión (evita redescargar en descargas masivas)
  const firmasCacheRef = useRef<Map<string, FirmaImagenCargada>>(new Map());

  const empresasV1 = useMemo(() => {
    const filtradas = empresas.filter((e) => RUCS_V1_PERMITIDOS.has(e.ruc));
    return filtradas.length > 0 ? filtradas : empresas;
  }, [empresas]);

  const empresasIncluidas = useMemo(() => {
    if (periodoRow?.empresas_incluidas && periodoRow.empresas_incluidas.length > 0) {
      return periodoRow.empresas_incluidas;
    }
    return empresasV1.map((e) => e.id);
  }, [periodoRow, empresasV1]);

  const parametrosActuales = useMemo(
    () =>
      resolverParametrosParaPeriodo(
        { anio, mes },
        parametrosVigencia,
        feriados,
        catalogoConceptos,
        catalogoSuspensiones
      ),
    [anio, mes, parametrosVigencia, feriados, catalogoConceptos, catalogoSuspensiones]
  );

  const varianteActual: VariantePlanilla =
    ultimaImportacion?.variante_detectada || "NUEVA_ASISTENCIA_PERFECTA";

  const cargarTodo = useCallback(
    async (anioTarget: number, mesTarget: number) => {
      setLoading(true);
      setError(null);
      try {
        const maestros = await cargarMaestrosBoletas();
        setEmpresas(maestros.empresas);
        setVinculos(maestros.vinculos);
        setParametrosVigencia(maestros.parametrosVigencia);
        setConceptosEmpresa(maestros.conceptosEmpresa);
        setFirmas(maestros.firmas);
        setFeriados(maestros.feriados);
        setTasasPension(maestros.tasasPension);
        setCatalogoConceptos(maestros.catalogoConceptos);
        setCatalogoSuspensiones(maestros.catalogoSuspensiones);

        const empV1 = maestros.empresas.filter((e) => RUCS_V1_PERMITIDOS.has(e.ruc));
        const defaultIds = (empV1.length > 0 ? empV1 : maestros.empresas).map((e) => e.id);
        const per = await obtenerOCrearPeriodo(anioTarget, mesTarget, defaultIds, user?.id);
        setPeriodoRow(per);

        const [segs, dataFilas, liqs] = await Promise.all([
          cargarSegurosPeriodo(per.id),
          cargarFilasYEmisionesPeriodo(per.id),
          cargarLiquidacionesPeriodo(per.id),
        ]);
        setSegurosMap(segs);
        setFilas(dataFilas.filas);
        setEmisiones(dataFilas.emisiones);
        setLiquidaciones(liqs);
        setUltimaImportacion(dataFilas.ultimaImportacion);
        setSelectedIds(new Set());
      } catch (e: any) {
        setError(
          e.message ||
            "No se pudo cargar el módulo de Boletas R08. Verifique que la migración SQL 202612190001_modulo_boletas_r08.sql fue aplicada en Supabase."
        );
      } finally {
        setLoading(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    cargarTodo(anio, mes);
  }, [anio, mes, cargarTodo]);

  const obtenerFirmaImagenCacheada = useCallback(
    async (storagePath: string | null): Promise<FirmaImagenCargada | null> => {
      if (!storagePath) return null;
      const hit = firmasCacheRef.current.get(storagePath);
      if (hit) return hit;
      const loaded = await descargarFirmaComoDataUrl(storagePath).catch(() => null);
      if (loaded) firmasCacheRef.current.set(storagePath, loaded);
      return loaded;
    },
    []
  );

  // Mapa rápido de emisiones y liquidaciones vigentes por boleta_fila_id
  const emisionesPorFila = useMemo(() => {
    const map = new Map<number, BoletaEmisionDbRow[]>();
    for (const em of emisiones) {
      const list = map.get(em.boleta_fila_id) || [];
      list.push(em);
      map.set(em.boleta_fila_id, list);
    }
    return map;
  }, [emisiones]);

  const liquidacionVigentePorFila = useMemo(() => {
    const map = new Map<number, BoletaLiquidacionDbRow>();
    for (const l of liquidaciones) {
      if (l.es_vigente && l.estado === "APROBADA") {
        map.set(l.boleta_fila_id, l);
      }
    }
    return map;
  }, [liquidaciones]);

  // Vinculaciones en vivo (incluyendo vinculaciones manuales autorizadas guardadas en decisiones_json)
  const vinculacionesMap = useMemo(() => {
    const manualMap = new Map<number, number>();
    for (const f of filas) {
      const vid = f.decisiones_json?.vinculo_laboral_id_manual;
      if (vid) manualMap.set(f.fila_excel, vid);
    }
    return vincularFilasConMaestros(
      filas.map((f) => f.datos_excel_compact),
      empresas,
      vinculos,
      { anio, mes },
      empresasIncluidas,
      manualMap.size > 0 ? manualMap : undefined
    );
  }, [filas, empresas, vinculos, anio, mes, empresasIncluidas]);

  // Mapa de vínculos ocupados en este periodo para evitar doble asignación manual en el drawer
  const vinculosOcupadosPorFila = useMemo(() => {
    const map = new Map<number, { fila_excel: number; nombre_excel: string | null; fila_id: number }>();
    for (const f of filas) {
      const v = vinculacionesMap.get(f.fila_excel);
      const vid = v?.vinculo?.id ?? f.vinculo_laboral_id;
      if (vid) {
        map.set(vid, {
          fila_excel: f.fila_excel,
          nombre_excel: f.nombre_excel,
          fila_id: f.id,
        });
      }
    }
    return map;
  }, [filas, vinculacionesMap]);

  // Revalidación focalizada por empresa (o global si empresaId no se especifica) tras cambiar seguros/config
  const revalidarFilasPorConfig = useCallback(
    async (empresaAfectadaId?: number) => {
      if (!periodoRow) return;
      const maestros = await cargarMaestrosBoletas();
      const segs = await cargarSegurosPeriodo(periodoRow.id);
      const dataFilas = await cargarFilasYEmisionesPeriodo(periodoRow.id);

      setEmpresas(maestros.empresas);
      setVinculos(maestros.vinculos);
      setParametrosVigencia(maestros.parametrosVigencia);
      setConceptosEmpresa(maestros.conceptosEmpresa);
      setFirmas(maestros.firmas);
      setFeriados(maestros.feriados);
      setTasasPension(maestros.tasasPension);
      setCatalogoConceptos(maestros.catalogoConceptos);
      setCatalogoSuspensiones(maestros.catalogoSuspensiones);
      setSegurosMap(segs);

      const objetivo = dataFilas.filas.filter(
        (f) =>
          f.estado !== "GENERADO" &&
          (!empresaAfectadaId || f.empresa_interna_id === empresaAfectadaId)
      );

      if (objetivo.length > 0) {
        const paramsActual = resolverParametrosParaPeriodo(
          { anio, mes },
          maestros.parametrosVigencia,
          maestros.feriados,
          maestros.catalogoConceptos,
          maestros.catalogoSuspensiones
        );
        const manualMapConfig = new Map<number, number>();
        for (const f of dataFilas.filas) {
          const vid = f.decisiones_json?.vinculo_laboral_id_manual;
          if (vid) manualMapConfig.set(f.fila_excel, vid);
        }
        const vincs = vincularFilasConMaestros(
          dataFilas.filas.map((f) => f.datos_excel_compact),
          maestros.empresas,
          maestros.vinculos,
          { anio, mes },
          periodoRow.empresas_incluidas,
          manualMapConfig.size > 0 ? manualMapConfig : undefined
        );

        for (const f of objetivo) {
          const v = vincs.get(f.fila_excel);
          if (!v) continue;
          const seg = f.empresa_interna_id ? segs.get(f.empresa_interna_id) ?? null : null;
          const calc = calcularFilaR08({
            fila: f.datos_excel_compact,
            variante: dataFilas.ultimaImportacion?.variante_detectada || "NUEVA_ASISTENCIA_PERFECTA",
            periodo: { anio, mes },
            vinculacion: v,
            decisiones: f.decisiones_json || {},
            parametros: paramsActual,
            conceptosEmpresa: maestros.conceptosEmpresa,
            segurosEmpresa: seg,
            yaGenerada: f.version_vigente > 0,
            requiereReconfirmacion: f.requiere_reconfirmacion,
          });
          await actualizarFilaCalculada({
            filaId: f.id,
            periodoId: periodoRow.id,
            decisiones: f.decisiones_json || {},
            lineas: calc.lineas,
            suspensiones: calc.suspensiones,
            totales: {
              ...calc.totales,
              jornada: calc.jornada,
              control_excel: calc.control_excel,
              posible_cese_detectado: calc.posible_cese_detectado,
              terminos_cese_encontrados: calc.terminos_cese_encontrados,
            },
            estado: calc.estado,
            motivosPendientes: calc.motivos_pendientes,
            advertencias: calc.advertencias,
            requiereReconfirmacion: f.requiere_reconfirmacion,
            motivoAuditoria: empresaAfectadaId
              ? "Revalidación focalizada por cambio de configuración de empresa"
              : "Revalidación por cambio de parámetros/feriados del periodo",
            usuarioId: user?.id,
          });
        }
      }

      const reloaded = await cargarFilasYEmisionesPeriodo(periodoRow.id);
      setFilas(reloaded.filas);
      setEmisiones(reloaded.emisiones);
      setUltimaImportacion(reloaded.ultimaImportacion);
    },
    [periodoRow, anio, mes, user?.id]
  );

  // Guardar decisiones de una sola fila (revalida solo esa fila, incluyendo posible cambio de vínculo manual)
  const handleSaveDecisionesFila = async (
    filaDb: BoletaFilaDbRow,
    nuevasDecisiones: DecisionesUsuarioFila,
    motivoAuditoria: string,
    guardarJornadaConVigencia: boolean
  ) => {
    if (!periodoRow) return;
    const manualId = nuevasDecisiones.vinculo_laboral_id_manual ?? null;
    const manualMap = manualId
      ? new Map<number, number>([[filaDb.fila_excel, manualId]])
      : undefined;

    const vinc = vincularFilasConMaestros(
      [filaDb.datos_excel_compact],
      empresas,
      vinculos,
      { anio, mes },
      empresasIncluidas,
      manualMap
    ).get(filaDb.fila_excel);
    if (!vinc) return;

    if (
      guardarJornadaConVigencia &&
      vinc.vinculo &&
      nuevasDecisiones.jornada_diaria_override
    ) {
      await guardarJornadaVinculoVigencia({
        vinculoId: vinc.vinculo.id,
        horasDiarias: nuevasDecisiones.jornada_diaria_override,
        horasMensualesFijas: nuevasDecisiones.jornada_diaria_override === 4 ? 90 : null,
        vigenteDesde: `${anio}-${String(mes).padStart(2, "0")}-01`,
        usuarioId: user?.id,
      });
    }

    const nuevaEmpresaId = vinc.empresa?.id ?? filaDb.empresa_interna_id ?? null;
    const nuevoVinculoId = vinc.vinculo?.id ?? null;
    const nuevaPersonaId = vinc.vinculo?.persona_id ?? null;
    const nuevaClaveUnica = construirClaveUnicaFila(
      nuevoVinculoId,
      nuevaEmpresaId,
      filaDb.datos_excel_compact.documento_raw,
      filaDb.fila_excel
    );

    const seg = nuevaEmpresaId ? segurosMap.get(nuevaEmpresaId) ?? null : null;

    const calc = calcularFilaR08({
      fila: filaDb.datos_excel_compact,
      variante: varianteActual,
      periodo: { anio, mes },
      vinculacion: vinc,
      decisiones: nuevasDecisiones,
      parametros: parametrosActuales,
      conceptosEmpresa,
      segurosEmpresa: seg,
      yaGenerada: filaDb.version_vigente > 0,
      requiereReconfirmacion: false,
    });

    const cambioVinculoManual =
      (filaDb.decisiones_json?.vinculo_laboral_id_manual ?? null) !== manualId;

    await actualizarFilaCalculada({
      filaId: filaDb.id,
      periodoId: periodoRow.id,
      personaId: nuevaPersonaId,
      vinculoLaboralId: nuevoVinculoId,
      estadoVinculacion: vinc.estado_vinculacion,
      claveUnica: nuevaClaveUnica,
      decisiones: nuevasDecisiones,
      lineas: calc.lineas,
      suspensiones: calc.suspensiones,
      totales: {
        ...calc.totales,
        jornada: calc.jornada,
        control_excel: calc.control_excel,
        posible_cese_detectado: calc.posible_cese_detectado,
        terminos_cese_encontrados: calc.terminos_cese_encontrados,
      },
      estado: calc.estado,
      motivosPendientes: calc.motivos_pendientes,
      advertencias: calc.advertencias,
      requiereReconfirmacion: false,
      valorAnterior: filaDb.decisiones_json,
      motivoAuditoria,
      accionAuditoria: cambioVinculoManual ? "VINCULAR_MANUAL" : "ACTUALIZAR_DECISION",
      usuarioId: user?.id,
    });

    // Actualizar localmente solo la fila afectada
    setFilas((prev) =>
      prev.map((item) =>
        item.id === filaDb.id
          ? {
              ...item,
              persona_id: nuevaPersonaId,
              vinculo_laboral_id: nuevoVinculoId,
              estado_vinculacion: vinc.estado_vinculacion,
              clave_unica: nuevaClaveUnica,
              decisiones_json: nuevasDecisiones,
              lineas_calculadas: calc.lineas,
              suspensiones_calculadas: calc.suspensiones,
              totales_calculados: {
                ...calc.totales,
                jornada: calc.jornada,
                control_excel: calc.control_excel,
                posible_cese_detectado: calc.posible_cese_detectado,
                terminos_cese_encontrados: calc.terminos_cese_encontrados,
              },
              estado: calc.estado,
              motivos_pendientes: calc.motivos_pendientes,
              advertencias_calculo: calc.advertencias,
              requiere_reconfirmacion: false,
            }
          : item
      )
    );
    setStatusMessage(`Fila #${filaDb.fila_excel} revalidada → Estado: ${calc.estado}.`);
  };

  // Emitir una boleta (o nueva versión autorizada)
  const emitirUnaFila = async (
    filaDb: BoletaFilaDbRow,
    motivoReemision?: string,
    decisionesOverride?: DecisionesUsuarioFila
  ): Promise<BoletaEmisionDbRow | null> => {
    if (!periodoRow) return null;
    const decsEfectivas = decisionesOverride ?? filaDb.decisiones_json ?? {};
    const manualMap = decsEfectivas.vinculo_laboral_id_manual
      ? new Map<number, number>([
          [filaDb.fila_excel, decsEfectivas.vinculo_laboral_id_manual],
        ])
      : undefined;
    const vinc = manualMap
      ? vincularFilasConMaestros(
          [filaDb.datos_excel_compact],
          empresas,
          vinculos,
          { anio, mes },
          empresasIncluidas,
          manualMap
        ).get(filaDb.fila_excel)
      : vinculacionesMap.get(filaDb.fila_excel);
    if (!vinc?.empresa || !vinc?.vinculo) return null;
    const seg = segurosMap.get(vinc.empresa.id);
    if (!seg || !seg.confirmado) return null;

    const calc = calcularFilaR08({
      fila: filaDb.datos_excel_compact,
      variante: varianteActual,
      periodo: { anio, mes },
      vinculacion: vinc,
      decisiones: decsEfectivas,
      parametros: parametrosActuales,
      conceptosEmpresa,
      segurosEmpresa: seg,
      yaGenerada: false,
      requiereReconfirmacion: false,
    });

    if (calc.estado !== "LISTO") return null;

    const firmaVig = resolverFirmaVigenteEmpresa(vinc.empresa.id, { anio, mes }, firmas);
    const nuevaVersion = (filaDb.version_vigente || 0) + 1;

    const snapshot = construirSnapshotBoletaR08({
      periodo: { anio, mes },
      empresa: vinc.empresa,
      vinculo: vinc.vinculo,
      calculo: calc,
      seguros: seg,
      rmv: parametrosActuales.rmv,
      tasaEssalud: parametrosActuales.tasa_essalud,
      firma: firmaVig
        ? {
            id: firmaVig.id,
            storage_path: firmaVig.storage_path,
            firmante_nombre: firmaVig.firmante_nombre,
            firmante_cargo: firmaVig.firmante_cargo,
          }
        : null,
      version: nuevaVersion,
      esBaja: Boolean(
        decsEfectivas.liquidacion_aprobada ||
          decsEfectivas.cese_confirmado ||
          decsEfectivas.fecha_cese_confirmada
      ),
    });

    return emitirBoletaVersionada({
      boletaFilaId: filaDb.id,
      periodoId: periodoRow.id,
      empresaId: vinc.empresa.id,
      personaId: vinc.vinculo.persona_id,
      vinculoId: vinc.vinculo.id,
      nuevaVersion,
      snapshot,
      motivoReemision: motivoReemision || null,
      usuarioId: user?.id,
    });
  };

  const handleEmitirLote = async (soloSeleccionadas: boolean) => {
    if (!periodoRow || !canOperate) return;
    const candidatas = filasFiltradas.filter(
      (f) =>
        f.estado === "LISTO" &&
        f.version_vigente === 0 &&
        (!soloSeleccionadas || selectedIds.has(f.id))
    );
    if (candidatas.length === 0) {
      setStatusMessage("No hay boletas en estado LISTO pendientes de emitir en la selección actual.");
      return;
    }

    setProcessingBatch(true);
    setBatchProgress({ done: 0, total: candidatas.length });
    setError(null);
    let emitidas = 0;

    try {
      for (let i = 0; i < candidatas.length; i++) {
        const res = await emitirUnaFila(candidatas[i]);
        if (res) emitidas++;
        setBatchProgress({ done: i + 1, total: candidatas.length });
      }
      const reloaded = await cargarFilasYEmisionesPeriodo(periodoRow.id);
      setFilas(reloaded.filas);
      setEmisiones(reloaded.emisiones);
      setStatusMessage(
        `Se emitieron ${emitidas} boletas R08 (guardadas como snapshot inmutable en BD, 0 bytes en Storage).`
      );
    } catch (e: any) {
      setError(e.message || "Error durante la emisión en lote.");
    } finally {
      setProcessingBatch(false);
      setBatchProgress(null);
    }
  };

  // Previsualizar PDF (si ya emitida usa snapshot inmutable; si no, construye borrador en memoria)
  const handleOpenPreview = async (
    filaDb: BoletaFilaDbRow,
    decisionesOverride?: DecisionesUsuarioFila
  ) => {
    const versiones = emisionesPorFila.get(filaDb.id) || [];
    const vigente = versiones.find((v) => v.es_vigente) || null;

    if (vigente && !decisionesOverride) {
      const firmaImg = await obtenerFirmaImagenCacheada(
        vigente.snapshot_boleta.firma.storage_path
      );
      setPreviewState({
        open: true,
        snapshot: vigente.snapshot_boleta,
        versiones,
        firmaImg,
        esBorrador: false,
      });
      return;
    }

    const decsEfectivas = decisionesOverride ?? filaDb.decisiones_json ?? {};
    const manualPreviewMap = decsEfectivas.vinculo_laboral_id_manual
      ? new Map<number, number>([
          [filaDb.fila_excel, decsEfectivas.vinculo_laboral_id_manual],
        ])
      : undefined;
    const vinc = manualPreviewMap
      ? vincularFilasConMaestros(
          [filaDb.datos_excel_compact],
          empresas,
          vinculos,
          { anio, mes },
          empresasIncluidas,
          manualPreviewMap
        ).get(filaDb.fila_excel)
      : vinculacionesMap.get(filaDb.fila_excel);
    if (!vinc?.empresa || !vinc?.vinculo) {
      setError("La fila debe estar vinculada a un trabajador y empresa para generar vista previa.");
      return;
    }

    const seg = segurosMap.get(vinc.empresa.id) || {
      empresa_interna_id: vinc.empresa.id,
      vida_ley_0803: 0,
      sctr_pension_0805: 0,
      sctr_salud_0810: 0,
      confirmado: false,
    };
    const calc = calcularFilaR08({
      fila: filaDb.datos_excel_compact,
      variante: varianteActual,
      periodo: { anio, mes },
      vinculacion: vinc,
      decisiones: decisionesOverride ?? filaDb.decisiones_json ?? {},
      parametros: parametrosActuales,
      conceptosEmpresa,
      segurosEmpresa: seg,
    });
    const firmaVig = resolverFirmaVigenteEmpresa(vinc.empresa.id, { anio, mes }, firmas);
    const firmaImg = await obtenerFirmaImagenCacheada(firmaVig?.storage_path ?? null);

    const snap = construirSnapshotBoletaR08({
      periodo: { anio, mes },
      empresa: vinc.empresa,
      vinculo: vinc.vinculo,
      calculo: calc,
      seguros: seg,
      rmv: parametrosActuales.rmv,
      tasaEssalud: parametrosActuales.tasa_essalud,
      firma: firmaVig
        ? {
            id: firmaVig.id,
            storage_path: firmaVig.storage_path,
            firmante_nombre: firmaVig.firmante_nombre,
            firmante_cargo: firmaVig.firmante_cargo,
          }
        : null,
      version: Math.max(1, filaDb.version_vigente || 1),
      esBaja: Boolean(
        decsEfectivas.liquidacion_aprobada ||
          decsEfectivas.cese_confirmado ||
          decsEfectivas.fecha_cese_confirmada
      ),
    });

    setPreviewState({
      open: true,
      snapshot: snap,
      versiones,
      firmaImg,
      esBorrador: true,
    });
  };

  // Descargar ZIP o PDF consolidado de boletas emitidas (seleccionadas o todas las filtradas)
  const handleDescargarEmitidas = async (modo: "zip" | "consolidado", soloSeleccionadas: boolean) => {
    const filasObjetivo = filasFiltradas.filter(
      (f) => f.estado === "GENERADO" && (!soloSeleccionadas || selectedIds.has(f.id))
    );

    const snaps: SnapshotBoletaR08[] = [];
    for (const f of filasObjetivo) {
      const vig = (emisionesPorFila.get(f.id) || []).find((e) => e.es_vigente);
      if (vig) snaps.push(vig.snapshot_boleta);
    }

    if (snaps.length === 0) {
      setStatusMessage("No hay boletas EMITIDAS en la selección para descargar.");
      return;
    }

    setProcessingBatch(true);
    setBatchProgress({ done: 0, total: snaps.length });
    setError(null);

    try {
      // Precargar firmas únicas una sola vez
      const rutasFirmas = Array.from(
        new Set(snaps.map((s) => s.firma.storage_path).filter(Boolean) as string[])
      );
      const firmasMap = new Map<string, FirmaImagenCargada>();
      for (const path of rutasFirmas) {
        const img = await obtenerFirmaImagenCacheada(path);
        if (img) firmasMap.set(path, img);
      }

      const yyyymm = `${anio}${String(mes).padStart(2, "0")}`;
      const empFiltro = filterEmpresaId
        ? empresasV1.find((e) => String(e.id) === filterEmpresaId)
        : null;
      const sufijoEmp = empFiltro ? `_${sanitizarNombreCarpeta(empFiltro.razon_social)}` : "";

      if (modo === "zip") {
        const blob = await generarZipBoletasPlame(snaps, firmasMap, (done, total) => {
          setBatchProgress({ done, total });
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Boletas_R08_${yyyymm}${sufijoEmp}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setStatusMessage(`ZIP descargado con ${snaps.length} boletas en nomenclatura PLAME.`);
      } else {
        const pdf = generarPdfConsolidado(snaps, firmasMap);
        pdf.save(`Boletas_R08_${yyyymm}${sufijoEmp}_CONSOLIDADO.pdf`);
        setStatusMessage(`PDF consolidado descargado con ${snaps.length} boletas.`);
      }
    } catch (e: any) {
      setError(e.message || "Error generando descarga de boletas.");
    } finally {
      setProcessingBatch(false);
      setBatchProgress(null);
    }
  };

  // Descargar 1 PDF de Liquidación aprobada directamente desde la tabla
  const handleDescargarPdfLiquidacion = async (liq: BoletaLiquidacionDbRow) => {
    if (!liq.snapshot_liquidacion) return;
    const snap = liq.snapshot_liquidacion;
    const [firmaImg, logoImg] = await Promise.all([
      obtenerFirmaImagenCacheada(snap.firma.storage_path),
      cargarLogoEmpresaComoDataUrl(snap.empresa.logo_url, snap.empresa.ruc),
    ]);
    const pdf = generarPdfLiquidacion(snap, firmaImg, logoImg);
    pdf.save(snap.nombre_archivo_pdf);
  };

  // Descargar 1 PDF emitido directamente desde la tabla
  const handleDescargarIndividual = async (filaDb: BoletaFilaDbRow) => {
    const vig = (emisionesPorFila.get(filaDb.id) || []).find((e) => e.es_vigente);
    if (!vig) {
      await handleOpenPreview(filaDb);
      return;
    }
    const firmaImg = await obtenerFirmaImagenCacheada(vig.snapshot_boleta.firma.storage_path);
    const pdf = generarPdfBoletaIndividual(vig.snapshot_boleta, firmaImg);
    pdf.save(vig.nombre_archivo_plame);
  };

  // Exportar relación de pendientes (contando cada persona una sola vez con todos sus motivos)
  const handleExportarPendientes = () => {
    const pendientes = filas.filter(
      (f) => f.estado === "PENDIENTE" || f.estado === "CESE_LIQUIDACION"
    );
    if (pendientes.length === 0) {
      setStatusMessage("No existen filas pendientes ni ceses por exportar en este periodo.");
      return;
    }

    const rowsExcel = pendientes.map((f) => {
      const emp = empresas.find((e) => e.id === f.empresa_interna_id);
      const motivosTxt = (f.motivos_pendientes || [])
        .map(
          (m: any) =>
            `[${m.categoria}] ${m.mensaje}${m.columna ? ` (Col. ${m.columna})` : ""}`
        )
        .join(" | ");
      return {
        Periodo: `${String(mes).padStart(2, "0")}/${anio}`,
        Empresa: emp?.razon_social || f.empresa_excel || "SIN EMPRESA",
        Fila_Excel: f.fila_excel,
        Documento: f.documento_excel || "",
        Trabajador: f.nombre_excel || "",
        Estado: f.estado,
        Cantidad_Motivos: (f.motivos_pendientes || []).length,
        Motivos_Detalle: motivosTxt || (f.estado === "CESE_LIQUIDACION" ? "Cese confirmado - Pendiente de liquidación" : ""),
        Observacion_Excel: f.datos_excel_compact?.observaciones || "",
      };
    });

    const ws = XLSX.utils.json_to_sheet(rowsExcel);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Pendientes_R08");
    XLSX.writeFile(wb, `Pendientes_Boletas_R08_${anio}${String(mes).padStart(2, "0")}.xlsx`);
  };

  // KPIs contando personas únicas por fila (regla 9: contar cada persona una sola vez en el resumen)
  const kpis = useMemo(() => {
    const unicasTotal = new Set<string>();
    let listas = 0;
    let pendientes = 0;
    let sinVinculo = 0;
    let ceses = 0;
    let generadas = 0;

    for (const f of filas) {
      unicasTotal.add(f.documento_excel || `fila_${f.fila_excel}`);
      const noVinculado =
        f.estado_vinculacion !== "VINCULADO" ||
        (f.motivos_pendientes || []).some((m: any) => m.categoria === "VINCULACION");
      if (noVinculado) sinVinculo++;
      if (f.estado === "LISTO") listas++;
      else if (f.estado === "PENDIENTE") pendientes++;
      else if (f.estado === "CESE_LIQUIDACION") ceses++;
      else if (f.estado === "GENERADO") generadas++;
    }
    return {
      totalFilas: filas.length,
      personasUnicas: unicasTotal.size,
      listas,
      pendientes,
      sinVinculo,
      ceses,
      generadas,
    };
  }, [filas]);

  const filasFiltradas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return filas.filter((f) => {
      if (filterEmpresaId && String(f.empresa_interna_id || "") !== filterEmpresaId) {
        return false;
      }
      if (filterEstado === "SIN_VINCULO") {
        const noVinc =
          f.estado_vinculacion !== "VINCULADO" ||
          (f.motivos_pendientes || []).some((m: any) => m.categoria === "VINCULACION");
        if (!noVinc) return false;
      } else if (filterEstado && f.estado !== filterEstado) {
        return false;
      }
      if (filterCategoriaPend) {
        const tieneCat = (f.motivos_pendientes || []).some(
          (m: any) => m.categoria === filterCategoriaPend
        );
        if (!tieneCat) return false;
      }
      if (q) {
        const texto = `${f.nombre_excel || ""} ${f.documento_excel || ""} ${f.empresa_excel || ""} ${f.fila_excel}`.toLowerCase();
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [filas, filterEmpresaId, filterEstado, filterCategoriaPend, search]);

  const allFilteredSelected =
    filasFiltradas.length > 0 && filasFiltradas.every((f) => selectedIds.has(f.id));

  // Snapshots para exportación TXT PDT PLAME (solo se calculan al abrir el modal)
  const construirSnapshotParaPlame = useCallback(
    (f: BoletaFilaDbRow): SnapshotBoletaR08 | null => {
      if (f.estado === "GENERADO") {
        const vig = (emisionesPorFila.get(f.id) || []).find((e) => e.es_vigente);
        if (vig) return vig.snapshot_boleta;
      }
      const vinc = vinculacionesMap.get(f.fila_excel);
      if (!vinc?.empresa || !vinc?.vinculo) return null;
      const seg = segurosMap.get(vinc.empresa.id) || {
        empresa_interna_id: vinc.empresa.id,
        vida_ley_0803: 0,
        sctr_pension_0805: 0,
        sctr_salud_0810: 0,
        confirmado: false,
      };
      const decs: DecisionesUsuarioFila = f.decisiones_json ?? {};
      const calc = calcularFilaR08({
        fila: f.datos_excel_compact,
        variante: varianteActual,
        periodo: { anio, mes },
        vinculacion: vinc,
        decisiones: decs,
        parametros: parametrosActuales,
        conceptosEmpresa,
        segurosEmpresa: seg,
      });
      const firmaVig = resolverFirmaVigenteEmpresa(vinc.empresa.id, { anio, mes }, firmas);
      return construirSnapshotBoletaR08({
        periodo: { anio, mes },
        empresa: vinc.empresa,
        vinculo: vinc.vinculo,
        calculo: calc,
        seguros: seg,
        rmv: parametrosActuales.rmv,
        tasaEssalud: parametrosActuales.tasa_essalud,
        firma: firmaVig
          ? {
              id: firmaVig.id,
              storage_path: firmaVig.storage_path,
              firmante_nombre: firmaVig.firmante_nombre,
              firmante_cargo: firmaVig.firmante_cargo,
            }
          : null,
        version: Math.max(1, f.version_vigente || 1),
        esBaja: Boolean(
          decs.liquidacion_aprobada ||
            decs.cese_confirmado ||
            decs.fecha_cese_confirmada
        ),
      });
    },
    [
      emisionesPorFila,
      vinculacionesMap,
      segurosMap,
      varianteActual,
      anio,
      mes,
      parametrosActuales,
      conceptosEmpresa,
      firmas,
    ]
  );

  const plameSnapshots = useMemo(() => {
    if (!plameModalOpen) {
      return {
        emitidas: [] as SnapshotBoletaR08[],
        listasYEmitidas: [] as SnapshotBoletaR08[],
        seleccionadas: [] as SnapshotBoletaR08[],
        pendientesExcluidas: 0,
      };
    }
    const emitidas: SnapshotBoletaR08[] = [];
    const listasYEmitidas: SnapshotBoletaR08[] = [];
    const seleccionadas: SnapshotBoletaR08[] = [];
    let pendientesExcluidas = 0;

    for (const f of filasFiltradas) {
      if (f.estado !== "GENERADO" && f.estado !== "LISTO") {
        pendientesExcluidas++;
        continue;
      }
      const snap = construirSnapshotParaPlame(f);
      if (!snap) {
        pendientesExcluidas++;
        continue;
      }
      listasYEmitidas.push(snap);
      if (f.estado === "GENERADO") {
        emitidas.push(snap);
      }
      if (selectedIds.has(f.id)) {
        seleccionadas.push(snap);
      }
    }

    return {
      emitidas,
      listasYEmitidas,
      seleccionadas,
      pendientesExcluidas,
    };
  }, [plameModalOpen, filasFiltradas, selectedIds, construirSnapshotParaPlame]);

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filasFiltradas.forEach((f) => next.delete(f.id));
      } else {
        filasFiltradas.forEach((f) => next.add(f.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const segurosPendientesCount = useMemo(() => {
    return empresasIncluidas.filter((id) => !segurosMap.get(id)?.confirmado).length;
  }, [empresasIncluidas, segurosMap]);

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-6 pb-10">
      {/* Encabezado y selector de periodo */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900">
                  Generador de Boletas Mensuales R08
                </h1>
                <p className="text-xs text-slate-500">
                  Importación de planilla mensual, validación de incidencias, emisión versionada sin consumo de Storage y descarga PLAME.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={mes}
              onChange={(e) => setMes(Number(e.target.value))}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white text-slate-800"
            >
              {MESES_ES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {String(i + 1).padStart(2, "0")} · {m}
                </option>
              ))}
            </select>
            <select
              value={anio}
              onChange={(e) => setAnio(Number(e.target.value))}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white text-slate-800 font-mono"
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => cargarTodo(anio, mes)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Recargar
            </button>
          </div>
        </div>

        {/* Alerta rápida de seguros pendientes */}
        {segurosPendientesCount > 0 && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Faltan confirmar los seguros mensuales (0803, 0805, 0810) en{" "}
                <strong>{segurosPendientesCount} empresa(s)</strong> para{" "}
                <strong>
                  {MESES_ES[mes - 1]} {anio}
                </strong>
                . Las boletas de esas empresas no podrán emitirse hasta confirmarlos.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("configuracion")}
              className="px-3 py-1 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700"
            >
              Ir a Configuración
            </button>
          </div>
        )}

        {/* KPIs */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Filas / Personas</div>
            <div className="text-lg font-bold text-slate-900 font-mono">
              {kpis.totalFilas} <span className="text-xs font-normal text-slate-500">({kpis.personasUnicas})</span>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-[11px] font-semibold text-emerald-700 uppercase">Listas</div>
            <div className="text-lg font-bold text-emerald-900 font-mono">{kpis.listas}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab("revision");
              setFilterEstado(filterEstado === "SIN_VINCULO" ? "" : "SIN_VINCULO");
            }}
            title="Clic para filtrar trabajadores en planilla que no figuran con vínculo en el sistema"
            className={`p-3 rounded-xl border text-left transition ${
              kpis.sinVinculo > 0
                ? "bg-red-100 border-red-400 ring-1 ring-red-200 hover:bg-red-200/70"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div
              className={`text-[11px] font-extrabold uppercase flex items-center gap-1 ${
                kpis.sinVinculo > 0 ? "text-red-800" : "text-slate-500"
              }`}
            >
              <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
              Sin Vínculo
            </div>
            <div
              className={`text-lg font-bold font-mono ${
                kpis.sinVinculo > 0 ? "text-red-950" : "text-slate-700"
              }`}
            >
              {kpis.sinVinculo}
            </div>
          </button>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-[11px] font-semibold text-amber-700 uppercase">Pendientes</div>
            <div className="text-lg font-bold text-amber-900 font-mono">{kpis.pendientes}</div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
            <div className="text-[11px] font-semibold text-purple-700 uppercase">Ceses / Liq.</div>
            <div className="text-lg font-bold text-purple-900 font-mono">{kpis.ceses}</div>
          </div>
          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
            <div className="text-[11px] font-semibold text-blue-700 uppercase">Emitidas</div>
            <div className="text-lg font-bold text-blue-900 font-mono">{kpis.generadas}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">RMV / EsSalud</div>
            <div className="text-sm font-bold text-slate-900 font-mono mt-1">
              S/ {parametrosActuales.rmv.toFixed(0)} · {(parametrosActuales.tasa_essalud * 100).toFixed(0)}%
            </div>
          </div>
        </div>

        {/* Navegación por Tabs */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => setActiveTab("revision")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === "revision"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Mesa de Revisión y Emisión ({filas.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("importar")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === "importar"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Importar Excel Mensual
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("configuracion")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === "configuracion"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Configuración Mensual y Firmas
            {segurosPendientesCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-white">
                {segurosPendientesCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Mensajes globales */}
      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-emerald-700 font-bold hover:underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Barra de progreso para lotes */}
      {processingBatch && batchProgress && (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center gap-3">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
          <div className="flex-1">
            <div className="font-bold">
              Procesando lote ({batchProgress.done} / {batchProgress.total})...
            </div>
            <div className="w-full h-2 bg-blue-200 rounded-full mt-1.5 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{
                  width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
          <span className="text-xs font-medium">Cargando periodo {MESES_ES[mes - 1]} {anio}...</span>
        </div>
      ) : !periodoRow ? null : activeTab === "configuracion" ? (
        <ConfiguracionMensualPanel
          periodoRow={periodoRow}
          empresasV1={empresasV1}
          empresasIncluidas={empresasIncluidas}
          onToggleEmpresaIncluida={async (empId) => {
            const next = empresasIncluidas.includes(empId)
              ? empresasIncluidas.filter((x) => x !== empId)
              : [...empresasIncluidas, empId];
            await actualizarEmpresasPeriodo(periodoRow.id, next);
            setPeriodoRow({ ...periodoRow, empresas_incluidas: next });
          }}
          segurosMap={segurosMap}
          parametrosActuales={parametrosActuales}
          parametrosVigencia={parametrosVigencia}
          feriados={feriados}
          conceptosEmpresa={conceptosEmpresa}
          firmas={firmas}
          tasasPension={tasasPension}
          canOperate={canOperate}
          canManageConfig={canManageConfig}
          usuarioId={user?.id}
          onRefreshAll={revalidarFilasPorConfig}
        />
      ) : activeTab === "importar" ? (
        <ImportarPlanillaPanel
          periodoRow={periodoRow}
          empresas={empresas}
          empresasIncluidas={empresasIncluidas}
          vinculos={vinculos}
          parametros={parametrosActuales}
          conceptosEmpresa={conceptosEmpresa}
          segurosMap={segurosMap}
          filasExistentes={filas}
          canOperate={canOperate}
          usuarioId={user?.id}
          onImportSuccess={async () => {
            await cargarTodo(anio, mes);
            setActiveTab("revision");
            setStatusMessage("Planilla importada y validada correctamente.");
          }}
        />
      ) : (
        /* TAB: MESA DE REVISIÓN Y EMISIÓN */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Toolbar de filtros y acciones masivas */}
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por DNI/CE, apellidos, nombres o fila Excel..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <select
                value={filterEmpresaId}
                onChange={(e) => setFilterEmpresaId(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-medium text-slate-700"
              >
                <option value="">Todas las empresas</option>
                {empresasV1.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.razon_social}
                  </option>
                ))}
              </select>

              <select
                value={filterEstado}
                onChange={(e) => setFilterEstado(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-medium text-slate-700"
              >
                <option value="">Todos los estados</option>
                <option value="SIN_VINCULO">🚨 Sin vínculo en sistema</option>
                <option value="LISTO">Listo para emitir</option>
                <option value="PENDIENTE">Pendiente de revisión</option>
                <option value="CESE_LIQUIDACION">Cese (Liquidación)</option>
                <option value="GENERADO">Emitido / Generado</option>
              </select>

              <select
                value={filterCategoriaPend}
                onChange={(e) => setFilterCategoriaPend(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-medium text-slate-700"
              >
                <option value="">Cualquier motivo</option>
                <option value="VINCULACION">Vinculación maestro</option>
                <option value="SUBSIDIO">Subsidios</option>
                <option value="VACACIONES">Vacaciones</option>
                <option value="LICENCIA">Licencias / Incidencias</option>
                <option value="JORNADA">Jornada</option>
                <option value="CESE">Posible cese</option>
                <option value="CONFIGURACION">Configuración / Seguros</option>
                <option value="CONSISTENCIA">Consistencia / Neto</option>
                <option value="CONCEPTO_PENDIENTE">Concepto por confirmar</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
              <div className="text-xs text-slate-600 flex items-center gap-2">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                Mostrando <strong>{filasFiltradas.length}</strong> de {filas.length} filas
                {selectedIds.size > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold">
                    {selectedIds.size} seleccionadas
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportarPendientes}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Exportar Pendientes
                </button>

                {canOperate && (
                  <button
                    type="button"
                    disabled={processingBatch}
                    onClick={() => handleEmitirLote(selectedIds.size > 0)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {selectedIds.size > 0
                      ? `Emitir seleccionadas listas`
                      : `Emitir todas las listas (${kpis.listas})`}
                  </button>
                )}

                <button
                  type="button"
                  disabled={processingBatch}
                  onClick={() => handleDescargarEmitidas("zip", selectedIds.size > 0)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  {selectedIds.size > 0 ? "Descargar ZIP selección" : "Descargar ZIP emitidas"}
                </button>

                <button
                  type="button"
                  disabled={processingBatch}
                  onClick={() => handleDescargarEmitidas("consolidado", selectedIds.size > 0)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-900 text-white disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  PDF Consolidado
                </button>

                <button
                  type="button"
                  disabled={processingBatch || filas.length === 0}
                  onClick={() => setPlameModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
                  title="Generar archivos .jor, .snl y .rem para importar al PDT PLAME (SUNAT)"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Exportar TXT PLAME
                </button>
              </div>
            </div>
          </div>

          {/* Tabla operativa */}
          {filas.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">
                Aún no se ha importado la planilla de {MESES_ES[mes - 1]} {anio}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Primero confirme los seguros mensuales en la pestaña Configuración y luego importe el archivo Excel de fin de mes.
              </p>
              {canOperate && (
                <button
                  type="button"
                  onClick={() => setActiveTab("importar")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                >
                  <Upload className="w-4 h-4" /> Importar Planilla Excel
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-3 text-center w-9">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                      />
                    </th>
                    <th className="px-3 py-3 text-left">Fila</th>
                    <th className="px-3 py-3 text-left">Empresa</th>
                    <th className="px-3 py-3 text-left">Documento / Trabajador</th>
                    <th className="px-3 py-3 text-right">Neto R08</th>
                    <th className="px-3 py-3 text-right">Dif. Excel</th>
                    <th className="px-3 py-3 text-center">Estado</th>
                    <th className="px-3 py-3 text-left">Motivos / Observaciones</th>
                    <th className="px-3 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filasFiltradas.map((f) => {
                    const emp = empresas.find((e) => e.id === f.empresa_interna_id);
                    const tot = f.totales_calculados || {};
                    const motivos = f.motivos_pendientes || [];
                    const diffNeto = Number(tot.diferencia_neto || 0);
                    const sinVinculoCritico =
                      f.estado_vinculacion !== "VINCULADO" ||
                      motivos.some((m: any) => m.categoria === "VINCULACION");
                    const vincActual = vinculacionesMap.get(f.fila_excel);
                    const esVinculoManual = Boolean(f.decisiones_json?.vinculo_laboral_id_manual);
                    const liqVigente = liquidacionVigentePorFila.get(f.id) || null;
                    const esPosibleOCese =
                      f.estado === "CESE_LIQUIDACION" ||
                      Boolean(tot.posible_cese_detectado) ||
                      Boolean(liqVigente) ||
                      Boolean(f.decisiones_json?.liquidacion_aprobada);

                    return (
                      <tr
                        key={f.id}
                        className={`transition ${
                          sinVinculoCritico
                            ? "bg-red-50/80 hover:bg-red-100/75 border-l-4 border-l-red-600"
                            : selectedIds.has(f.id)
                              ? "bg-blue-50/40 hover:bg-slate-50/80"
                              : "hover:bg-slate-50/80"
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(f.id)}
                            onChange={() => toggleSelectRow(f.id)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-500">#{f.fila_excel}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                          {emp?.razon_social || f.empresa_excel || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <div
                            className={`font-semibold ${
                              sinVinculoCritico ? "text-red-950" : "text-slate-900"
                            }`}
                          >
                            {f.nombre_excel || "—"}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span className={sinVinculoCritico ? "text-red-700 font-bold" : ""}>
                              {f.documento_excel || "SIN DOC"}
                            </span>
                            {esVinculoManual && vincActual?.vinculo && (
                              <span
                                title="Vinculado manualmente a ficha oficial del sistema"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 font-sans font-semibold text-[10px]"
                              >
                                <Link2 className="w-2.5 h-2.5" />→{" "}
                                {vincActual.vinculo.persona.numero_documento}
                              </span>
                            )}
                            {f.version_vigente > 0 && (
                              <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 font-sans font-semibold">
                                v{f.version_vigente}
                              </span>
                            )}
                            {liqVigente && (
                              <span className="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 font-sans font-bold text-[10px]">
                                LIQ. v{liqVigente.version}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          S/ {Number(tot.neto_boleta ?? 0).toFixed(2)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono whitespace-nowrap ${
                            Math.abs(diffNeto) > 0.01
                              ? "text-amber-700 font-bold"
                              : Math.abs(diffNeto) === 0.01
                                ? "text-slate-500"
                                : "text-emerald-600"
                          }`}
                        >
                          {diffNeto === 0 ? "0.00" : diffNeto.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          {sinVinculoCritico ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-600 text-white shadow-xs">
                              <AlertOctagon className="w-3 h-3" />
                              {f.estado_vinculacion === "FECHA_INCOMPATIBLE"
                                ? "FECHA INCOMP."
                                : f.estado_vinculacion === "AMBIGUO"
                                  ? "DOC. AMBIGUO"
                                  : f.estado_vinculacion === "DUPLICADO_EXCEL"
                                    ? "DUP. EXCEL"
                                    : "SIN VÍNCULO"}
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                f.estado === "LISTO"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : f.estado === "GENERADO"
                                    ? "bg-blue-100 text-blue-800"
                                    : f.estado === "CESE_LIQUIDACION"
                                      ? "bg-purple-100 text-purple-800"
                                      : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {f.estado === "CESE_LIQUIDACION" ? "CESE / LIQ." : f.estado}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 max-w-xs">
                          {motivos.length > 0 ? (
                            <div
                              className={`text-[11px] truncate ${
                                sinVinculoCritico
                                  ? "text-red-800 font-semibold"
                                  : "text-amber-800"
                              }`}
                              title={motivos.map((m: any) => m.mensaje).join(" | ")}
                            >
                              <span className="font-bold">({motivos.length})</span> {motivos[0].mensaje}
                            </div>
                          ) : f.advertencias_calculo?.length > 0 ? (
                            <div className="text-[11px] text-slate-500 truncate" title={f.advertencias_calculo.join(" | ")}>
                              {f.advertencias_calculo[0]}
                            </div>
                          ) : (
                            <span className="text-[11px] text-emerald-600">Sin observaciones</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDrawerFila(f)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                                sinVinculoCritico
                                  ? "bg-red-600 hover:bg-red-700 text-white shadow-xs"
                                  : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                              }`}
                            >
                              {sinVinculoCritico ? "Vincular" : "Revisar"}
                            </button>
                            {esPosibleOCese && !sinVinculoCritico && (
                              <button
                                type="button"
                                title={
                                  liqVigente
                                    ? "Ver o recalcular liquidación"
                                    : "Calcular Liquidación de Beneficios Sociales"
                                }
                                onClick={() => setLiqModalFila(f)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-purple-100 hover:bg-purple-200 text-purple-800"
                              >
                                <Calculator className="w-3 h-3" />
                                Liq.
                              </button>
                            )}
                            {liqVigente && (
                              <button
                                type="button"
                                title="Descargar PDF Liquidación de Beneficios Sociales"
                                onClick={() => handleDescargarPdfLiquidacion(liqVigente)}
                                className="p-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Vista previa PDF R08"
                              onClick={() => handleOpenPreview(f)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-700"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {f.estado === "GENERADO" && (
                              <button
                                type="button"
                                title="Descargar PDF (PLAME)"
                                onClick={() => handleDescargarIndividual(f)}
                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {f.estado === "LISTO" && canOperate && (
                              <button
                                type="button"
                                title="Emitir boleta individual"
                                onClick={async () => {
                                  const res = await emitirUnaFila(f);
                                  if (res && periodoRow) {
                                    const reloaded = await cargarFilasYEmisionesPeriodo(periodoRow.id);
                                    setFilas(reloaded.filas);
                                    setEmisiones(reloaded.emisiones);
                                    setStatusMessage(`Boleta emitida: ${res.nombre_archivo_plame}`);
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Drawer de revisión individual */}
      {drawerFila && vinculacionesMap.get(drawerFila.fila_excel) && (
        <RevisionFilaDrawer
          open={Boolean(drawerFila)}
          onClose={() => setDrawerFila(null)}
          filaDb={drawerFila}
          variante={varianteActual}
          periodo={{ anio, mes }}
          vinculacion={vinculacionesMap.get(drawerFila.fila_excel)!}
          empresas={empresas}
          empresasIncluidas={empresasIncluidas}
          vinculos={vinculos}
          vinculosOcupadosPorOtraFila={
            new Map(
              Array.from(vinculosOcupadosPorFila.entries())
                .filter(([, info]) => info.fila_id !== drawerFila.id)
                .map(([vid, info]) => [
                  vid,
                  { fila_excel: info.fila_excel, nombre_excel: info.nombre_excel },
                ])
            )
          }
          parametros={parametrosActuales}
          conceptosEmpresa={conceptosEmpresa}
          segurosEmpresa={
            drawerFila.empresa_interna_id
              ? segurosMap.get(drawerFila.empresa_interna_id) ?? null
              : null
          }
          canOperate={canOperate}
          onSaveDecisiones={handleSaveDecisionesFila}
          onOpenPreview={(f, decs) => handleOpenPreview(f, decs)}
          onOpenLiquidacion={(f) => {
            setDrawerFila(null);
            setLiqModalFila(f);
          }}
          onReemitirVersion={async (f, motivo, decsActualizadas) => {
            if (!periodoRow) return;
            const res = await emitirUnaFila(f, motivo, decsActualizadas);
            if (res) {
              const reloaded = await cargarFilasYEmisionesPeriodo(periodoRow.id);
              setFilas(reloaded.filas);
              setEmisiones(reloaded.emisiones);
              setStatusMessage(
                `Nueva versión autorizada emitida (v${res.version}): ${res.nombre_archivo_plame}`
              );
            }
          }}
        />
      )}

      {/* Modal Liquidación de Beneficios Sociales */}
      {liqModalFila &&
        periodoRow &&
        vinculacionesMap.get(liqModalFila.fila_excel)?.empresa &&
        vinculacionesMap.get(liqModalFila.fila_excel)?.vinculo && (
          <LiquidacionModal
            open={Boolean(liqModalFila)}
            onClose={() => setLiqModalFila(null)}
            filaDb={liqModalFila}
            periodo={{ anio, mes }}
            periodoId={periodoRow.id}
            empresa={vinculacionesMap.get(liqModalFila.fila_excel)!.empresa!}
            vinculo={vinculacionesMap.get(liqModalFila.fila_excel)!.vinculo!}
            tasasPension={tasasPension}
            firmas={firmas}
            liquidacionExistente={liquidacionVigentePorFila.get(liqModalFila.id) || null}
            canOperate={canOperate}
            usuarioId={user?.id}
            onAprobada={async (liqRow, integracion) => {
              const nuevasDecs: DecisionesUsuarioFila = {
                ...(liqModalFila.decisiones_json || {}),
                cese_confirmado: true,
                fecha_cese_confirmada: integracion.fecha_cese,
                liquidacion_aprobada: liqRow.integrada_en_r08 ? integracion : null,
              };
              await handleSaveDecisionesFila(
                liqModalFila,
                nuevasDecs,
                `Liquidación v${liqRow.version} aprobada e integrada a R08 (S/ ${liqRow.resultado_json.total_a_pagar.toFixed(2)})`,
                false
              );
              const updatedLiqs = await cargarLiquidacionesPeriodo(periodoRow.id);
              setLiquidaciones(updatedLiqs);
              setStatusMessage(
                `Liquidación v${liqRow.version} aprobada (${liqRow.nombre_archivo_pdf}). Boleta R08 actualizada en situación BAJA.`
              );
            }}
          />
        )}

      {/* Modal Exportación TXT PDT PLAME */}
      <ExportarPlameModal
        open={plameModalOpen}
        onClose={() => setPlameModalOpen(false)}
        anio={anio}
        mes={mes}
        snapshotsEmitidas={plameSnapshots.emitidas}
        snapshotsListasYEmitidas={plameSnapshots.listasYEmitidas}
        snapshotsSeleccionadas={plameSnapshots.seleccionadas}
        totalPendientesExcluidas={plameSnapshots.pendientesExcluidas}
      />

      {/* Modal Vista Previa PDF */}
      <PdfPreviewModal
        open={previewState.open}
        onClose={() => setPreviewState((p) => ({ ...p, open: false }))}
        snapshotActual={previewState.snapshot}
        versionesHistoricas={previewState.versiones}
        firmaImg={previewState.firmaImg}
        esBorrador={previewState.esBorrador}
      />
    </div>
  );
}
