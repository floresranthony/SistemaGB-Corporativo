import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  confirmarConceptoEmpresa,
  descargarFirmaComoDataUrl,
  eliminarFeriado,
  guardarFeriado,
  guardarParametroVigencia,
  guardarSegurosEmpresa,
  guardarTasaPensionVigencia,
  obtenerSegurosMesAnterior,
  resolverFirmaVigenteEmpresa,
  subirFirmaEmpresaPrivada,
  type FeriadoRow,
  type FirmaVigenciaRow,
  type ParametroVigenciaRow,
  type PeriodoBoletaRow,
} from "../../utils/boletas/boletasService";
import { REFERENCIA_SEGUROS_HISTORICOS } from "../../utils/boletas/constants";
import type {
  ClaveConceptoEmpresa,
  ConceptoEmpresaConfig,
  EmpresaMaestro,
  ParametrosPeriodoConfig,
  SegurosEmpresaPeriodo,
  TasaPensionVigencia,
} from "../../utils/boletas/types";

interface Props {
  periodoRow: PeriodoBoletaRow;
  empresasV1: EmpresaMaestro[];
  empresasIncluidas: number[];
  onToggleEmpresaIncluida: (empresaId: number) => void;
  segurosMap: Map<
    number,
    SegurosEmpresaPeriodo & { id?: number; confirmado_en?: string | null }
  >;
  parametrosActuales: ParametrosPeriodoConfig;
  parametrosVigencia: ParametroVigenciaRow[];
  feriados: FeriadoRow[];
  conceptosEmpresa: ConceptoEmpresaConfig[];
  firmas: FirmaVigenciaRow[];
  tasasPension: TasaPensionVigencia[];
  canOperate: boolean;
  canManageConfig: boolean;
  usuarioId?: number | null;
  onRefreshAll: (empresaAfectadaId?: number) => Promise<void>;
}

const CLAVE_LABELS: Record<ClaveConceptoEmpresa, string> = {
  Z_NOCTURNO: "Col. Z · Nocturnidad",
  AD_SERV_ESP: "Col. AD · Servicio especial remunerativo",
  AG_REINTEGRO: "Col. AG · Reintegro remunerativo",
  AS_BONO_EXT: "Col. AS · Bonificación extraordinaria no remunerativa",
  AH_DEV_5TA: "Col. AH · Devolución de quinta",
  AI_UTILIDADES: "Col. AI · Utilidades",
};

