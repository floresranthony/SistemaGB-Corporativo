import React, { useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Eye,
  FileWarning,
  Link2,
  Link2Off,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { calcularFilaR08 } from "../../utils/boletas/calculator";
import {
  DEFAULT_CATALOGO_SUSPENSIONES,
  normalizarTexto,
} from "../../utils/boletas/constants";
import {
  vincularFilasConMaestros,
  type ResultadoVinculacionFila,
} from "../../utils/boletas/matcher";
import type { BoletaFilaDbRow } from "../../utils/boletas/boletasService";
import type {
  ConceptoEmpresaConfig,
  DecisionesUsuarioFila,
  DesgloseLicenciaGoce,
  DesgloseSubsidio,
  EmpresaMaestro,
  ParametrosPeriodoConfig,
  PeriodoSeleccionado,
  SegurosEmpresaPeriodo,
  VariantePlanilla,
  VinculoMaestro,
} from "../../utils/boletas/types";

interface Props {
  open: boolean;
  onClose: () => void;
  filaDb: BoletaFilaDbRow;
  variante: VariantePlanilla;
  periodo: PeriodoSeleccionado;
  vinculacion: ResultadoVinculacionFila;
  empresas: EmpresaMaestro[];
  empresasIncluidas: number[];
  vinculos: VinculoMaestro[];
  vinculosOcupadosPorOtraFila: Map<
    number,
    { fila_excel: number; nombre_excel: string | null }
  >;
  parametros: ParametrosPeriodoConfig;
  conceptosEmpresa: ConceptoEmpresaConfig[];
  segurosEmpresa: SegurosEmpresaPeriodo | null;
  canOperate: boolean;
  onSaveDecisiones: (
    filaDb: BoletaFilaDbRow,
    decisiones: DecisionesUsuarioFila,
    motivoAuditoria: string,
    guardarJornadaConVigencia: boolean
  ) => Promise<void>;
  onOpenPreview: (filaDb: BoletaFilaDbRow, decisionesPreview: DecisionesUsuarioFila) => void;
  onOpenLiquidacion?: (filaDb: BoletaFilaDbRow) => void;
  onReemitirVersion?: (
    filaDb: BoletaFilaDbRow,
    motivo: string,
    decisionesActualizadas: DecisionesUsuarioFila
  ) => Promise<void>;
}

export function RevisionFilaDrawer({
  open,
  onClose,
  filaDb,
  variante,
  periodo,
  vinculacion,
  empresas,
  empresasIncluidas,
  vinculos,
  vinculosOcupadosPorOtraFila,
  parametros,
  conceptosEmpresa,
  segurosEmpresa,
  canOperate,
  onSaveDecisiones,
  onOpenPreview,
  onOpenLiquidacion,
  onReemitirVersion,
}: Props) {
  const [decisiones, setDecisiones] = useState<DecisionesUsuarioFila>(
    () => JSON.parse(JSON.stringify(filaDb.decisiones_json || {}))
  );
  const [busquedaVinculo, setBusquedaVinculo] = useState("");
  const [mostrarBuscadorManual, setMostrarBuscadorManual] = useState(
    () =>
      vinculacion.estado_vinculacion !== "VINCULADO" ||
      Boolean(filaDb.decisiones_json?.vinculo_laboral_id_manual)
  );
  const [motivoAuditoria, setMotivoAuditoria] = useState("");
  const [guardarJornadaVigencia, setGuardarJornadaVigencia] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reemitirMotivo, setReemitirMotivo] = useState("");
  const [reemitiendo, setReemitiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const raw = filaDb.datos_excel_compact;

  // Recomputar vinculación en vivo cuando el usuario selecciona o quita un vínculo manual
  const vinculacionViva = useMemo(() => {
    const manualId = decisiones.vinculo_laboral_id_manual;
    const manualMap = manualId
      ? new Map<number, number>([[raw.fila_excel, manualId]])
      : undefined;
    return (
      vincularFilasConMaestros(
        [raw],
        empresas,
        vinculos,
        periodo,
        empresasIncluidas,
        manualMap
      ).get(raw.fila_excel) || vinculacion
    );
  }, [
    decisiones.vinculo_laboral_id_manual,
    raw,
    empresas,
    vinculos,
    periodo,
    empresasIncluidas,
    vinculacion,
  ]);

  // Recálculo en vivo para mostrar impacto instantáneo antes de guardar
  const calculoVivo = useMemo(() => {
    return calcularFilaR08({
      fila: raw,
      variante,
      periodo,
      vinculacion: vinculacionViva,
      decisiones,
      parametros,
      conceptosEmpresa,
      segurosEmpresa,
      yaGenerada: filaDb.version_vigente > 0,
      requiereReconfirmacion: false,
    });
  }, [
    raw,
    variante,
    periodo,
    vinculacionViva,
    decisiones,
    parametros,
    conceptosEmpresa,
    segurosEmpresa,
    filaDb.version_vigente,
  ]);

  // Candidatos de la misma empresa ordenados por coincidencia con búsqueda o similitud de apellidos/nombres con el Excel
  const candidatosEmpresa = useMemo(() => {
    const empId = vinculacionViva.empresa?.id ?? vinculacion.empresa?.id ?? null;
    if (!empId) return [];

    const tokensExcel = new Set(
      normalizarTexto(raw.nombre_raw)
        .split(" ")
        .filter((t) => t.length >= 3)
    );
    const docExcelSinCeros = (raw.documento_raw || "").trim().replace(/^0+/, "");
    const q = normalizarTexto(busquedaVinculo);

    return vinculos
      .filter((v) => v.empresa_interna_id === empId)
      .map((v) => {
        const nombreCompleto = `${v.persona.apellidos} ${v.persona.nombres}`.trim();
        const normNom = normalizarTexto(nombreCompleto);
        const normDoc = normalizarTexto(v.persona.numero_documento);

        let scoreSugerencia = 0;
        for (const tk of tokensExcel) {
          if (normNom.includes(tk)) scoreSugerencia += 2;
        }
        if (
          docExcelSinCeros.length >= 5 &&
          v.persona.numero_documento.replace(/^0+/, "").slice(0, 5) ===
            docExcelSinCeros.slice(0, 5)
        ) {
          scoreSugerencia += 3;
        }

        const coincideBusqueda =
          !q || normNom.includes(q) || normDoc.includes(q);

        return {
          vinculo: v,
          nombreCompleto,
          scoreSugerencia,
          coincideBusqueda,
          ocupadoPor: vinculosOcupadosPorOtraFila.get(v.id) || null,
        };
      })
      .filter((item) => item.coincideBusqueda && (q ? true : item.scoreSugerencia > 0))
      .sort((a, b) => {
        if (b.scoreSugerencia !== a.scoreSugerencia) {
          return b.scoreSugerencia - a.scoreSugerencia;
        }
        return a.nombreCompleto.localeCompare(b.nombreCompleto);
      })
      .slice(0, 12);
  }, [
    vinculacionViva.empresa?.id,
    vinculacion.empresa?.id,
    vinculos,
    raw.nombre_raw,
    raw.documento_raw,
    busquedaVinculo,
    vinculosOcupadosPorOtraFila,
  ]);

  if (!open) return null;

  const motivosVinculacion = calculoVivo.motivos_pendientes.filter(
    (m) => m.categoria === "VINCULACION"
  );
  const motivosOperativos = calculoVivo.motivos_pendientes.filter(
    (m) => m.categoria !== "VINCULACION"
  );
  const sinVinculoActivo = vinculacionViva.estado_vinculacion !== "VINCULADO";

  const catalogSusp = {
    ...DEFAULT_CATALOGO_SUSPENSIONES,
    ...parametros.catalogo_suspensiones,
  };

  const licenciasConGoceOpciones = Object.entries(catalogSusp).filter(
    ([, v]) => v.categoria === "CON_GOCE"
  );

  const handleSeleccionarVinculoManual = (v: VinculoMaestro) => {
    setError(null);
    setDecisiones((prev) => ({
      ...prev,
      vinculo_laboral_id_manual: v.id,
      motivo_vinculacion_manual:
        prev.motivo_vinculacion_manual ||
        `Corrección de DNI Excel (${raw.documento_raw || "vacío"}) → Ficha (${v.persona.numero_documento})`,
    }));
  };

  const handleQuitarVinculoManual = () => {
    setDecisiones((prev) => ({
      ...prev,
      vinculo_laboral_id_manual: null,
      motivo_vinculacion_manual: null,
    }));
  };

  const handleAgregarSubsidio = () => {
    const actual = decisiones.subsidios || [];
    const nuevo: DesgloseSubsidio = {
      tipo: "ENFERMEDAD",
      dias: Number(raw.M_subsidio_dias || 0) || 1,
      monto: Number(raw.N_subsidio_monto || 0) || 0,
    };
    setDecisiones({ ...decisiones, subsidios: [...actual, nuevo] });
  };

  const handleAgregarLicenciaGoce = () => {
    const actual = decisiones.licencias_con_goce || [];
    const matchNum = String(raw.Q_lic_con_goce || "").match(/\d+/);
    const nuevo: DesgloseLicenciaGoce = {
      codigo_suspension: String(raw.Q_lic_con_goce || "").toUpperCase().includes("FALLEC")
        ? "32"
        : String(raw.Q_lic_con_goce || "").toUpperCase().includes("PATERN")
          ? "28"
          : "26",
      dias: matchNum ? Number(matchNum[0]) : 1,
    };
    setDecisiones({ ...decisiones, licencias_con_goce: [...actual, nuevo] });
  };

  const handleGuardar = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSaveDecisiones(
        filaDb,
        decisiones,
        motivoAuditoria.trim() ||
          decisiones.motivo_vinculacion_manual ||
          "Revisión y validación manual R08",
        guardarJornadaVigencia
      );
      onClose();
    } catch (e: any) {
      setError(e.message || "Error guardando cambios.");
    } finally {
      setSaving(false);
    }
  };

  const handleReemitir = async () => {
    if (!onReemitirVersion) return;
    if (!reemitirMotivo.trim()) {
      setError("Debe ingresar un motivo obligatorio para emitir una nueva versión autorizada.");
      return;
    }
    setReemitiendo(true);
    setError(null);
    try {
      await onSaveDecisiones(
        filaDb,
        decisiones,
        `Reemisión v${filaDb.version_vigente + 1}: ${reemitirMotivo.trim()}`,
        guardarJornadaVigencia
      );
      await onReemitirVersion(filaDb, reemitirMotivo.trim(), decisiones);
      onClose();
    } catch (e: any) {
      setError(e.message || "Error generando nueva versión.");
    } finally {
      setReemitiendo(false);
    }
  };

  const haySubsidio =
    Boolean(raw.M_subsidio_dias) ||
    Boolean(raw.N_subsidio_monto) ||
    (decisiones.subsidios && decisiones.subsidios.length > 0);
  const hayVacaciones =
    Boolean(raw.O_vacaciones_dias) ||
    Boolean(raw.P_vacaciones_monto) ||
    decisiones.vacaciones_bruto_manual !== undefined ||
    decisiones.vacaciones_dias_manual !== undefined;
  const hayLicGoce =
    Boolean(raw.Q_lic_con_goce) ||
    (decisiones.licencias_con_goce && decisiones.licencias_con_goce.length > 0);
  const hayTextoS = typeof raw.S_fj_permiso === "string" && isNaN(Number(raw.S_fj_permiso));
  const hayTextoR = typeof raw.R_lic_sin_goce === "string" && isNaN(Number(raw.R_lic_sin_goce));

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-4xl h-full shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className={`px-6 py-4 border-b flex items-start justify-between gap-4 ${
            sinVinculoActivo
              ? "bg-red-50 border-red-200"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-slate-900">
                {vinculacionViva.vinculo
                  ? `${vinculacionViva.vinculo.persona.apellidos} ${vinculacionViva.vinculo.persona.nombres}`
                  : filaDb.nombre_excel || "Fila sin nombre"}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-200 text-slate-700">
                Fila Excel #{filaDb.fila_excel}
              </span>
              {sinVinculoActivo ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-600 text-white shadow-xs">
                  <AlertOctagon className="w-3 h-3" /> SIN VÍNCULO EN SISTEMA
                </span>
              ) : (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    calculoVivo.estado === "LISTO"
                      ? "bg-emerald-100 text-emerald-800"
                      : calculoVivo.estado === "GENERADO"
                        ? "bg-blue-100 text-blue-800"
                        : calculoVivo.estado === "CESE_LIQUIDACION"
                          ? "bg-purple-100 text-purple-800"
                          : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {calculoVivo.estado}
                </span>
              )}
              {vinculacionViva.vinculado_manualmente && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                  <Link2 className="w-3 h-3" /> Vinculado manualmente
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600 mt-1 flex flex-wrap gap-3">
              <span>
                Empresa:{" "}
                <strong>{vinculacionViva.empresa?.razon_social || filaDb.empresa_excel}</strong>
              </span>
              <span>
                Doc Excel:{" "}
                <strong className={`font-mono ${sinVinculoActivo ? "text-red-700" : ""}`}>
                  {filaDb.documento_excel || "SIN DOC"}
                </strong>
              </span>
              {vinculacionViva.vinculo &&
                vinculacionViva.vinculo.persona.numero_documento !==
                  (filaDb.documento_excel || "").trim() && (
                  <span>
                    Doc Oficial Sistema:{" "}
                    <strong className="font-mono text-emerald-700">
                      {vinculacionViva.vinculo.persona.numero_documento}
                    </strong>
                  </span>
                )}
              <span>
                Régimen maestro:{" "}
                <strong>
                  {vinculacionViva.vinculo?.persona.sistema_pension_nombre || "No vinculado"}
                </strong>{" "}
                (Excel AL: <code className="font-mono">{raw.AL_afp_codigo || "—"}</code>)
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {vinculacionViva.vinculo && (
              <button
                type="button"
                onClick={() => onOpenPreview(filaDb, decisiones)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
              >
                <Eye className="w-3.5 h-3.5" /> Vista Previa PDF
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
            </div>
          )}

          {/* ALERTA ROJA CRÍTICA: Persona en planilla pero sin vínculo en el sistema */}
          {motivosVinculacion.length > 0 && (
            <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 space-y-2.5 shadow-xs">
              <div className="text-xs font-extrabold text-red-900 flex items-center gap-2 uppercase tracking-wide">
                <AlertOctagon className="w-4 h-4 text-red-600 shrink-0" />
                Alerta Crítica de Vinculación ({motivosVinculacion.length}) · No encontrado en Fichas de Personal
              </div>
              <ul className="space-y-1.5">
                {motivosVinculacion.map((m, idx) => (
                  <li
                    key={idx}
                    className="text-xs text-red-950 bg-white rounded-lg p-3 border border-red-200"
                  >
                    <div className="font-bold text-red-800">
                      [{m.categoria}] {m.mensaje}
                    </div>
                    <div className="text-[11px] text-red-700 mt-1">
                      {m.columna && <span className="mr-2 font-mono font-semibold">Col. {m.columna}</span>}
                      {m.dato_observado && (
                        <span className="mr-2">
                          Dato Excel: <strong className="font-mono">{m.dato_observado}</strong>
                        </span>
                      )}
                      → {m.accion_requerida}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* PANEL DE VINCULACIÓN MANUAL AUTORIZADA (para corregir DNI mal digitado en Excel sin tocar el archivo, o reasignar) */}
          {(sinVinculoActivo ||
            Boolean(decisiones.vinculo_laboral_id_manual) ||
            mostrarBuscadorManual) &&
            vinculacion.empresa && (
              <div
                className={`rounded-xl border p-4 space-y-3 ${
                  sinVinculoActivo
                    ? "border-red-300 bg-red-50/40"
                    : "border-indigo-200 bg-indigo-50/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-indigo-600" />
                      Vinculación Manual con Ficha de Personal ({vinculacion.empresa.razon_social})
                    </h4>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Si el DNI del Excel tiene un error de digitación, seleccione al trabajador real de esta misma empresa. La boleta R08 usará el DNI oficial del sistema y dejará constancia en auditoría. (Si prefiere corregir varios casos en el Excel y volver a importarlo, las filas antiguas se limpiarán automáticamente).
                    </p>
                  </div>
                  {decisiones.vinculo_laboral_id_manual && canOperate && (
                    <button
                      type="button"
                      onClick={handleQuitarVinculoManual}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-red-200 text-red-700 hover:bg-red-50"
                    >
                      <Link2Off className="w-3.5 h-3.5" /> Quitar vínculo manual
                    </button>
                  )}
                </div>

                {decisiones.vinculo_laboral_id_manual && vinculacionViva.vinculo && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <UserCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                      <div>
                        <div className="font-bold text-emerald-950">
                          Vinculado a: {vinculacionViva.vinculo.persona.apellidos}{" "}
                          {vinculacionViva.vinculo.persona.nombres}
                        </div>
                        <div className="text-[11px] text-emerald-800">
                          Doc oficial:{" "}
                          <strong className="font-mono">
                            {vinculacionViva.vinculo.persona.tipo_documento_codigo}{" "}
                            {vinculacionViva.vinculo.persona.numero_documento}
                          </strong>{" "}
                          (reemplaza Doc Excel{" "}
                          <code className="font-mono line-through">
                            {raw.documento_raw || "vacío"}
                          </code>
                          ) · Ingreso: {vinculacionViva.vinculo.fecha_ingreso || "—"} · Estado:{" "}
                          {vinculacionViva.vinculo.estado}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {canOperate && (
                  <div className="space-y-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={busquedaVinculo}
                        onChange={(e) => setBusquedaVinculo(e.target.value)}
                        placeholder={`Buscar trabajador en ${vinculacion.empresa.razon_social} por DNI/CE o apellidos...`}
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-200 focus:outline-none"
                      />
                    </div>

                    {!busquedaVinculo.trim() && candidatosEmpresa.length > 0 && (
                      <div className="text-[11px] font-semibold text-indigo-700 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        Sugerencias en {vinculacion.empresa.razon_social} por coincidencia de apellidos/nombres con &quot;{raw.nombre_raw}&quot;:
                      </div>
                    )}

                    {candidatosEmpresa.length === 0 ? (
                      <div className="text-xs text-slate-500 bg-white/80 border border-dashed border-slate-300 rounded-lg p-3 text-center">
                        {busquedaVinculo.trim()
                          ? `No se encontraron trabajadores en ${vinculacion.empresa.razon_social} para "${busquedaVinculo}". Si la persona aún no ha sido registrada, créela primero en Fichas de Personal.`
                          : `Escriba el DNI correcto o los apellidos del trabajador para buscarlo en ${vinculacion.empresa.razon_social}.`}
                      </div>
                    ) : (
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                        {candidatosEmpresa.map((item) => {
                          const v = item.vinculo;
                          const seleccionado =
                            decisiones.vinculo_laboral_id_manual === v.id;
                          const bloqueado = Boolean(item.ocupadoPor);
                          return (
                            <div
                              key={v.id}
                              className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                                seleccionado
                                  ? "bg-indigo-50"
                                  : bloqueado
                                    ? "bg-slate-50 opacity-60"
                                    : "hover:bg-slate-50"
                              }`}
                            >
                              <div>
                                <div className="font-semibold text-slate-900">
                                  {item.nombreCompleto}
                                  <span className="ml-2 font-mono text-blue-700 font-bold">
                                    {v.persona.tipo_documento_codigo} {v.persona.numero_documento}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  Ingreso: {v.fecha_ingreso || "—"} ·{" "}
                                  {v.persona.sistema_pension_nombre} · Estado: {v.estado}
                                  {item.ocupadoPor && (
                                    <span className="ml-2 text-amber-700 font-semibold">
                                      (Ya asignado a Fila #{item.ocupadoPor.fila_excel})
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={bloqueado || seleccionado}
                                onClick={() => handleSeleccionarVinculoManual(v)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                                  seleccionado
                                    ? "bg-emerald-600 text-white"
                                    : bloqueado
                                      ? "bg-slate-200 text-slate-500 cursor-not-allowed"
                                      : "bg-indigo-600 hover:bg-indigo-700 text-white"
                                }`}
                              >
                                {seleccionado ? "Seleccionado" : "Vincular"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {decisiones.vinculo_laboral_id_manual && (
                      <input
                        type="text"
                        value={decisiones.motivo_vinculacion_manual ?? ""}
                        onChange={(e) =>
                          setDecisiones({
                            ...decisiones,
                            motivo_vinculacion_manual: e.target.value,
                          })
                        }
                        placeholder="Motivo de vinculación manual (ej. Error de tipeo en DNI del Excel)"
                        className="w-full px-3 py-1.5 border border-indigo-200 rounded-lg text-xs bg-white"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

          {!sinVinculoActivo &&
            !decisiones.vinculo_laboral_id_manual &&
            !mostrarBuscadorManual &&
            canOperate && (
              <div className="flex justify-end -mt-3">
                <button
                  type="button"
                  onClick={() => setMostrarBuscadorManual(true)}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1"
                >
                  <Link2 className="w-3 h-3" /> ¿Cambiar vínculo laboral manualmente?
                </button>
              </div>
            )}

          {/* Motivos pendientes operativos (ámbar) */}
          {motivosOperativos.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
              <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5 uppercase">
                <FileWarning className="w-4 h-4 text-amber-600" />
                Pendientes operativos por resolver ({motivosOperativos.length})
              </div>
              <ul className="space-y-1.5">
                {motivosOperativos.map((m, idx) => (
                  <li
                    key={idx}
                    className="text-xs text-amber-900 bg-white/80 rounded-lg p-2.5 border border-amber-200/70"
                  >
                    <div className="font-semibold">
                      [{m.categoria}] {m.mensaje}
                    </div>
                    <div className="text-[11px] text-amber-700 mt-0.5">
                      {m.columna && <span className="mr-2 font-mono">Col. {m.columna}</span>}
                      {m.dato_observado && (
                        <span className="mr-2">
                          Dato: <strong>{m.dato_observado}</strong>
                        </span>
                      )}
                      → {m.accion_requerida}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Origen Excel */}
          <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/70 space-y-2">
            <div className="text-xs font-bold text-slate-700 uppercase">
              Datos de origen en Excel (Fila {raw.fila_excel})
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div><span className="text-slate-500">Ingreso (I):</span> <strong className="font-mono">{raw.fecha_ingreso_raw || "—"}</strong></div>
              <div><span className="text-slate-500">Sueldo ref (X):</span> <strong className="font-mono">{raw.X_sueldo_ref ?? "—"}</strong></div>
              <div><span className="text-slate-500">Días base 30 (W):</span> <strong className="font-mono">{raw.W_dias_base30 ?? "—"}</strong></div>
              <div><span className="text-slate-500">Horario (G):</span> <strong>{raw.horario || "—"}</strong></div>
              <div><span className="text-slate-500">DM (L):</span> <strong className="font-mono">{raw.L_dm ?? "—"}</strong></div>
              <div><span className="text-slate-500">Sub (M/N):</span> <strong className="font-mono">{raw.M_subsidio_dias ?? "—"} / {raw.N_subsidio_monto ?? "—"}</strong></div>
              <div><span className="text-slate-500">Vac (O/P):</span> <strong className="font-mono">{raw.O_vacaciones_dias ?? "—"} / {raw.P_vacaciones_monto ?? "—"}</strong></div>
              <div><span className="text-slate-500">Lic/FJ/FI (Q/R/S/T):</span> <strong className="font-mono">{String(raw.Q_lic_con_goce ?? "—")} / {String(raw.R_lic_sin_goce ?? "—")} / {String(raw.S_fj_permiso ?? "—")} / {String(raw.T_fi ?? "—")}</strong></div>
              <div><span className="text-slate-500">Sanción (U) / Horas (V):</span> <strong className="font-mono">{String(raw.U_sancion ?? "—")} / {String(raw.V_horas_desc ?? "—")}</strong></div>
              <div><span className="text-slate-500">Neto Excel:</span> <strong className="font-mono">S/ {Number(raw.neto_total_excel ?? 0).toFixed(2)}</strong></div>
              <div><span className="text-slate-500">Judicial:</span> <strong className="font-mono">{raw.mandato_judicial ?? "—"}</strong></div>
              <div><span className="text-slate-500">Unidad/Cargo:</span> <strong>{raw.unidad || "—"} / {raw.cargo || "—"}</strong></div>
            </div>
            {(raw.observaciones || raw.motivo_descuento) && (
              <div className="pt-2 border-t border-slate-200 text-xs">
                <span className="font-bold text-slate-600">Observaciones Excel:</span>{" "}
                <span className="text-slate-800">{[raw.observaciones, raw.motivo_descuento].filter(Boolean).join(" | ")}</span>
              </div>
            )}
          </div>

          {/* SECCIÓN A: Subsidios */}
          {(haySubsidio || canOperate) && (
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-800 uppercase">
                  Subsidios (M / N) y Base EsSalud Proporcional
                </h4>
                {canOperate && (
                  <button
                    type="button"
                    onClick={handleAgregarSubsidio}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100"
                  >
                    <Plus className="w-3.5 h-3.5" /> Clasificar subsidio
                  </button>
                )}
              </div>

              {(decisiones.subsidios || []).map((s, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end bg-slate-50 p-2.5 rounded-lg">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block">Tipo</label>
                    <select
                      disabled={!canOperate}
                      value={s.tipo}
                      onChange={(e) => {
                        const copy = [...(decisiones.subsidios || [])];
                        copy[idx] = { ...s, tipo: e.target.value as any };
                        setDecisiones({ ...decisiones, subsidios: copy });
                      }}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                    >
                      <option value="ENFERMEDAD">Enfermedad / Incapacidad (21 / 0916)</option>
                      <option value="MATERNIDAD">Maternidad (22 / 0915)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block">Días</label>
                    <input
                      type="number"
                      min="1"
                      disabled={!canOperate}
                      value={s.dias}
                      onChange={(e) => {
                        const copy = [...(decisiones.subsidios || [])];
                        copy[idx] = { ...s, dias: Number(e.target.value) };
                        setDecisiones({ ...decisiones, subsidios: copy });
                      }}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block">Importe bruto (S/)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!canOperate}
                      value={s.monto}
                      onChange={(e) => {
                        const copy = [...(decisiones.subsidios || [])];
                        copy[idx] = { ...s, monto: Number(e.target.value) };
                        setDecisiones({ ...decisiones, subsidios: copy });
                      }}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </div>
                  {canOperate && (
                    <button
                      type="button"
                      onClick={() => {
                        const copy = (decisiones.subsidios || []).filter((_, i) => i !== idx);
                        setDecisiones({ ...decisiones, subsidios: copy });
                      }}
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}

              {(haySubsidio || calculoVivo.totales.base_afecta_essalud === 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Base EsSalud validada (excepción subsidio / sin base afecta)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!canOperate}
                      value={decisiones.base_essalud_subsidio ?? ""}
                      onChange={(e) =>
                        setDecisiones({
                          ...decisiones,
                          base_essalud_subsidio: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                      placeholder="Base en soles para aplicar 9%"
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </div>
                  {raw.AD_serv_esp_rem && Number(raw.AD_serv_esp_rem) > 0 && haySubsidio && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        ¿Columna AD ({raw.AD_serv_esp_rem}) incluye el subsidio N?
                      </label>
                      <div className="flex items-center gap-3 text-xs pt-1">
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="radio"
                            name="adSub"
                            checked={decisiones.ad_incluye_subsidio === true}
                            onChange={() =>
                              setDecisiones({ ...decisiones, ad_incluye_subsidio: true })
                            }
                          />
                          Sí (restar N de AD)
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="radio"
                            name="adSub"
                            checked={decisiones.ad_incluye_subsidio === false}
                            onChange={() =>
                              setDecisiones({ ...decisiones, ad_incluye_subsidio: false })
                            }
                          />
                          No (independientes)
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SECCIÓN B: Licencias con goce (Q) y textos en S/R */}
          {(hayLicGoce || hayTextoS || hayTextoR || canOperate) && (
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-800 uppercase">
                  Licencias con goce (Q) y aclaración de incidencias (R / S)
                </h4>
                {canOperate && (
                  <button
                    type="button"
                    onClick={handleAgregarLicenciaGoce}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar licencia con goce
                  </button>
                )}
              </div>

              {(decisiones.licencias_con_goce || []).map((lic, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end bg-slate-50 p-2.5 rounded-lg">
                  <div className="md:col-span-2">
                    <label className="text-[11px] font-semibold text-slate-600 block">Motivo SUNAT</label>
                    <select
                      disabled={!canOperate}
                      value={lic.codigo_suspension}
                      onChange={(e) => {
                        const copy = [...(decisiones.licencias_con_goce || [])];
                        copy[idx] = { ...lic, codigo_suspension: e.target.value };
                        setDecisiones({ ...decisiones, licencias_con_goce: copy });
                      }}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                    >
                      {licenciasConGoceOpciones.map(([cod, info]) => (
                        <option key={cod} value={cod}>
                          {cod} · {info.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block">Días</label>
                    <input
                      type="number"
                      min="1"
                      disabled={!canOperate}
                      value={lic.dias}
                      onChange={(e) => {
                        const copy = [...(decisiones.licencias_con_goce || [])];
                        copy[idx] = { ...lic, dias: Number(e.target.value) };
                        setDecisiones({ ...decisiones, licencias_con_goce: copy });
                      }}
                      className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </div>
                  {canOperate && (
                    <button
                      type="button"
                      onClick={() => {
                        const copy = (decisiones.licencias_con_goce || []).filter((_, i) => i !== idx);
                        setDecisiones({ ...decisiones, licencias_con_goce: copy });
                      }}
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}

              {(hayTextoS || hayTextoR) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  {hayTextoS && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Aclarar días numéricos para Col. S (original: &quot;{String(raw.S_fj_permiso)}&quot;)
                      </label>
                      <input
                        type="number"
                        min="0"
                        disabled={!canOperate}
                        value={decisiones.aclaracion_s_dias ?? ""}
                        onChange={(e) =>
                          setDecisiones({
                            ...decisiones,
                            aclaracion_s_dias: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        placeholder="Ej. 7 (o 0 si no es suspensión 05)"
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                      />
                    </div>
                  )}
                  {hayTextoR && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Aclarar días numéricos para Col. R (original: &quot;{String(raw.R_lic_sin_goce)}&quot;)
                      </label>
                      <input
                        type="number"
                        min="0"
                        disabled={!canOperate}
                        value={decisiones.aclaracion_r_dias ?? ""}
                        onChange={(e) =>
                          setDecisiones({
                            ...decisiones,
                            aclaracion_r_dias: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SECCIÓN C: Vacaciones pagadas aparte */}
          {hayVacaciones && (
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h4 className="text-xs font-bold text-slate-800 uppercase">
                Vacaciones (O / P → 0118 y Suspensión 23)
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Días de vacaciones (Excel O: {raw.O_vacaciones_dias ?? "0"})
                  </label>
                  <input
                    type="number"
                    min="0"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_dias_manual ?? raw.O_vacaciones_dias ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_dias_manual: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Bruto vacacional 0118 (Excel P: {raw.P_vacaciones_monto ?? "vacío"})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_bruto_manual ?? raw.P_vacaciones_monto ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_bruto_manual: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                  />
                </div>
                <div className="flex items-center pt-5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canOperate}
                      checked={Boolean(decisiones.vacaciones_deducciones_validadas)}
                      onChange={(e) =>
                        setDecisiones({
                          ...decisiones,
                          vacaciones_deducciones_validadas: e.target.checked,
                        })
                      }
                    />
                    Deducciones/aportes vacacionales validados
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block">Ajuste ONP (0607)</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_ajuste_onp ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_ajuste_onp: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block">Ajuste Com. AFP</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_ajuste_afp_com ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_ajuste_afp_com: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block">Ajuste Prima AFP</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_ajuste_afp_prima ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_ajuste_afp_prima: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block">Ajuste Aporte AFP</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_ajuste_afp_aporte ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_ajuste_afp_aporte: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block">Ajuste 5ta Cat.</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!canOperate}
                    value={decisiones.vacaciones_ajuste_quinta ?? ""}
                    onChange={(e) =>
                      setDecisiones({
                        ...decisiones,
                        vacaciones_ajuste_quinta: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-mono"
                  />
                </div>
              </div>
              <input
                type="text"
                disabled={!canOperate}
                value={decisiones.vacaciones_nota_conciliacion ?? ""}
                onChange={(e) =>
                  setDecisiones({ ...decisiones, vacaciones_nota_conciliacion: e.target.value })
                }
                placeholder="Nota de conciliación (ej. Vacaciones abonadas aparte en quincena)"
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          )}

          {/* SECCIÓN D: Jornada y Días */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase">
              Jornada Ordinaria y Días del Periodo
            </h4>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Jornada diaria (h/día)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="24"
                  disabled={!canOperate}
                  value={
                    decisiones.jornada_diaria_override ??
                    calculoVivo.jornada.jornada_diaria_aplicada ??
                    ""
                  }
                  onChange={(e) =>
                    setDecisiones({
                      ...decisiones,
                      jornada_diaria_override: e.target.value === "" ? null : Number(e.target.value),
                      jornada_confirmada: true,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Días laborados
                </label>
                <input
                  type="number"
                  min="0"
                  max="31"
                  disabled={!canOperate}
                  value={
                    decisiones.dias_laborados_override ??
                    calculoVivo.jornada.dias_laborados
                  }
                  onChange={(e) =>
                    setDecisiones({
                      ...decisiones,
                      dias_laborados_override: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Horas ordinarias
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!canOperate}
                  value={
                    decisiones.horas_ordinarias_override ??
                    calculoVivo.jornada.horas_ordinarias ??
                    0
                  }
                  onChange={(e) =>
                    setDecisiones({
                      ...decisiones,
                      horas_ordinarias_override: e.target.value === "" ? null : Number(e.target.value),
                      jornada_confirmada: true,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Minutos ordinarios
                </label>
                <input
                  type="number"
                  min="0"
                  max="59"
                  disabled={!canOperate}
                  value={
                    decisiones.minutos_ordinarios_override ??
                    calculoVivo.jornada.minutos_ordinarios
                  }
                  onChange={(e) =>
                    setDecisiones({
                      ...decisiones,
                      minutos_ordinarios_override: e.target.value === "" ? null : Number(e.target.value),
                      jornada_confirmada: true,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                />
              </div>
            </div>
            {canOperate && (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(decisiones.jornada_confirmada)}
                    onChange={(e) =>
                      setDecisiones({ ...decisiones, jornada_confirmada: e.target.checked })
                    }
                  />
                  Confirmar jornada calculada para este mes
                </label>
                {vinculacionViva.vinculo && (
                  <label className="inline-flex items-center gap-1.5 text-blue-700 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={guardarJornadaVigencia}
                      onChange={(e) => setGuardarJornadaVigencia(e.target.checked)}
                    />
                    Guardar jornada diaria en maestro con vigencia desde este periodo
                  </label>
                )}
              </div>
            )}
          </div>

          {/* SECCIÓN E: Cese y Conciliación / Consistencia */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase">
              Confirmación de Cese, Régimen y Conciliación de Neto
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-semibold text-slate-700">
                  Estado de cese del periodo
                  {calculoVivo.posible_cese_detectado && (
                    <span className="ml-1.5 text-rose-600">
                      ({calculoVivo.terminos_cese_encontrados.join(", ")})
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="ceseOpt"
                      disabled={!canOperate}
                      checked={decisiones.cese_confirmado === false}
                      onChange={() => setDecisiones({ ...decisiones, cese_confirmado: false })}
                    />
                    Emitir en lote ordinario (no cesado)
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-purple-700 font-semibold">
                    <input
                      type="radio"
                      name="ceseOpt"
                      disabled={!canOperate}
                      checked={decisiones.cese_confirmado === true}
                      onChange={() => setDecisiones({ ...decisiones, cese_confirmado: true })}
                    />
                    Confirmar cese (Pendiente de liquidación)
                  </label>
                </div>
                {vinculacionViva.vinculo && onOpenLiquidacion && (
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600">
                      {decisiones.liquidacion_aprobada
                        ? `✓ Liquidación v${decisiones.liquidacion_aprobada.version} integrada (S/ ${decisiones.liquidacion_aprobada.neto_liquidacion.toFixed(2)})`
                        : "Calcule la liquidación para emitir su PDF y su Boleta R08 en BAJA."}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenLiquidacion(filaDb)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-purple-600 hover:bg-purple-700 text-white shrink-0"
                    >
                      <Calculator className="w-3 h-3" />
                      {decisiones.liquidacion_aprobada ? "Ver / Recalcular Liq." : "Calcular Liquidación"}
                    </button>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canOperate}
                    checked={Boolean(decisiones.regimen_pension_revisado)}
                    onChange={(e) =>
                      setDecisiones({ ...decisiones, regimen_pension_revisado: e.target.checked })
                    }
                  />
                  Régimen pensionario revisado / confirmado para este mes
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canOperate}
                    checked={Boolean(decisiones.diferencia_neto_autorizada)}
                    onChange={(e) =>
                      setDecisiones({ ...decisiones, diferencia_neto_autorizada: e.target.checked })
                    }
                  />
                  Autorizar diferencia de neto con sustento
                </label>
                {decisiones.diferencia_neto_autorizada && (
                  <input
                    type="text"
                    disabled={!canOperate}
                    value={decisiones.motivo_diferencia_neto ?? ""}
                    onChange={(e) =>
                      setDecisiones({ ...decisiones, motivo_diferencia_neto: e.target.value })
                    }
                    placeholder="Motivo de conciliación (obligatorio)"
                    className="w-full px-2 py-1 border border-slate-200 rounded text-xs bg-white"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Vista previa numérica de líneas calculadas R08 */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-900 text-white text-xs font-bold flex items-center justify-between">
              <span>Resumen Calculado R08 (en vivo)</span>
              <span className="font-mono">
                Neto R08: S/ {calculoVivo.totales.neto_boleta.toFixed(2)} | Excel: S/{" "}
                {calculoVivo.totales.neto_excel.toFixed(2)} | Dif: S/{" "}
                {calculoVivo.totales.diferencia_neto.toFixed(2)}
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {calculoVivo.lineas.map((l) => (
                <div
                  key={`${l.seccion}-${l.codigo}`}
                  className="px-4 py-2 flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-700 w-10">{l.codigo}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                      {l.seccion.replace("_", " ")}
                    </span>
                    <span className="text-slate-800">{l.concepto}</span>
                  </div>
                  <div className="font-mono font-semibold text-slate-900">
                    S/ {l.importe.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Reemisión autorizada si ya fue generada */}
          {filaDb.version_vigente > 0 && canOperate && onReemitirVersion && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2">
              <div className="text-xs font-bold text-blue-900">
                Boleta ya emitida (Versión vigente v{filaDb.version_vigente})
              </div>
              <p className="text-xs text-blue-800">
                Una corrección posterior genera una nueva versión autorizada (v{filaDb.version_vigente + 1}) conservando intacta la versión anterior en el historial.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={reemitirMotivo}
                  onChange={(e) => setReemitirMotivo(e.target.value)}
                  placeholder="Motivo de corrección para nueva versión autorizada..."
                  className="flex-1 px-3 py-1.5 border border-blue-200 rounded-lg text-xs bg-white"
                />
                <button
                  type="button"
                  disabled={reemitiendo || calculoVivo.estado === "PENDIENTE"}
                  onClick={handleReemitir}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reemitiendo ? "animate-spin" : ""}`} />
                  Emitir v{filaDb.version_vigente + 1}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          {canOperate ? (
            <input
              type="text"
              value={motivoAuditoria}
              onChange={(e) => setMotivoAuditoria(e.target.value)}
              placeholder="Nota de auditoría del cambio (opcional)..."
              className="flex-1 min-w-[200px] px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
            />
          ) : (
            <span className="text-xs text-slate-500">Modo solo lectura (Gerencia)</span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-white"
            >
              Cerrar
            </button>
            {canOperate && (
              <button
                type="button"
                disabled={saving}
                onClick={handleGuardar}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
              >
                {saving ? (
                  "Guardando..."
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" /> Guardar y Revalidar fila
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
