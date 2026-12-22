import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  aprobarLiquidacionVersionada,
  cargarHistorialParaLiquidacion,
  cargarLogoEmpresaComoDataUrl,
  descargarFirmaComoDataUrl,
  resolverFirmaVigenteEmpresa,
  type BoletaFilaDbRow,
  type BoletaLiquidacionDbRow,
  type FirmaVigenciaRow,
} from "../../utils/boletas/boletasService";
import { diasEnMes, formatIsoDate } from "../../utils/boletas/constants";
import {
  calcularLiquidacion,
  construirIntegracionR08DesdeLiquidacion,
  resolverTasaPensionVigente,
} from "../../utils/boletas/liquidacionCalculator";
import {
  construirNombreArchivoLiquidacion,
  generarPdfLiquidacion,
} from "../../utils/boletas/liquidacionPdfGenerator";
import type { FirmaImagenCargada } from "../../utils/boletas/pdfGenerator";
import type {
  AjusteManualLiquidacion,
  EmpresaMaestro,
  InputsLiquidacion,
  LiquidacionIntegradaR08,
  PeriodoSeleccionado,
  SnapshotLiquidacionPDF,
  TasaPensionVigencia,
  VinculoMaestro,
} from "../../utils/boletas/types";

interface Props {
  open: boolean;
  onClose: () => void;
  filaDb: BoletaFilaDbRow;
  periodo: PeriodoSeleccionado;
  periodoId: number;
  empresa: EmpresaMaestro;
  vinculo: VinculoMaestro;
  tasasPension: TasaPensionVigencia[];
  firmas: FirmaVigenciaRow[];
  liquidacionExistente?: BoletaLiquidacionDbRow | null;
  canOperate: boolean;
  usuarioId?: number | null;
  onAprobada: (
    liqRow: BoletaLiquidacionDbRow,
    integracion: LiquidacionIntegradaR08
  ) => Promise<void>;
}

