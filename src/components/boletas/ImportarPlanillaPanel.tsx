import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  RefreshCw,
  Upload,
} from "lucide-react";
import { calcularFilaR08 } from "../../utils/boletas/calculator";
import { hashStringSimple } from "../../utils/boletas/constants";
import { parsearBufferPlanilla } from "../../utils/boletas/excelParser";
import { vincularFilasConMaestros } from "../../utils/boletas/matcher";
import {
  compararReimportacionFila,
  construirClaveUnicaFila,
} from "../../utils/boletas/reimportDiff";
import {
  registrarImportacionYFilas,
  type BoletaFilaDbRow,
  type PeriodoBoletaRow,
} from "../../utils/boletas/boletasService";
import type {
  ConceptoEmpresaConfig,
  EmpresaMaestro,
  ParametrosPeriodoConfig,
  ResultadoParseoExcel,
  SegurosEmpresaPeriodo,
  VinculoMaestro,
} from "../../utils/boletas/types";

interface Props {
  periodoRow: PeriodoBoletaRow;
  empresas: EmpresaMaestro[];
  empresasIncluidas: number[];
  vinculos: VinculoMaestro[];
  parametros: ParametrosPeriodoConfig;
  conceptosEmpresa: ConceptoEmpresaConfig[];
  segurosMap: Map<number, SegurosEmpresaPeriodo>;
  filasExistentes: BoletaFilaDbRow[];
  canOperate: boolean;
  usuarioId?: number | null;
  onImportSuccess: () => Promise<void>;
}

interface PreviewResumen {
  nombreArchivo: string;
  archivoHash: string;
  parseado: ResultadoParseoExcel;
  filasPreparadas: Array<Record<string, any>>;
  stats: {
    total: number;
    listas: number;
    pendientes: number;
    sinVinculo: number;
    ceses: number;
    generadasConservadas: number;
    reconfirmar: number;
    nuevas: number;
    huerfanasPorLimpiar: number;
  };
}