export function ConfiguracionMensualPanel({
  periodoRow,
  empresasV1,
  empresasIncluidas,
  onToggleEmpresaIncluida,
  segurosMap,
  parametrosActuales,
  parametrosVigencia,
  feriados,
  conceptosEmpresa,
  firmas,
  tasasPension,
  canOperate,
  canManageConfig,
  usuarioId,
  onRefreshAll,
}: Props) {
  const [segDrafts, setSegDrafts] = useState<
    Record<number, { v0803: string; v0805: string; v0810: string }>
  >({});
  const [savingEmpId, setSavingEmpId] = useState<number | null>(null);
  const [copyingPrev, setCopyingPrev] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Parámetros
  const [newParamClave, setNewParamClave] = useState<
    "RMV" | "ESSALUD_TASA" | "BASICO_REFERENCIA_JORNADA"
  >("RMV");
  const [newParamValor, setNewParamValor] = useState("");
  const [newParamDesde, setNewParamDesde] = useState(
    `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}-01`
  );
  const [newParamObs, setNewParamObs] = useState("");

  // Feriados
  const [newFeriadoFecha, setNewFeriadoFecha] = useState(
    `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}-01`
  );
  const [newFeriadoNombre, setNewFeriadoNombre] = useState("");

  // Firmas privadas
  const [firmaEmpId, setFirmaEmpId] = useState<number>(empresasV1[0]?.id || 0);
  const [firmaNombre, setFirmaNombre] = useState("");
  const [firmaCargo, setFirmaCargo] = useState("GERENTE");
  const [firmaDesde, setFirmaDesde] = useState(
    `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}-01`
  );
  const [firmaFile, setFirmaFile] = useState<File | null>(null);
  const [uploadingFirma, setUploadingFirma] = useState(false);
  const [firmaPreviews, setFirmaPreviews] = useState<Record<number, string>>({});

  // Confirmar concepto propio por RUC
  const [editingConcepto, setEditingConcepto] = useState<{
    empresaId: number;
    clave: ClaveConceptoEmpresa;
    codigo: string;
    nombre: string;
    afecto: boolean;
  } | null>(null);

  // Tasas AFP/ONP por vigencia
  const [editingTasa, setEditingTasa] = useState<{
    codigoRegimen: string;
    nombreMostrar: string;
    tipo: "ONP" | "AFP" | "NINGUNO";
    aportePct: string;
    comisionPct: string;
    primaPct: string;
    vigenteDesde: string;
  } | null>(null);

  useEffect(() => {
    const next: Record<number, { v0803: string; v0805: string; v0810: string }> = {};
    for (const emp of empresasV1) {
      const s = segurosMap.get(emp.id);
      next[emp.id] = {
        v0803: s?.vida_ley_0803 !== null && s?.vida_ley_0803 !== undefined ? String(s.vida_ley_0803) : "",
        v0805: s?.sctr_pension_0805 !== null && s?.sctr_pension_0805 !== undefined ? String(s.sctr_pension_0805) : "",
        v0810: s?.sctr_salud_0810 !== null && s?.sctr_salud_0810 !== undefined ? String(s.sctr_salud_0810) : "",
      };
    }
    setSegDrafts(next);
    if (!firmaEmpId && empresasV1.length > 0) setFirmaEmpId(empresasV1[0].id);
  }, [empresasV1, segurosMap]);

  // Cargar previsualizaciones privadas de firmas vigentes
  useEffect(() => {
    let active = true;
    (async () => {
      const next: Record<number, string> = {};
      for (const emp of empresasV1) {
        const vig = resolverFirmaVigenteEmpresa(
          emp.id,
          { anio: periodoRow.anio, mes: periodoRow.mes },
          firmas
        );
        if (vig?.storage_path) {
          const loaded = await descargarFirmaComoDataUrl(vig.storage_path).catch(() => null);
          if (loaded?.dataUrl) next[emp.id] = loaded.dataUrl;
        }
      }
      if (active) setFirmaPreviews(next);
    })();
    return () => {
      active = false;
    };
  }, [empresasV1, firmas, periodoRow.anio, periodoRow.mes]);

  const handleCopiarMesAnterior = async () => {
    setCopyingPrev(true);
    setError(null);
    setFeedback(null);
    try {
      const prev = await obtenerSegurosMesAnterior(periodoRow.anio, periodoRow.mes);
      if (prev.seguros.size === 0) {
        setFeedback(
          "No hay seguros registrados en el mes anterior. Puede ingresar los importes manualmente o cargar la referencia histórica para revisión."
        );
        return;
      }
      const next = { ...segDrafts };
      for (const emp of empresasV1) {
        const ps = prev.seguros.get(emp.id);
        if (ps) {
          next[emp.id] = {
            v0803: ps.vida_ley_0803 !== null ? String(ps.vida_ley_0803) : "",
            v0805: ps.sctr_pension_0805 !== null ? String(ps.sctr_pension_0805) : "",
            v0810: ps.sctr_salud_0810 !== null ? String(ps.sctr_salud_0810) : "",
          };
        }
      }
      setSegDrafts(next);
      setFeedback(
        "Propuesta copiada del mes anterior. Revise los montos y haga clic en Confirmar por cada empresa."
      );
    } catch (e: any) {
      setError(e.message || "Error copiando seguros del mes anterior.");
    } finally {
      setCopyingPrev(false);
    }
  };

  const handleCargarReferenciaHistorica = (emp: EmpresaMaestro) => {
    const ref = REFERENCIA_SEGUROS_HISTORICOS[emp.ruc];
    if (!ref) return;
    setSegDrafts((prev) => ({
      ...prev,
      [emp.id]: {
        v0803: String(ref.vida_ley_0803),
        v0805: String(ref.sctr_pension_0805),
        v0810: String(ref.sctr_salud_0810),
      },
    }));
    setFeedback(
      `Referencia histórica cargada como propuesta para ${emp.razon_social}. Debe editar si cambió y confirmar expresamente.`
    );
  };

  const handleGuardarSeguros = async (emp: EmpresaMaestro, confirmar: boolean) => {
    const draft = segDrafts[emp.id];
    const v0803 = draft?.v0803 !== "" ? Number(draft.v0803) : null;
    const v0805 = draft?.v0805 !== "" ? Number(draft.v0805) : null;
    const v0810 = draft?.v0810 !== "" ? Number(draft.v0810) : null;

    if (
      confirmar &&
      (v0803 === null ||
        v0805 === null ||
        v0810 === null ||
        Number.isNaN(v0803) ||
        Number.isNaN(v0805) ||
        Number.isNaN(v0810))
    ) {
      setError(
        `Complete los tres importes (0803, 0805 y 0810) de ${emp.razon_social} antes de confirmar. No se asigna cero automáticamente a un importe faltante.`
      );
      return;
    }

    setSavingEmpId(emp.id);
    setError(null);
    setFeedback(null);
    try {
      const actual = segurosMap.get(emp.id);
      await guardarSegurosEmpresa({
        periodoId: periodoRow.id,
        empresaId: emp.id,
        vidaLey: v0803,
        sctrPension: v0805,
        sctrSalud: v0810,
        confirmar,
        usuarioId,
        versionActual: actual?.version || 0,
      });
      await onRefreshAll(emp.id);
      setFeedback(
        confirmar
          ? `Seguros confirmados para ${emp.razon_social}. Las filas de esa empresa han sido revalidadas.`
          : `Borrador de seguros guardado para ${emp.razon_social}.`
      );
    } catch (e: any) {
      setError(e.message || "Error guardando seguros.");
    } finally {
      setSavingEmpId(null);
    }
  };

  const handleSubirFirma = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firmaFile || !firmaEmpId || !firmaNombre.trim()) {
      setError("Seleccione empresa, imagen PNG/JPG/WebP y nombre del firmante.");
      return;
    }
    const emp = empresasV1.find((x) => x.id === firmaEmpId);
    if (!emp) return;
    setUploadingFirma(true);
    setError(null);
    setFeedback(null);
    try {
      await subirFirmaEmpresaPrivada({
        empresaId: emp.id,
        empresaRuc: emp.ruc,
        file: firmaFile,
        firmanteNombre: firmaNombre,
        firmanteCargo: firmaCargo,
        vigenteDesde: firmaDesde,
        usuarioId,
      });
      setFirmaFile(null);
      setFirmaNombre("");
      await onRefreshAll();
      setFeedback(`Firma privada registrada para ${emp.razon_social} (bucket privado boletas-firmas).`);
    } catch (err: any) {
      setError(err.message || "Error subiendo firma privada.");
    } finally {
      setUploadingFirma(false);
    }
  };

  const handleAgregarParametro = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(newParamValor);
    if (!Number.isFinite(val) || val <= 0) {
      setError("Ingrese un valor numérico positivo.");
      return;
    }
    setError(null);
    try {
      await guardarParametroVigencia({
        clave: newParamClave,
        valorNumerico: val,
        vigenteDesde: newParamDesde,
        observacion: newParamObs,
        usuarioId,
      });
      setNewParamValor("");
      setNewParamObs("");
      await onRefreshAll();
      setFeedback(`Parámetro ${newParamClave} guardado con vigencia desde ${newParamDesde}.`);
    } catch (err: any) {
      setError(err.message || "Error guardando parámetro.");
    }
  };

  const handleAgregarFeriado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFeriadoFecha || !newFeriadoNombre.trim()) return;
    setError(null);
    try {
      await guardarFeriado({
        fecha: newFeriadoFecha,
        nombre: newFeriadoNombre,
        usuarioId,
      });
      setNewFeriadoNombre("");
      await onRefreshAll();
      setFeedback(`Feriado ${newFeriadoFecha} agregado al calendario laboral.`);
    } catch (err: any) {
      setError(err.message || "Error guardando feriado.");
    }
  };

  const handleConfirmarConcepto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingConcepto || !editingConcepto.codigo.trim()) return;
    setError(null);
    try {
      await confirmarConceptoEmpresa({
        empresaId: editingConcepto.empresaId,
        claveOrigen: editingConcepto.clave,
        codigo: editingConcepto.codigo,
        nombreBoleta: editingConcepto.nombre,
        afectoEssalud: editingConcepto.afecto,
        vigenteDesde: `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}-01`,
        usuarioId,
      });
      setEditingConcepto(null);
      await onRefreshAll(editingConcepto.empresaId);
      setFeedback("Código de concepto propio confirmado por empresa.");
    } catch (err: any) {
      setError(err.message || "Error confirmando concepto.");
    }
  };

  const handleGuardarTasaPension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTasa) return;
    setError(null);
    try {
      await guardarTasaPensionVigencia({
        codigoRegimen: editingTasa.codigoRegimen,
        nombreMostrar: editingTasa.nombreMostrar,
        tipo: editingTasa.tipo,
        tasaAporte: Number(editingTasa.aportePct || 0) / 100,
        tasaComision: Number(editingTasa.comisionPct || 0) / 100,
        tasaPrima: Number(editingTasa.primaPct || 0) / 100,
        vigenteDesde: editingTasa.vigenteDesde,
        usuarioId,
      });
      setEditingTasa(null);
      await onRefreshAll();
      setFeedback(`Tasa ${editingTasa.codigoRegimen} actualizada con vigencia desde ${editingTasa.vigenteDesde}.`);
    } catch (err: any) {
      setError(err.message || "Error guardando tasa pensionaria.");
    }
  };

  // Tasas vigentes más recientes por código para el periodo actual
  const tasasVigentesPeriodo = React.useMemo(() => {
    const finMes = `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}-31`;
    const map = new Map<string, TasaPensionVigencia>();
    for (const t of tasasPension) {
      if (t.vigente_desde <= finMes && (!t.vigente_hasta || t.vigente_hasta >= finMes)) {
        const prev = map.get(t.codigo_regimen);
        if (!prev || t.vigente_desde > prev.vigente_desde) {
          map.set(t.codigo_regimen, t);
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.codigo_regimen.localeCompare(b.codigo_regimen));
  }, [tasasPension, periodoRow.anio, periodoRow.mes]);

  const prefijoMes = `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}`;
  const feriadosDelMes = feriados.filter((f) => f.fecha.startsWith(prefijoMes));

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 1. Seguros mensuales por empresa */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              1. Empresas del Periodo y Seguros Mensuales del Empleador
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete y confirme expresamente 0803 (Vida Ley), 0805 (SCTR Pensiones) y 0810 (SCTR Salud) por empresa. Aplican íntegros a todo trabajador incluido sin prorrateo.
            </p>
          </div>
          {canOperate && (
            <button
              type="button"
              onClick={handleCopiarMesAnterior}
              disabled={copyingPrev}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
            >
              <Copy className="w-3.5 h-3.5" />
              {copyingPrev ? "Copiando..." : "Copiar mes anterior como propuesta"}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left">Incluir</th>
                <th className="px-4 py-3 text-left">Empresa / RUC</th>
                <th className="px-4 py-3 text-right">0803 Vida Ley (S/)</th>
                <th className="px-4 py-3 text-right">0805 SCTR Pens. (S/)</th>
                <th className="px-4 py-3 text-right">0810 SCTR Salud (S/)</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {empresasV1.map((emp) => {
                const seg = segurosMap.get(emp.id);
                const draft = segDrafts[emp.id] || { v0803: "", v0805: "", v0810: "" };
                const incluida = empresasIncluidas.includes(emp.id);
                return (
                  <tr key={emp.id} className={incluida ? "bg-white" : "bg-slate-50/70 opacity-65"}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={incluida}
                        disabled={!canOperate}
                        onChange={() => onToggleEmpresaIncluida(emp.id)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{emp.razon_social}</div>
                      <div className="text-xs text-slate-500 font-mono">RUC {emp.ruc}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!canOperate}
                        value={draft.v0803}
                        onChange={(e) =>
                          setSegDrafts((p) => ({
                            ...p,
                            [emp.id]: { ...draft, v0803: e.target.value },
                          }))
                        }
                        placeholder="0.00"
                        className="w-24 text-right px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-blue-100"
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!canOperate}
                        value={draft.v0805}
                        onChange={(e) =>
                          setSegDrafts((p) => ({
                            ...p,
                            [emp.id]: { ...draft, v0805: e.target.value },
                          }))
                        }
                        placeholder="0.00"
                        className="w-24 text-right px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-blue-100"
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!canOperate}
                        value={draft.v0810}
                        onChange={(e) =>
                          setSegDrafts((p) => ({
                            ...p,
                            [emp.id]: { ...draft, v0810: e.target.value },
                          }))
                        }
                        placeholder="0.00"
                        className="w-24 text-right px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-blue-100"
                      />
                    </td>
                    <td className="px-4 py-3 text-center">
                      {seg?.confirmado ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmado v{seg.version || 1}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5" /> Pendiente
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canOperate && (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCargarReferenciaHistorica(emp)}
                            title="Cargar referencia histórica como propuesta editable"
                            className="px-2 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-slate-100 border border-slate-200"
                          >
                            Ref.
                          </button>
                          <button
                            type="button"
                            disabled={savingEmpId === emp.id}
                            onClick={() => handleGuardarSeguros(emp, true)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {savingEmpId === emp.id ? "..." : "Confirmar"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Parámetros con vigencia y Calendario Laboral */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                2. Parámetros Vigentes del Periodo
              </h3>
              <p className="text-xs text-slate-500">
                Aplicados al último día del mes sin sobrescribir meses cerrados.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100">
              <div className="text-[11px] font-semibold text-blue-700 uppercase">RMV Vigente</div>
              <div className="text-lg font-bold text-slate-900 font-mono">
                S/ {parametrosActuales.rmv.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500">
                Piso EsSalud: S/ {(parametrosActuales.rmv * parametrosActuales.tasa_essalud).toFixed(2)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-semibold text-slate-600 uppercase">Tasa EsSalud</div>
              <div className="text-lg font-bold text-slate-900 font-mono">
                {(parametrosActuales.tasa_essalud * 100).toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-500">Régimen regular</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-semibold text-slate-600 uppercase">Básico Ref. Jornada</div>
              <div className="text-lg font-bold text-slate-900 font-mono">
                S/ {parametrosActuales.basico_referencia_jornada.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500">Estimación desde X</div>
            </div>
          </div>

          {canManageConfig && (
            <form onSubmit={handleAgregarParametro} className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">
                Registrar nueva vigencia (no altera meses anteriores)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={newParamClave}
                  onChange={(e) => setNewParamClave(e.target.value as any)}
                  className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                >
                  <option value="RMV">RMV</option>
                  <option value="BASICO_REFERENCIA_JORNADA">Básico Ref. Jornada</option>
                  <option value="ESSALUD_TASA">Tasa EsSalud (ej. 0.09)</option>
                </select>
                <input
                  type="number"
                  step="0.0001"
                  value={newParamValor}
                  onChange={(e) => setNewParamValor(e.target.value)}
                  placeholder="Valor"
                  className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                />
                <input
                  type="date"
                  value={newParamDesde}
                  onChange={(e) => setNewParamDesde(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newParamObs}
                  onChange={(e) => setNewParamObs(e.target.value)}
                  placeholder="Observación / sustento normativo"
                  className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" /> Guardar
                </button>
              </div>
            </form>
          )}

          <div className="max-h-32 overflow-y-auto text-xs divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {parametrosVigencia.slice(0, 8).map((p) => (
              <div key={p.id} className="py-1.5 flex items-center justify-between text-slate-600">
                <span>
                  <strong className="text-slate-800">{p.clave}</strong> = {p.valor_numerico}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {p.vigente_desde} → {p.vigente_hasta || "vigente"}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Calendario de Feriados */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              3. Calendario de Feriados ({prefijoMes})
            </h3>
            <p className="text-xs text-slate-500">
              Se excluyen una sola vez junto con domingos al calcular horas ordinarias (5, 6 y 8 h).
            </p>
          </div>

          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {feriadosDelMes.length === 0 ? (
              <div className="text-xs text-slate-400 italic py-3 text-center border border-dashed border-slate-200 rounded-xl">
                Sin feriados registrados en {prefijoMes}.
              </div>
            ) : (
              feriadosDelMes.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-800 mr-2">{f.fecha}</span>
                    <span className="text-slate-600">{f.nombre}</span>
                  </div>
                  {canManageConfig && (
                    <button
                      type="button"
                      onClick={async () => {
                        await eliminarFeriado(f.id);
                        await onRefreshAll();
                      }}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {canManageConfig && (
            <form onSubmit={handleAgregarFeriado} className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
              <input
                type="date"
                value={newFeriadoFecha}
                onChange={(e) => setNewFeriadoFecha(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
              <input
                type="text"
                value={newFeriadoNombre}
                onChange={(e) => setNewFeriadoNombre(e.target.value)}
                placeholder="Nombre del feriado"
                className="flex-1 min-w-[140px] px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" /> Agregar
              </button>
            </form>
          )}
        </div>
      </div>

      {/* 4. Códigos propios por RUC */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-600" />
            4. Catálogo de Códigos Propios por Empresa (RUC)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            No se reutilizan códigos de otra empresa. En Office Mac, Z y AD permanecen en &quot;Por confirmar&quot; hasta que aparezca importe o planillas los valide.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Empresa</th>
                <th className="px-4 py-2.5 text-left">Columna Origen</th>
                <th className="px-4 py-2.5 text-center">Código R08</th>
                <th className="px-4 py-2.5 text-left">Descripción Boleta</th>
                <th className="px-4 py-2.5 text-center">Afecto EsSalud</th>
                <th className="px-4 py-2.5 text-center">Estado</th>
                {canManageConfig && <th className="px-4 py-2.5 text-right">Acción</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {conceptosEmpresa.map((c) => {
                const emp = empresasV1.find((e) => e.id === c.empresa_interna_id);
                if (!emp) return null;
                return (
                  <tr key={`${c.empresa_interna_id}-${c.clave_origen}-${c.vigente_desde}`}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{emp.razon_social}</td>
                    <td className="px-4 py-2.5 text-slate-600">{CLAVE_LABELS[c.clave_origen]}</td>
                    <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-900">
                      {c.codigo || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{c.nombre_boleta}</td>
                    <td className="px-4 py-2.5 text-center">
                      {c.afecto_essalud ? "Sí" : "No"}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      {c.estado === "CONFIRMADO" ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                          Confirmado
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                          Por confirmar
                        </span>
                      )}
                    </td>
                    {canManageConfig && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingConcepto({
                              empresaId: c.empresa_interna_id,
                              clave: c.clave_origen,
                              codigo: c.codigo || "",
                              nombre: c.nombre_boleta.replace(" (POR CONFIRMAR)", ""),
                              afecto: c.afecto_essalud,
                            })
                          }
                          className="text-blue-600 hover:underline font-semibold"
                        >
                          {c.estado === "CONFIRMADO" ? "Editar" : "Confirmar código"}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {editingConcepto && (
          <form
            onSubmit={handleConfirmarConcepto}
            className="p-4 bg-blue-50/60 border-t border-blue-200 flex flex-wrap items-end gap-3"
          >
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Código (4 dígitos)</label>
              <input
                type="text"
                maxLength={4}
                required
                value={editingConcepto.codigo}
                onChange={(e) => setEditingConcepto({ ...editingConcepto, codigo: e.target.value })}
                placeholder="1004"
                className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Descripción en boleta</label>
              <input
                type="text"
                required
                value={editingConcepto.nombre}
                onChange={(e) => setEditingConcepto({ ...editingConcepto, nombre: e.target.value })}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 pb-1.5">
              <input
                type="checkbox"
                checked={editingConcepto.afecto}
                onChange={(e) => setEditingConcepto({ ...editingConcepto, afecto: e.target.checked })}
              />
              Afecto EsSalud
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingConcepto(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
              >
                Confirmar vigencia
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 5. Firmas autorizadas privadas por empresa (Storage < 1 MB) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            5. Firmas Autorizadas por Empresa (Almacenamiento Privado)
          </h3>
          <p className="text-xs text-slate-500">
            Almacenadas exclusivamente en el bucket privado <code className="font-mono">boletas-firmas</code> (sin copias públicas ni intercambio entre empresas). Las emisiones anteriores conservan su firma histórica.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {empresasV1.map((emp) => {
            const vig = resolverFirmaVigenteEmpresa(
              emp.id,
              { anio: periodoRow.anio, mes: periodoRow.mes },
              firmas
            );
            const previewUrl = firmaPreviews[emp.id];
            return (
              <div
                key={emp.id}
                className="rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between bg-slate-50/50"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{emp.razon_social}</div>
                  <div className="text-[11px] font-mono text-slate-500">RUC {emp.ruc}</div>
                </div>
                <div className="my-3 h-20 rounded-lg bg-white border border-dashed border-slate-200 flex items-center justify-center p-2">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={`Firma ${emp.razon_social}`}
                      className="max-h-16 max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">Sin firma cargada para este periodo</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-600">
                  {vig ? (
                    <>
                      <div className="font-semibold text-slate-800">{vig.firmante_nombre}</div>
                      <div>
                        {vig.firmante_cargo || "GERENTE"} · Vigente desde {vig.vigente_desde}
                      </div>
                    </>
                  ) : (
                    <span className="text-amber-700 font-medium">
                      Suba una firma PNG/JPG transparente o limpia.
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {canManageConfig && (
          <form onSubmit={handleSubirFirma} className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Empresa</label>
              <select
                value={firmaEmpId}
                onChange={(e) => setFirmaEmpId(Number(e.target.value))}
                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              >
                {empresasV1.map((e) => (
                  <option key={e.id} value={e.id}>{e.razon_social}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Firmante</label>
              <input
                type="text"
                value={firmaNombre}
                onChange={(e) => setFirmaNombre(e.target.value)}
                placeholder="Ej. Claricia Salazar"
                className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Cargo / Vigencia desde</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={firmaCargo}
                  onChange={(e) => setFirmaCargo(e.target.value)}
                  className="w-24 px-2 py-2 border border-slate-200 rounded-lg text-xs"
                />
                <input
                  type="date"
                  value={firmaDesde}
                  onChange={(e) => setFirmaDesde(e.target.value)}
                  className="flex-1 px-2 py-2 border border-slate-200 rounded-lg text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Imagen Firma (PNG/JPG)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setFirmaFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700"
              />
            </div>
            <button
              type="submit"
              disabled={uploadingFirma}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploadingFirma ? "Subiendo..." : "Guardar firma"}
            </button>
          </form>
        )}
      </div>

      {/* 6. Tasas de AFP y ONP por vigencia mensual (para Liquidaciones y Vacaciones Truncas) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              6. Tasas de AFP y ONP Vigentes (para Liquidaciones / Vacaciones Truncas)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Usadas para calcular el descuento de ley en Vacaciones Truncas (0114) e integrarlo en la Boleta R08 (0601/0606/0608/0607). Editar con nueva vigencia no afecta meses cerrados.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Código</th>
                <th className="px-4 py-2.5 text-left">Régimen / AFP</th>
                <th className="px-4 py-2.5 text-right">Aporte %</th>
                <th className="px-4 py-2.5 text-right">Comisión %</th>
                <th className="px-4 py-2.5 text-right">Prima Seguro %</th>
                <th className="px-4 py-2.5 text-right">Total %</th>
                <th className="px-4 py-2.5 text-center">Vigente desde</th>
                {canManageConfig && <th className="px-4 py-2.5 text-right">Acción</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tasasVigentesPeriodo.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-4 text-center text-slate-400">
                    Ejecute la migración SQL de liquidaciones para cargar las tasas AFP/ONP iniciales.
                  </td>
                </tr>
              ) : (
                tasasVigentesPeriodo.map((t) => (
                  <tr key={`${t.codigo_regimen}-${t.vigente_desde}`}>
                    <td className="px-4 py-2 font-mono font-bold text-slate-900">{t.codigo_regimen}</td>
                    <td className="px-4 py-2 text-slate-700">{t.nombre_mostrar}</td>
                    <td className="px-4 py-2 text-right font-mono">{(t.tasa_aporte * 100).toFixed(2)}%</td>
                    <td className="px-4 py-2 text-right font-mono">{(t.tasa_comision * 100).toFixed(2)}%</td>
                    <td className="px-4 py-2 text-right font-mono">{(t.tasa_prima * 100).toFixed(2)}%</td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-blue-700">
                      {(t.tasa_total * 100).toFixed(2)}%
                    </td>
                    <td className="px-4 py-2 text-center font-mono text-slate-500">{t.vigente_desde}</td>
                    {canManageConfig && (
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingTasa({
                              codigoRegimen: t.codigo_regimen,
                              nombreMostrar: t.nombre_mostrar,
                              tipo: t.tipo,
                              aportePct: (t.tasa_aporte * 100).toFixed(2),
                              comisionPct: (t.tasa_comision * 100).toFixed(2),
                              primaPct: (t.tasa_prima * 100).toFixed(2),
                              vigenteDesde: `${periodoRow.anio}-${String(periodoRow.mes).padStart(2, "0")}-01`,
                            })
                          }
                          className="text-blue-600 hover:underline font-semibold"
                        >
                          Actualizar
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {editingTasa && (
          <form
            onSubmit={handleGuardarTasaPension}
            className="p-4 bg-blue-50/60 border-t border-blue-200 flex flex-wrap items-end gap-3"
          >
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Código</label>
              <input
                type="text"
                readOnly
                value={editingTasa.codigoRegimen}
                className="w-20 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Aporte (%)</label>
              <input
                type="number"
                step="0.01"
                value={editingTasa.aportePct}
                onChange={(e) => setEditingTasa({ ...editingTasa, aportePct: e.target.value })}
                className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Comisión (%)</label>
              <input
                type="number"
                step="0.01"
                value={editingTasa.comisionPct}
                onChange={(e) => setEditingTasa({ ...editingTasa, comisionPct: e.target.value })}
                className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Prima (%)</label>
              <input
                type="number"
                step="0.01"
                value={editingTasa.primaPct}
                onChange={(e) => setEditingTasa({ ...editingTasa, primaPct: e.target.value })}
                className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase">Vigente desde</label>
              <input
                type="date"
                value={editingTasa.vigenteDesde}
                onChange={(e) => setEditingTasa({ ...editingTasa, vigenteDesde: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingTasa(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
              >
                Guardar vigencia
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
