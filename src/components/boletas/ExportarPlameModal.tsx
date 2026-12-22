import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileCode2,
  Info,
  Sliders,
  X,
} from "lucide-react";
import {
  DEFAULT_OPCIONES_PLAME,
  descargarArchivoTextoPlame,
  generarArchivosPlamePorEmpresa,
  generarZipPlame,
  type OpcionesExportacionPlame,
  type ResultadoPlameEmpresa,
} from "../../utils/boletas/plameExporter";
import type { SnapshotBoletaR08 } from "../../utils/boletas/types";

type AlcancePlame = "emitidas" | "listas_y_emitidas" | "seleccionadas";

interface Props {
  open: boolean;
  onClose: () => void;
  anio: number;
  mes: number;
  snapshotsEmitidas: SnapshotBoletaR08[];
  snapshotsListasYEmitidas: SnapshotBoletaR08[];
  snapshotsSeleccionadas: SnapshotBoletaR08[];
  totalPendientesExcluidas: number;
}

const STORAGE_KEY = "bax_plame_export_opts_v1";

function cargarOpcionesGuardadas(): OpcionesExportacionPlame {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_OPCIONES_PLAME;
    return { ...DEFAULT_OPCIONES_PLAME, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_OPCIONES_PLAME;
  }
}

export function ExportarPlameModal({
  open,
  onClose,
  anio,
  mes,
  snapshotsEmitidas,
  snapshotsListasYEmitidas,
  snapshotsSeleccionadas,
  totalPendientesExcluidas,
}: Props) {
  const [alcance, setAlcance] = useState<AlcancePlame>(() =>
    snapshotsSeleccionadas.length > 0
      ? "seleccionadas"
      : snapshotsEmitidas.length > 0
        ? "emitidas"
        : "listas_y_emitidas"
  );
  const [opciones, setOpciones] = useState<OpcionesExportacionPlame>(
    cargarOpcionesGuardadas
  );
  const [previewRuc, setPreviewRuc] = useState<string>("");
  const [previewTab, setPreviewTab] = useState<"rem" | "jor" | "snl">("rem");
  const [downloadingZip, setDownloadingZip] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (snapshotsSeleccionadas.length > 0) setAlcance("seleccionadas");
    else if (snapshotsEmitidas.length > 0) setAlcance("emitidas");
    else setAlcance("listas_y_emitidas");
  }, [open, snapshotsSeleccionadas.length, snapshotsEmitidas.length]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(opciones));
    } catch {
      // ignorar si localStorage no está disponible
    }
  }, [opciones]);

  const snapshotsActivos = useMemo(() => {
    if (alcance === "seleccionadas") return snapshotsSeleccionadas;
    if (alcance === "emitidas") return snapshotsEmitidas;
    return snapshotsListasYEmitidas;
  }, [alcance, snapshotsEmitidas, snapshotsListasYEmitidas, snapshotsSeleccionadas]);

  const resultadosPorEmpresa = useMemo(
    () => generarArchivosPlamePorEmpresa(snapshotsActivos, opciones),
    [snapshotsActivos, opciones]
  );

  useEffect(() => {
    if (
      resultadosPorEmpresa.length > 0 &&
      !resultadosPorEmpresa.some((r) => r.ruc === previewRuc)
    ) {
      setPreviewRuc(resultadosPorEmpresa[0].ruc);
    }
  }, [resultadosPorEmpresa, previewRuc]);

  if (!open) return null;

  const empresaPreview: ResultadoPlameEmpresa | null =
    resultadosPorEmpresa.find((r) => r.ruc === previewRuc) ||
    resultadosPorEmpresa[0] ||
    null;

  const archivoPreview = empresaPreview
    ? previewTab === "jor"
      ? empresaPreview.jor
      : previewTab === "snl"
        ? empresaPreview.snl
        : empresaPreview.rem
    : null;

  const handleDescargarZip = async (soloEmpresa?: ResultadoPlameEmpresa) => {
    const lista = soloEmpresa ? [soloEmpresa] : resultadosPorEmpresa;
    if (lista.length === 0) return;
    setDownloadingZip(true);
    try {
      const blob = await generarZipPlame(lista);
      const yyyymm = `${anio}${String(mes).padStart(2, "0")}`;
      const suf = soloEmpresa ? `_${soloEmpresa.ruc}` : "";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PLAME_${yyyymm}${suf}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300">
              <FileCode2 className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold">
                Exportar Archivos TXT para PDT PLAME ({String(mes).padStart(2, "0")}/{anio})
              </div>
              <div className="text-[11px] text-slate-300">
                Anexo 3 SUNAT · Archivos <code>.jor</code>, <code>.snl</code> y <code>.rem</code> delimitados por <code>|</code> · Generados al vuelo (0 bytes Storage)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={resultadosPorEmpresa.length === 0 || downloadingZip}
              onClick={() => handleDescargarZip()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
            >
              <Archive className="w-4 h-4" />
              {downloadingZip ? "Generando ZIP..." : "Descargar ZIP Todas las Empresas"}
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
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Alcance + Opciones de compatibilidad */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 rounded-xl border border-slate-200 p-4 bg-slate-50/70 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 uppercase">
                1. Trabajadores a incluir
              </div>
              <div className="space-y-1.5 text-xs">
                <label className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                    <input
                      type="radio"
                      name="alcancePlame"
                      checked={alcance === "emitidas"}
                      onChange={() => setAlcance("emitidas")}
                    />
                    Solo boletas EMITIDAS
                  </span>
                  <span className="font-mono font-bold text-blue-700">
                    {snapshotsEmitidas.length}
                  </span>
                </label>

                <label className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                    <input
                      type="radio"
                      name="alcancePlame"
                      checked={alcance === "listas_y_emitidas"}
                      onChange={() => setAlcance("listas_y_emitidas")}
                    />
                    Emitidas + Listas para emitir
                  </span>
                  <span className="font-mono font-bold text-emerald-700">
                    {snapshotsListasYEmitidas.length}
                  </span>
                </label>

                <label className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                    <input
                      type="radio"
                      name="alcancePlame"
                      checked={alcance === "seleccionadas"}
                      onChange={() => setAlcance("seleccionadas")}
                    />
                    Solo selección actual (piloto / muestra)
                  </span>
                  <span className="font-mono font-bold text-indigo-700">
                    {snapshotsSeleccionadas.length}
                  </span>
                </label>
              </div>
              {totalPendientesExcluidas > 0 && (
                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    Hay <strong>{totalPendientesExcluidas}</strong> fila(s) pendientes que no se incluyen hasta resolverse.
                  </span>
                </div>
              )}
            </div>

            <div className="lg:col-span-7 rounded-xl border border-slate-200 p-4 bg-slate-50/70 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-indigo-600" />
                2. Opciones de compatibilidad PDT PLAME (se guardan automáticamente)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="flex items-start gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opciones.sobretiempoComoCero}
                    onChange={(e) =>
                      setOpciones({ ...opciones, sobretiempoComoCero: e.target.checked })
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-slate-800">Sobretiempo como 0|0| en .jor</div>
                    <div className="text-[10px] text-slate-500">
                      Desmarcado envía campos vacíos (||).
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opciones.incluir0605EnCero}
                    onChange={(e) =>
                      setOpciones({ ...opciones, incluir0605EnCero: e.target.checked })
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-slate-800">Incluir 0605 (5ta) en 0.00</div>
                    <div className="text-[10px] text-slate-500">
                      Desmarcado solo exporta 0605 cuando es &gt; 0.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opciones.incluirCeroHorasEnJor}
                    onChange={(e) =>
                      setOpciones({ ...opciones, incluirCeroHorasEnJor: e.target.checked })
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-slate-800">Incluir 0 horas en .jor</div>
                    <div className="text-[10px] text-slate-500">
                      Para trabajadores con vacaciones/suspensión todo el mes.
                    </div>
                  </div>
                </label>

                <div className="p-2 rounded-lg bg-white border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-800">Seguros empleador en .rem (opcional)</div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-700">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={opciones.incluir0803VidaLey}
                        onChange={(e) =>
                          setOpciones({ ...opciones, incluir0803VidaLey: e.target.checked })
                        }
                      />
                      0803 Vida Ley
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={opciones.incluir0805SctrPension}
                        onChange={(e) =>
                          setOpciones({ ...opciones, incluir0805SctrPension: e.target.checked })
                        }
                      />
                      0805 SCTR Pens.
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={opciones.incluir0810SctrSalud}
                        onChange={(e) =>
                          setOpciones({ ...opciones, incluir0810SctrSalud: e.target.checked })
                        }
                      />
                      0810 SCTR Salud
                    </label>
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>
                  ONP (<code>0607</code>), AFP (<code>0601/0606/0608</code>) y EsSalud (<code>0804</code>) se excluyen automáticamente de <code>.rem</code> porque el PDT PLAME los calcula solo.
                </span>
              </div>
            </div>
          </div>

          {/* Resumen y descargas directas por empresa */}
          {resultadosPorEmpresa.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              No hay boletas disponibles en el alcance seleccionado. Cambie el alcance a &quot;Emitidas + Listas&quot; o seleccione trabajadores en la tabla.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {resultadosPorEmpresa.map((emp) => (
                  <div
                    key={emp.ruc}
                    className={`rounded-2xl border p-4 space-y-3 transition ${
                      empresaPreview?.ruc === emp.ruc
                        ? "border-indigo-400 bg-indigo-50/30 ring-1 ring-indigo-200"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900">{emp.razonSocial}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          RUC {emp.ruc} · {emp.cantidadTrabajadores} trab.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewRuc(emp.ruc)}
                        className="text-[11px] font-semibold text-indigo-700 hover:underline"
                      >
                        Inspeccionar
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                      <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500 font-mono">.jor</div>
                        <div className="font-bold text-slate-900 font-mono">{emp.jor.cantidadLineas}</div>
                      </div>
                      <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500 font-mono">.snl</div>
                        <div className="font-bold text-slate-900 font-mono">{emp.snl.cantidadLineas}</div>
                      </div>
                      <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500 font-mono">.rem</div>
                        <div className="font-bold text-slate-900 font-mono">{emp.rem.cantidadLineas}</div>
                      </div>
                    </div>

                    <div className="text-[11px] space-y-0.5 text-slate-600 border-t border-slate-100 pt-2">
                      <div className="flex justify-between">
                        <span>Ing. afectos (base):</span>
                        <strong className="font-mono text-slate-900">
                          S/ {emp.totalesControl.ingresosAfectos.toFixed(2)}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Ing. no afectos:</span>
                        <strong className="font-mono text-slate-900">
                          S/ {emp.totalesControl.ingresosNoAfectos.toFixed(2)}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Descuentos:</span>
                        <strong className="font-mono text-slate-900">
                          S/ {emp.totalesControl.descuentos.toFixed(2)}
                        </strong>
                      </div>
                    </div>

                    {emp.codigosPropios10xx.length > 0 && (
                      <div className="text-[10px] bg-blue-50 border border-blue-100 text-blue-800 rounded-lg px-2 py-1">
                        Verificar en PDT PLAME conceptos propios:{" "}
                        <strong className="font-mono">{emp.codigosPropios10xx.join(", ")}</strong>
                      </div>
                    )}

                    {emp.alertas.length > 0 && (
                      <div className="text-[10px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2 py-1 space-y-0.5">
                        {emp.alertas.slice(0, 2).map((a, i) => (
                          <div key={i}>⚠ {a}</div>
                        ))}
                      </div>
                    )}

                    {/* Botones de descarga directa de cada archivo sin comprimir */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => descargarArchivoTextoPlame(emp.jor)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white"
                      >
                        <Download className="w-3 h-3" /> .jor
                      </button>
                      <button
                        type="button"
                        disabled={emp.snl.cantidadLineas === 0}
                        onClick={() => descargarArchivoTextoPlame(emp.snl)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-40"
                      >
                        <Download className="w-3 h-3" /> .snl
                      </button>
                      <button
                        type="button"
                        onClick={() => descargarArchivoTextoPlame(emp.rem)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                      >
                        <Download className="w-3 h-3" /> .rem
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Visor de vista previa del TXT generado */}
              {empresaPreview && archivoPreview && (
                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Vista previa: <code className="font-mono text-indigo-700">{archivoPreview.nombre}</code>
                      <span className="text-slate-500 font-normal">
                        ({archivoPreview.cantidadLineas} líneas)
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {(["rem", "jor", "snl"] as const).map((ext) => (
                        <button
                          key={ext}
                          type="button"
                          onClick={() => setPreviewTab(ext)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold ${
                            previewTab === ext
                              ? "bg-slate-900 text-white"
                              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          .{ext}
                        </button>
                      ))}
                    </div>
                  </div>
                  <pre className="p-4 bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto max-h-56 leading-relaxed">
                    {archivoPreview.contenido
                      ? archivoPreview.contenido.split("\r\n").slice(0, 60).join("\n") +
                        (archivoPreview.cantidadLineas > 60
                          ? `\n... (${archivoPreview.cantidadLineas - 60} líneas adicionales)`
                          : "")
                      : "(Archivo sin registros para este periodo)"}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