export function ImportarPlanillaPanel({
  periodoRow,
  empresas,
  empresasIncluidas,
  vinculos,
  parametros,
  conceptosEmpresa,
  segurosMap,
  filasExistentes,
  canOperate,
  usuarioId,
  onImportSuccess,
}: Props) {
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResumen | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setError(null);
    setPreview(null);

    try {
      const buffer = await file.arrayBuffer();
      const uint8 = new Uint8Array(buffer);
      const parseado = parsearBufferPlanilla(
        uint8,
        { anio: periodoRow.anio, mes: periodoRow.mes },
        file.name
      );

      if (!parseado.ok) {
        setError(parseado.error_fatal || "Error estructural al leer la plantilla Excel.");
        return;
      }

      // Hash rápido del contenido
      const sampleStr = `${file.name}|${file.size}|${parseado.filas.length}|${parseado.titulo_b2}`;
      const archivoHash = hashStringSimple(sampleStr);

      // 1ra pasada automática para conocer qué vínculos ya hicieron match exacto en el nuevo Excel
      const vinculacionesAuto = vincularFilasConMaestros(
        parseado.filas,
        empresas,
        vinculos,
        { anio: periodoRow.anio, mes: periodoRow.mes },
        empresasIncluidas
      );

      const vinculosOcupadosAuto = new Set<number>();
      for (const v of vinculacionesAuto.values()) {
        if (v.vinculo) vinculosOcupadosAuto.add(v.vinculo.id);
      }

      // Recuperar vinculaciones manuales previas cuando el Excel todavía conserva el DNI errado
      const manualOverridesPorFila = new Map<number, number>();
      for (const fila of parseado.filas) {
        const vAuto = vinculacionesAuto.get(fila.fila_excel);
        if (!vAuto || vAuto.vinculo || !vAuto.empresa) continue;
        const empId = vAuto.empresa.id;
        const docRaw = (fila.documento_raw || "").trim();
        const matchManualPrevio = filasExistentes.find(
          (fe) =>
            fe.empresa_interna_id === empId &&
            fe.decisiones_json?.vinculo_laboral_id_manual &&
            !vinculosOcupadosAuto.has(fe.decisiones_json.vinculo_laboral_id_manual) &&
            ((docRaw && (fe.documento_excel || "").trim() === docRaw) ||
              (!docRaw && fe.fila_excel === fila.fila_excel))
        );
        if (matchManualPrevio?.decisiones_json?.vinculo_laboral_id_manual) {
          const vid = matchManualPrevio.decisiones_json.vinculo_laboral_id_manual;
          manualOverridesPorFila.set(fila.fila_excel, vid);
          vinculosOcupadosAuto.add(vid);
        }
      }

      // Vincular con maestros incluyendo overrides manuales preservados
      const vinculaciones =
        manualOverridesPorFila.size > 0
          ? vincularFilasConMaestros(
              parseado.filas,
              empresas,
              vinculos,
              { anio: periodoRow.anio, mes: periodoRow.mes },
              empresasIncluidas,
              manualOverridesPorFila
            )
          : vinculacionesAuto;

      const existentesPorClave = new Map<string, BoletaFilaDbRow>();
      for (const f of filasExistentes) {
        existentesPorClave.set(f.clave_unica, f);
      }

      const filasPreparadas: Array<Record<string, any>> = [];
      const nuevasClavesSet = new Set<string>();
      const stats = {
        total: parseado.filas.length,
        listas: 0,
        pendientes: 0,
        sinVinculo: 0,
        ceses: 0,
        generadasConservadas: 0,
        reconfirmar: 0,
        nuevas: 0,
        huerfanasPorLimpiar: 0,
      };

      for (const fila of parseado.filas) {
        const vinc = vinculaciones.get(fila.fila_excel)!;
        const claveUnica = construirClaveUnicaFila(
          vinc.vinculo?.id ?? null,
          vinc.empresa?.id ?? null,
          fila.documento_raw,
          fila.fila_excel
        );
        const previa = existentesPorClave.get(claveUnica) || null;
        const diff = compararReimportacionFila(
          fila,
          previa
            ? {
                id: previa.id,
                clave_unica: previa.clave_unica,
                vinculo_laboral_id: previa.vinculo_laboral_id,
                hash_datos_relevantes: previa.hash_datos_relevantes,
                decisiones_json: previa.decisiones_json || {},
                estado: previa.estado,
                version_vigente: previa.version_vigente,
              }
            : null,
          previa?.datos_excel_compact || null
        );

        const segEmpresa = vinc.empresa ? segurosMap.get(vinc.empresa.id) ?? null : null;
        const calc = calcularFilaR08({
          fila,
          variante: parseado.variante,
          periodo: { anio: periodoRow.anio, mes: periodoRow.mes },
          vinculacion: vinc,
          decisiones: diff.decisiones_resultantes,
          parametros,
          conceptosEmpresa,
          segurosEmpresa: segEmpresa,
          yaGenerada: diff.ya_generada,
          requiereReconfirmacion: diff.requiere_reconfirmacion,
        });

        if (diff.accion === "NUEVA") stats.nuevas++;
        if (diff.requiere_reconfirmacion) stats.reconfirmar++;
        if (vinc.estado_vinculacion !== "VINCULADO") stats.sinVinculo++;
        if (calc.estado === "LISTO") stats.listas++;
        else if (calc.estado === "PENDIENTE") stats.pendientes++;
        else if (calc.estado === "CESE_LIQUIDACION") stats.ceses++;
        else if (calc.estado === "GENERADO") stats.generadasConservadas++;

        nuevasClavesSet.add(claveUnica);

        filasPreparadas.push({
          periodo_id: periodoRow.id,
          empresa_interna_id: vinc.empresa?.id ?? null,
          empresa_excel: fila.empresa_raw || null,
          fila_excel: fila.fila_excel,
          documento_excel: fila.documento_raw || null,
          nombre_excel: fila.nombre_raw || null,
          clave_unica: claveUnica,
          persona_id: vinc.vinculo?.persona_id ?? null,
          vinculo_laboral_id: vinc.vinculo?.id ?? null,
          estado_vinculacion: vinc.estado_vinculacion,
          hash_datos_relevantes: diff.hash_nuevo,
          datos_excel_compact: fila,
          decisiones_json: diff.decisiones_resultantes,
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
          requiere_reconfirmacion: diff.requiere_reconfirmacion,
          version_vigente: previa?.version_vigente ?? 0,
        });
      }

      stats.huerfanasPorLimpiar = filasExistentes.filter(
        (fe) =>
          !nuevasClavesSet.has(fe.clave_unica) &&
          Number(fe.version_vigente || 0) === 0 &&
          fe.estado !== "GENERADO"
      ).length;

      setPreview({
        nombreArchivo: file.name,
        archivoHash,
        parseado,
        filasPreparadas,
        stats,
      });
    } catch (err: any) {
      setError(err.message || "No se pudo procesar el archivo Excel.");
    } finally {
      setParsing(false);
      e.target.value = "";
    }
  };

  const handleConfirmarImportacion = async () => {
    if (!preview) return;
    setSaving(true);
    setError(null);
    try {
      await registrarImportacionYFilas({
        periodoId: periodoRow.id,
        nombreArchivo: preview.nombreArchivo,
        archivoHash: preview.archivoHash,
        hojaDetectada: preview.parseado.hoja_detectada,
        tituloB2: preview.parseado.titulo_b2,
        variante: preview.parseado.variante,
        totalFilas: preview.parseado.filas.length,
        resumenJson: {
          conteo_por_empresa_raw: preview.parseado.conteo_por_empresa_raw,
          stats: preview.stats,
        },
        advertenciasJson: preview.parseado.incidencias_globales,
        filasUpsert: preview.filasPreparadas,
        usuarioId,
      });
      setPreview(null);
      await onImportSuccess();
    } catch (err: any) {
      setError(err.message || "Error guardando la importación en base de datos.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              Importar Planilla Mensual de Fin de Mes (.xlsx)
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              El archivo original se lee en memoria sin modificarse. Se detecta automáticamente la hoja{" "}
              <code className="font-mono">PLANILLA</code>, la variante estructural (con o sin{" "}
              <code className="font-mono">ASISTENCIA PERFECTA</code>) y se preserva toda emisión y decisión manual previa al reimportar.
            </p>
          </div>
          {canOperate && (
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition shrink-0">
              <Upload className="w-4 h-4" />
              {parsing ? "Analizando Excel..." : "Seleccionar archivo Excel"}
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileChange}
                disabled={parsing || saving}
                className="hidden"
              />
            </label>
          )}
        </div>

        {error && (
          <div className="mt-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Importación detenida</div>
              <div className="mt-0.5">{error}</div>
            </div>
          </div>
        )}

        {preview && (
          <div className="mt-6 space-y-4 border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Vista previa: {preview.nombreArchivo}
                </div>
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-3 mt-1">
                  <span>
                    Hoja: <strong className="text-slate-700">{preview.parseado.hoja_detectada}</strong>
                  </span>
                  <span>
                    Celda B2: <strong className="text-slate-700">{preview.parseado.titulo_b2 || "(vacía)"}</strong>
                  </span>
                  <span>
                    Variante:{" "}
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                      {preview.parseado.variante === "NUEVA_ASISTENCIA_PERFECTA"
                        ? "Nueva (con Asistencia Perfecta)"
                        : "Antigua (Jun–Ago 2026)"}
                    </span>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmarImportacion}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Guardando...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Confirmar e Importar ({preview.stats.total} filas)
                    </>
                  )}
                </button>
              </div>
            </div>

            {preview.parseado.incidencias_globales.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                {preview.parseado.incidencias_globales.map((inc, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                    <span>{inc}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Cantidades por empresa */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50">
                <div className="text-xs font-bold text-slate-700 uppercase mb-2.5">
                  Distribución detectada por empresa (Col. B)
                </div>
                <div className="space-y-1.5">
                  {Object.entries(preview.parseado.conteo_por_empresa_raw).map(([emp, cnt]) => (
                    <div key={emp} className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{emp}</span>
                      <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                        {cnt}
                      </span>
                    </div>
                  ))}
                  <div className="pt-1.5 mt-1.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                    <span>Filas totales/notas ignoradas</span>
                    <span className="font-mono">{preview.parseado.filas_ignoradas}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50">
                <div className="text-xs font-bold text-slate-700 uppercase mb-2.5">
                  Resultado preliminar de validación
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-100">
                    <div className="text-emerald-700 font-semibold">Listas para emitir</div>
                    <div className="text-lg font-bold text-emerald-900 font-mono">{preview.stats.listas}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-100">
                    <div className="text-amber-700 font-semibold">Con pendientes (total)</div>
                    <div className="text-lg font-bold text-amber-900 font-mono">{preview.stats.pendientes}</div>
                  </div>
                  <div
                    className={`p-2.5 rounded-lg border ${
                      preview.stats.sinVinculo > 0
                        ? "bg-red-100 border-red-300"
                        : "bg-slate-100 border-slate-200"
                    }`}
                  >
                    <div
                      className={`font-bold ${
                        preview.stats.sinVinculo > 0 ? "text-red-800" : "text-slate-600"
                      }`}
                    >
                      Sin vínculo en sistema
                    </div>
                    <div
                      className={`text-lg font-bold font-mono ${
                        preview.stats.sinVinculo > 0 ? "text-red-900" : "text-slate-700"
                      }`}
                    >
                      {preview.stats.sinVinculo}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-100">
                    <div className="text-blue-700 font-semibold">Emitidas / Ceses / Reconf.</div>
                    <div className="text-lg font-bold text-blue-900 font-mono">
                      {preview.stats.generadasConservadas} / {preview.stats.ceses} / {preview.stats.reconfirmar}
                    </div>
                  </div>
                </div>
                {preview.stats.huerfanasPorLimpiar > 0 && (
                  <div className="mt-2.5 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-medium">
                    ✓ Se limpiarán automáticamente {preview.stats.huerfanasPorLimpiar} fila(s) anterior(es) sin vínculo/corregidas en Excel.
                  </div>
                )}
              </div>
            </div>

            {filasExistentes.length > 0 && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-100 text-xs text-blue-800 flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Reimportación segura: las boletas ya generadas cuyos montos y días no cambiaron se conservan intactas (sin duplicar emisiones), y las decisiones manuales previas se mantienen.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