const TASAS_FALLBACK: TasaPensionVigencia[] = [
  { codigo_regimen: "ONP", nombre_mostrar: "ONP (DL 19990)", tipo: "ONP", tasa_aporte: 0.13, tasa_comision: 0, tasa_prima: 0, tasa_total: 0.13, vigente_desde: "2026-01-01" },
  { codigo_regimen: "INTM", nombre_mostrar: "INTEGRA (Mixta)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0, tasa_prima: 0.0137, tasa_total: 0.1137, vigente_desde: "2026-01-01" },
  { codigo_regimen: "PRIM", nombre_mostrar: "PRIMA (Mixta)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0, tasa_prima: 0.0137, tasa_total: 0.1137, vigente_desde: "2026-01-01" },
  { codigo_regimen: "PROM", nombre_mostrar: "PROFUTURO (Mixta)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0, tasa_prima: 0.0137, tasa_total: 0.1137, vigente_desde: "2026-01-01" },
  { codigo_regimen: "HABM", nombre_mostrar: "HABITAT (Mixta)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0, tasa_prima: 0.0137, tasa_total: 0.1137, vigente_desde: "2026-01-01" },
  { codigo_regimen: "INTF", nombre_mostrar: "INTEGRA (Flujo)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0.0155, tasa_prima: 0.0137, tasa_total: 0.1292, vigente_desde: "2026-01-01" },
  { codigo_regimen: "PRIF", nombre_mostrar: "PRIMA (Flujo)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0.016, tasa_prima: 0.0137, tasa_total: 0.1297, vigente_desde: "2026-01-01" },
  { codigo_regimen: "PROF", nombre_mostrar: "PROFUTURO (Flujo)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0.0169, tasa_prima: 0.0137, tasa_total: 0.1306, vigente_desde: "2026-01-01" },
  { codigo_regimen: "HABF", nombre_mostrar: "HABITAT (Flujo)", tipo: "AFP", tasa_aporte: 0.1, tasa_comision: 0.0147, tasa_prima: 0.0137, tasa_total: 0.1284, vigente_desde: "2026-01-01" },
  { codigo_regimen: "-", nombre_mostrar: "SIN RÉGIMEN", tipo: "NINGUNO", tasa_aporte: 0, tasa_comision: 0, tasa_prima: 0, tasa_total: 0, vigente_desde: "2026-01-01" },
];

export function LiquidacionModal({
  open,
  onClose,
  filaDb,
  periodo,
  periodoId,
  empresa,
  vinculo,
  tasasPension,
  firmas,
  liquidacionExistente,
  canOperate,
  usuarioId,
  onAprobada,
}: Props) {
  const raw = filaDb.datos_excel_compact;
  const finMesDefault = formatIsoDate(
    periodo.anio,
    periodo.mes,
    diasEnMes(periodo.anio, periodo.mes)
  );
  const listaTasas = tasasPension.length > 0 ? tasasPension : TASAS_FALLBACK;

  // Deduplicar tasas más recientes por código para el periodo
  const tasasDisponibles = useMemo(() => {
    const map = new Map<string, TasaPensionVigencia>();
    for (const t of listaTasas) {
      if (t.vigente_desde <= finMesDefault && (!t.vigente_hasta || t.vigente_hasta >= finMesDefault)) {
        const prev = map.get(t.codigo_regimen);
        if (!prev || t.vigente_desde > prev.vigente_desde) {
          map.set(t.codigo_regimen, t);
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.codigo_regimen.localeCompare(b.codigo_regimen));
  }, [listaTasas, finMesDefault]);

  const [loadingInit, setLoadingInit] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPdfPreview, setShowPdfPreview] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [firmaImg, setFirmaImg] = useState<FirmaImagenCargada | null>(null);
  const [logoImg, setLogoImg] = useState<FirmaImagenCargada | null>(null);

  const [inputs, setInputs] = useState<InputsLiquidacion>(() => {
    if (liquidacionExistente?.inputs_json) {
      return JSON.parse(JSON.stringify(liquidacionExistente.inputs_json));
    }
    const codigoAl = (raw.AL_afp_codigo || "").trim().toUpperCase();
    const fallbackCod =
      codigoAl ||
      (vinculo.persona.sistema_pension_tipo === "ONP"
        ? "ONP"
        : vinculo.persona.sistema_pension_tipo === "NINGUNO"
          ? "-"
          : "INTM");
    const tasa =
      resolverTasaPensionVigente(fallbackCod, finMesDefault, listaTasas) ||
      tasasDisponibles[0];
    const esEspecial = (vinculo.dias_vacaciones_anual || 30) <= 15;
    const fechaCeseDef =
      filaDb.decisiones_json?.fecha_cese_confirmada ||
      vinculo.fecha_cese ||
      finMesDefault;

    return {
      fecha_inicio: vinculo.fecha_ingreso || raw.fecha_ingreso_raw || finMesDefault,
      fecha_cese: fechaCeseDef,
      regimen_tipo: esEspecial ? "ESPECIAL" : "GENERAL",
      motivo_cese: raw.observaciones || "Cese laboral",
      sueldo_basico: Number(raw.X_sueldo_ref || vinculo.sueldo_basico || 0),
      asignacion_familiar: Number(raw.AA_asig_familiar || 0),
      ultima_gratificacion_percibida: 0,
      meses_variables: [],
      faltas_total_vinculo: 0,
      faltas_semestre_cts: 0,
      dias_vacaciones_anios_anteriores: 0,
      faltas_periodo_vacaciones: 0,
      meses_grati_completos_override: null,
      intereses_cts: 0,
      ajustes: [],
      codigo_tasa_pension: tasa?.codigo_regimen || fallbackCod,
      tasa_pension_nombre: (tasa?.nombre_mostrar || fallbackCod).split(" ")[0],
      tasa_pension_tipo: tasa?.tipo || vinculo.persona.sistema_pension_tipo,
      tasa_aporte: tasa?.tasa_aporte ?? 0,
      tasa_comision: tasa?.tasa_comision ?? 0,
      tasa_prima: tasa?.tasa_prima ?? 0,
      tasa_total: tasa?.tasa_total ?? 0,
      integrar_en_r08: true,
    };
  });

  // Precargar historial de 6 meses, vacaciones pendientes, logo de empresa y firma privada
  useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      setLoadingInit(true);
      try {
        const firmaVig = resolverFirmaVigenteEmpresa(empresa.id, periodo, firmas);
        const [hist, firmaLoaded, logoLoaded] = await Promise.all([
          !liquidacionExistente
            ? cargarHistorialParaLiquidacion({
                vinculoId: vinculo.id,
                fechaInicio: inputs.fecha_inicio,
                fechaCese: inputs.fecha_cese,
                anioCese: periodo.anio,
                mesCese: periodo.mes,
                diasVacacionesAnual: vinculo.dias_vacaciones_anual || 30,
              })
            : Promise.resolve(null),
          firmaVig?.storage_path
            ? descargarFirmaComoDataUrl(firmaVig.storage_path).catch(() => null)
            : Promise.resolve(null),
          cargarLogoEmpresaComoDataUrl(empresa.logo_url, empresa.ruc),
        ]);

        if (!active) return;
        setFirmaImg(firmaLoaded);
        setLogoImg(logoLoaded);

        if (hist) {
          setInputs((prev) => ({
            ...prev,
            meses_variables: hist.mesesVariables,
            faltas_total_vinculo: hist.faltasTotalVinculo,
            faltas_semestre_cts: hist.faltasTotalVinculo,
            faltas_periodo_vacaciones: hist.faltasTotalVinculo,
            dias_vacaciones_anios_anteriores: hist.diasVacacionesAniosAnteriores,
          }));
        }
      } catch (e: any) {
        if (active) setError(e.message || "Error cargando historial del trabajador.");
      } finally {
        if (active) setLoadingInit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  const resultado = useMemo(() => calcularLiquidacion(inputs), [inputs]);

  const construirSnapshotActual = (versionNum: number): SnapshotLiquidacionPDF => {
    const firmaVig = resolverFirmaVigenteEmpresa(empresa.id, periodo, firmas);
    const nombreArchivo = construirNombreArchivoLiquidacion({
      ruc: empresa.ruc,
      fechaCese: inputs.fecha_cese,
      documento: vinculo.persona.numero_documento,
      version: versionNum,
      esVigente: true,
    });
    return {
      template_version: "LIQ-v1",
      version: versionNum,
      aprobado_en_iso: new Date().toISOString(),
      empresa: {
        id: empresa.id,
        ruc: empresa.ruc,
        razon_social: empresa.razon_social,
        logo_url: empresa.logo_url ?? null,
      },
      firma: {
        vigencia_id: firmaVig?.id ?? null,
        storage_path: firmaVig?.storage_path ?? null,
        firmante_nombre: firmaVig?.firmante_nombre ?? null,
        firmante_cargo: firmaVig?.firmante_cargo ?? "GERENTE",
      },
      trabajador: {
        persona_id: vinculo.persona_id,
        vinculo_laboral_id: vinculo.id,
        apellidos_y_nombres: `${vinculo.persona.apellidos} ${vinculo.persona.nombres}`.trim(),
        documento: vinculo.persona.numero_documento,
        ocupacion: vinculo.cargo_nombre || raw.cargo || "OPERARIO",
        fecha_inicio: inputs.fecha_inicio,
        fecha_cese: inputs.fecha_cese,
        regimen_label: inputs.regimen_tipo,
      },
      inputs,
      resultado,
      nombre_archivo_pdf: nombreArchivo,
    };
  };

  // Actualizar vista previa PDF al vuelo cuando showPdfPreview está activo
  useEffect(() => {
    if (!open || !showPdfPreview) {
      setPdfBlobUrl(null);
      return;
    }
    const snap = construirSnapshotActual((liquidacionExistente?.version || 0) + 1);
    const pdf = generarPdfLiquidacion(snap, firmaImg, logoImg);
    const url = URL.createObjectURL(pdf.output("blob"));
    setPdfBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, showPdfPreview, inputs, resultado, firmaImg, logoImg]);

  if (!open) return null;

  const handleCambiarTasa = (codigo: string) => {
    const t = tasasDisponibles.find((x) => x.codigo_regimen === codigo);
    if (!t) return;
    setInputs((prev) => ({
      ...prev,
      codigo_tasa_pension: t.codigo_regimen,
      tasa_pension_nombre: t.nombre_mostrar.split(" ")[0],
      tasa_pension_tipo: t.tipo,
      tasa_aporte: t.tasa_aporte,
      tasa_comision: t.tasa_comision,
      tasa_prima: t.tasa_prima,
      tasa_total: t.tasa_total,
    }));
  };

  const handleAgregarAjuste = () => {
    const nuevo: AjusteManualLiquidacion = {
      descripcion: "Descuento saldo planilla / adelanto",
      tipo: "DESCUENTO",
      monto: 0,
    };
    setInputs((prev) => ({ ...prev, ajustes: [...prev.ajustes, nuevo] }));
  };

  const handleDescargarPdf = () => {
    const snap =
      liquidacionExistente?.snapshot_liquidacion && !canOperate
        ? liquidacionExistente.snapshot_liquidacion
        : construirSnapshotActual(liquidacionExistente?.version || 1);
    const pdf = generarPdfLiquidacion(snap, firmaImg, logoImg);
    pdf.save(snap.nombre_archivo_pdf);
  };

  const handleAprobar = async () => {
    if (!inputs.fecha_inicio || !inputs.fecha_cese || inputs.fecha_cese < inputs.fecha_inicio) {
      setError("Verifique que la fecha de cese sea mayor o igual a la fecha de inicio.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const nuevaVersion = (liquidacionExistente?.version || 0) + 1;
      const snap = construirSnapshotActual(nuevaVersion);
      const liqRow = await aprobarLiquidacionVersionada({
        periodoId,
        boletaFilaId: filaDb.id,
        empresaId: empresa.id,
        personaId: vinculo.persona_id,
        vinculoId: vinculo.id,
        nuevaVersion,
        inputs,
        resultado,
        snapshot: snap,
        firmaVigenciaId: snap.firma.vigencia_id,
        usuarioId,
      });

      const integracion = construirIntegracionR08DesdeLiquidacion({
        liquidacionId: liqRow.id,
        version: nuevaVersion,
        inputs,
        resultado,
      });

      await onAprobada(liqRow, integracion);
      onClose();
    } catch (e: any) {
      setError(
        e.message ||
          "Error al guardar la liquidación. Verifique haber ejecutado la migración 202612220001_modulo_liquidaciones_r08.sql en Supabase."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-purple-500/20 text-purple-300">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold flex items-center gap-2">
                Liquidación de Beneficios Sociales · {vinculo.persona.apellidos}{" "}
                {vinculo.persona.nombres}
                {liquidacionExistente && (
                  <span className="px-2 py-0.5 text-[10px] rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                    Aprobada v{liquidacionExistente.version}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-300 font-mono">
                {empresa.razon_social} (RUC {empresa.ruc}) · Doc {vinculo.persona.numero_documento} ·{" "}
                {vinculo.cargo_nombre || raw.cargo || "SIN CARGO"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPdfPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
            >
              <Eye className="w-3.5 h-3.5" />
              {showPdfPreview ? "Volver al formulario" : "Vista Previa PDF"}
            </button>
            <button
              type="button"
              onClick={handleDescargarPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Download className="w-3.5 h-3.5" /> Descargar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {loadingInit ? (
          <div className="flex-1 flex items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-purple-600" />
            Cargando historial de últimos 6 meses, vacaciones pendientes y tasas vigentes...
          </div>
        ) : showPdfPreview ? (
          <div className="flex-1 bg-slate-200 p-3">
            {pdfBlobUrl ? (
              <iframe
                title="Vista Previa PDF Liquidación"
                src={pdfBlobUrl}
                className="w-full h-full rounded-xl border border-slate-300 bg-white"
              />
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-sm">
                Generando PDF de liquidación...
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Columna izquierda: Entradas editables */}
            <div className="lg:col-span-7 space-y-5">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
                </div>
              )}

              {/* 1. Fechas, régimen y faltas */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 uppercase">
                  1. Periodo Computable y Faltas (Base Comercial 30 días/mes)
                </h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Fecha Inicio</label>
                    <input
                      type="date"
                      disabled={!canOperate}
                      value={inputs.fecha_inicio}
                      onChange={(e) => setInputs({ ...inputs, fecha_inicio: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Fecha Cese</label>
                    <input
                      type="date"
                      disabled={!canOperate}
                      value={inputs.fecha_cese}
                      onChange={(e) => setInputs({ ...inputs, fecha_cese: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Régimen Laboral</label>
                    <select
                      disabled={!canOperate}
                      value={inputs.regimen_tipo}
                      onChange={(e) =>
                        setInputs({ ...inputs, regimen_tipo: e.target.value as any })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="GENERAL">General (30 d/año · ÷12 / ÷6)</option>
                      <option value="ESPECIAL">Especial / Pequeña Emp. (15 d/año · ÷24 / ÷12)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Faltas totales vínculo (días)
                    </label>
                    <input
                      type="number"
                      min="0"
                      disabled={!canOperate}
                      value={inputs.faltas_total_vinculo}
                      onChange={(e) => {
                        const v = Number(e.target.value || 0);
                        setInputs({
                          ...inputs,
                          faltas_total_vinculo: v,
                          faltas_semestre_cts: v,
                          faltas_periodo_vacaciones: v,
                        });
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Faltas semestre CTS
                    </label>
                    <input
                      type="number"
                      min="0"
                      disabled={!canOperate}
                      value={inputs.faltas_semestre_cts}
                      onChange={(e) =>
                        setInputs({ ...inputs, faltas_semestre_cts: Number(e.target.value || 0) })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Faltas periodo vacacional
                    </label>
                    <input
                      type="number"
                      min="0"
                      disabled={!canOperate}
                      value={inputs.faltas_periodo_vacaciones}
                      onChange={(e) =>
                        setInputs({
                          ...inputs,
                          faltas_periodo_vacaciones: Number(e.target.value || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-3 py-2 flex flex-wrap gap-4">
                  <span>Total comercial: <strong className="font-mono">{resultado.total_dias_comerciales} días</strong></span>
                  <span>Efectivos: <strong className="font-mono text-slate-900">{resultado.dias_efectivos_laborados} días</strong></span>
                  <span>
                    Tiempo computable:{" "}
                    <strong>
                      {resultado.tiempo_computable.anios}a {resultado.tiempo_computable.meses}m{" "}
                      {resultado.tiempo_computable.dias}d
                    </strong>
                  </span>
                </div>
              </div>

              {/* 2. Remuneración Computable + Grilla 6 meses HE/Nocturnidad */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 uppercase">
                  2. Remuneración Computable (últimos 6 meses para HE y Nocturnidad)
                </h4>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Sueldo Básico (S/)</label>
                    <input
                      type="number"
                      step="0.01"
                      disabled={!canOperate}
                      value={inputs.sueldo_basico}
                      onChange={(e) =>
                        setInputs({ ...inputs, sueldo_basico: Number(e.target.value || 0) })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">Asig. Familiar (S/)</label>
                    <input
                      type="number"
                      step="0.01"
                      disabled={!canOperate}
                      value={inputs.asignacion_familiar}
                      onChange={(e) =>
                        setInputs({ ...inputs, asignacion_familiar: Number(e.target.value || 0) })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Última Grati percibida (solo 1/6 CTS)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      disabled={!canOperate}
                      value={inputs.ultima_gratificacion_percibida}
                      onChange={(e) =>
                        setInputs({
                          ...inputs,
                          ultima_gratificacion_percibida: Number(e.target.value || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>

                {/* Tabla editable de 6 meses */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 text-left">Mes</th>
                        <th className="px-3 py-2 text-center">Origen</th>
                        <th className="px-3 py-2 text-right">Horas Extras (S/)</th>
                        <th className="px-3 py-2 text-right">Nocturnidad (S/)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inputs.meses_variables.map((mv, idx) => (
                        <tr key={mv.etiqueta}>
                          <td className="px-3 py-1.5 font-mono font-semibold text-slate-700">
                            {mv.etiqueta}
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                mv.origen === "PLANILLA"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {mv.origen}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={!canOperate}
                              value={mv.horas_extras}
                              onChange={(e) => {
                                const copy = [...inputs.meses_variables];
                                copy[idx] = {
                                  ...mv,
                                  horas_extras: Number(e.target.value || 0),
                                  origen: "MANUAL",
                                };
                                setInputs({ ...inputs, meses_variables: copy });
                              }}
                              className="w-24 text-right px-2 py-1 border border-slate-200 rounded font-mono"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={!canOperate}
                              value={mv.nocturnidad}
                              onChange={(e) => {
                                const copy = [...inputs.meses_variables];
                                copy[idx] = {
                                  ...mv,
                                  nocturnidad: Number(e.target.value || 0),
                                  origen: "MANUAL",
                                };
                                setInputs({ ...inputs, meses_variables: copy });
                              }}
                              className="w-24 text-right px-2 py-1 border border-slate-200 rounded font-mono"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px]">
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      resultado.meses_con_he >= 3
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    HE: {resultado.meses_con_he}/6 meses → Promedio S/ {resultado.promedio_he.toFixed(2)}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      resultado.meses_con_nocturnidad >= 3
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    Nocturnidad: {resultado.meses_con_nocturnidad}/6 meses → Promedio S/{" "}
                    {resultado.promedio_nocturnidad.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* 3. Vacaciones anteriores, Tasa AFP/ONP y Gratificación */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 uppercase">
                  3. Parámetros de Vacaciones, AFP/ONP, CTS y Gratificación
                </h4>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Vac. años anteriores (días)
                    </label>
                    <input
                      type="number"
                      min="0"
                      disabled={!canOperate}
                      value={inputs.dias_vacaciones_anios_anteriores}
                      onChange={(e) =>
                        setInputs({
                          ...inputs,
                          dias_vacaciones_anios_anteriores: Number(e.target.value || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Tasa AFP / ONP (Vacaciones)
                    </label>
                    <select
                      disabled={!canOperate}
                      value={inputs.codigo_tasa_pension}
                      onChange={(e) => handleCambiarTasa(e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
                    >
                      {tasasDisponibles.map((t) => (
                        <option key={t.codigo_regimen} value={t.codigo_regimen}>
                          {t.codigo_regimen} ({(t.tasa_total * 100).toFixed(2)}%)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Intereses CTS (S/)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!canOperate}
                      value={inputs.intereses_cts}
                      onChange={(e) =>
                        setInputs({ ...inputs, intereses_cts: Number(e.target.value || 0) })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Meses Grati (auto: {resultado.gratificacion.meses_completos})
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="6"
                      disabled={!canOperate}
                      placeholder="Auto"
                      value={inputs.meses_grati_completos_override ?? ""}
                      onChange={(e) =>
                        setInputs({
                          ...inputs,
                          meses_grati_completos_override:
                            e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Otros ajustes (ingresos / descuentos de liquidación) */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-800 uppercase">
                    4. Otros Ingresos / Descuentos de Liquidación (Opcional)
                  </h4>
                  {canOperate && (
                    <button
                      type="button"
                      onClick={handleAgregarAjuste}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar ajuste
                    </button>
                  )}
                </div>
                {inputs.ajustes.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Sin ajustes adicionales (ej. saldo de planilla, préstamos o adelantos por descontar en liquidación).
                  </p>
                ) : (
                  inputs.ajustes.map((aj, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs">
                      <select
                        disabled={!canOperate}
                        value={aj.tipo}
                        onChange={(e) => {
                          const copy = [...inputs.ajustes];
                          copy[idx] = { ...aj, tipo: e.target.value as any };
                          setInputs({ ...inputs, ajustes: copy });
                        }}
                        className="px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="DESCUENTO">(-) Descuento</option>
                        <option value="INGRESO">(+) Ingreso</option>
                      </select>
                      <input
                        type="text"
                        disabled={!canOperate}
                        value={aj.descripcion}
                        onChange={(e) => {
                          const copy = [...inputs.ajustes];
                          copy[idx] = { ...aj, descripcion: e.target.value };
                          setInputs({ ...inputs, ajustes: copy });
                        }}
                        className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!canOperate}
                        value={aj.monto}
                        onChange={(e) => {
                          const copy = [...inputs.ajustes];
                          copy[idx] = { ...aj, monto: Number(e.target.value || 0) };
                          setInputs({ ...inputs, ajustes: copy });
                        }}
                        className="w-24 text-right px-2 py-1.5 border border-slate-200 rounded-lg font-mono"
                      />
                      {canOperate && (
                        <button
                          type="button"
                          onClick={() =>
                            setInputs({
                              ...inputs,
                              ajustes: inputs.ajustes.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Columna derecha: Resumen en vivo + Impacto R08 */}
            <div className="lg:col-span-5 space-y-4">
              {!resultado.aplica_beneficios && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Menos de 1 mes efectivo ({resultado.dias_efectivos_laborados} días)</div>
                    <div className="mt-0.5">{resultado.motivo_no_aplica}</div>
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="px-4 py-3 bg-slate-900 text-white text-xs font-bold flex items-center justify-between">
                  <span>RESUMEN EN VIVO DE LIQUIDACIÓN</span>
                  <span className="font-mono text-purple-300">{inputs.regimen_tipo}</span>
                </div>

                <div className="p-4 space-y-3 text-xs">
                  <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <div>
                      <div className="text-[10px] text-slate-500 font-semibold">RC CTS</div>
                      <div className="font-mono font-bold text-slate-900">
                        S/ {resultado.rem_computable_cts.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 font-semibold">RC VACACIONES</div>
                      <div className="font-mono font-bold text-slate-900">
                        S/ {resultado.rem_computable_vacaciones.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 font-semibold">RC GRATIF.</div>
                      <div className="font-mono font-bold text-slate-900">
                        S/ {resultado.rem_computable_gratificacion.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* 1° CTS */}
                  <div className="p-3 rounded-xl border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-800 flex justify-between">
                      <span>1° CTS Trunca (0904)</span>
                      <span className="font-mono text-slate-900">S/ {resultado.cts.neto.toFixed(2)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {resultado.cts.periodo_desde} → {resultado.cts.periodo_hasta} ({resultado.cts.meses}m {resultado.cts.dias}d)
                    </div>
                  </div>

                  {/* 2° Vacaciones */}
                  <div className="p-3 rounded-xl border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-800 flex justify-between">
                      <span>2° Vacaciones Truncas (0114)</span>
                      <span className="font-mono text-slate-900">S/ {resultado.vacaciones.neto.toFixed(2)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex justify-between">
                      <span>
                        {resultado.vacaciones.anios}a {resultado.vacaciones.meses}m {resultado.vacaciones.dias}d · Bruto: S/{" "}
                        {resultado.vacaciones.base_imponible.toFixed(2)}
                      </span>
                      <span className="text-rose-600 font-mono">
                        -{inputs.codigo_tasa_pension}: S/ {resultado.vacaciones.descuento_total.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* 3° Gratificación */}
                  <div className="p-3 rounded-xl border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-800 flex justify-between">
                      <span>3° Gratificación Trunca (0407 + 0313)</span>
                      <span className="font-mono text-slate-900">S/ {resultado.gratificacion.neto.toFixed(2)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex justify-between">
                      <span>{resultado.gratificacion.meses_completos} mes(es) completo(s)</span>
                      <span className="font-mono">
                        Grati {resultado.gratificacion.base_gratificacion.toFixed(2)} + 9%{" "}
                        {resultado.gratificacion.bonificacion_extraordinaria.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Total a pagar */}
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-emerald-950 text-sm">TOTAL A PAGAR</span>
                      <span className="font-mono font-extrabold text-emerald-900 text-lg">
                        S/ {resultado.total_a_pagar.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[10px] font-bold text-emerald-800 uppercase">
                      {resultado.total_en_letras}
                    </div>
                  </div>
                </div>
              </div>

              {/* Impacto en Boleta R08 */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2 text-xs">
                <div className="font-bold text-blue-950 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  Integración automática en Boleta R08 ({String(periodo.mes).padStart(2, "0")}/{periodo.anio})
                </div>
                <label className="inline-flex items-center gap-2 font-semibold text-blue-900 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canOperate}
                    checked={inputs.integrar_en_r08}
                    onChange={(e) => setInputs({ ...inputs, integrar_en_r08: e.target.checked })}
                  />
                  Inyectar liquidación y habilitar Boleta R08 en situación BAJA
                </label>
                <p className="text-[11px] text-blue-800">
                  Al aprobar, la boleta del mes cortará sus días en <strong>{inputs.fecha_cese}</strong> (corrigiendo los 30 días), cambiará a situación <strong>BAJA</strong>, sumará <code>0114</code>, <code>0313</code>, <code>0407</code>, <code>0904</code>, sumará el descuento {inputs.codigo_tasa_pension} de <code>0114</code> e incluirá <code>0114</code> en EsSalud (<code>0804</code>).
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 font-mono">
            PDF generado al vuelo (0 bytes en Storage) · Logo: {empresa.razon_social}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-white"
            >
              Cancelar
            </button>
            {canOperate && (
              <button
                type="button"
                disabled={saving || loadingInit}
                onClick={handleAprobar}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white shadow-xs disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Aprobando...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar e Integrar a Boleta R08
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
