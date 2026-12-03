import React, { useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  Building2,
  Check,
  CheckCircle2,
  Download,
  Edit2,
  FileSpreadsheet,
  History,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "../utils/supabase";
import {
  calculateNormalizedPrices,
  DEFAULT_IGV_RATE,
  formatCurrencyPEN,
  ProductoProveedor,
  upsertProductSupplierWithAudit,
} from "../utils/pricingUtils";
import {
  ProveedorSearchSelect,
  QuickCreateProveedorModal,
} from "./ProveedorSearchSelect";

interface ProductoProveedoresModalProps {
  producto: any;
  proveedores: any[];
  userId?: number | null;
  canWrite: boolean;
  onClose: () => void;
  onUpdated: () => void;
}

export function ProductoProveedoresModal({
  producto,
  proveedores,
  userId,
  canWrite,
  onClose,
  onUpdated,
}: ProductoProveedoresModalProps) {
  const [tariffs, setTariffs] = useState<ProductoProveedor[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add/Edit form state
  const [editingTariff, setEditingTariff] = useState<ProductoProveedor | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [proveedorId, setProveedorId] = useState<string>("");
  const [nombreProveedor, setNombreProveedor] = useState<string>("");
  const [skuProveedor, setSkuProveedor] = useState<string>("");
  const [precioUnitario, setPrecioUnitario] = useState<string>("");
  const [incluyeIgv, setIncluyeIgv] = useState<boolean>(true);
  const [esPreferido, setEsPreferido] = useState<boolean>(false);
  const [activo, setActivo] = useState<boolean>(true);
  const [motivoCambio, setMotivoCambio] = useState<string>("");

  // Price history timeline state
  const [historyProveedorId, setHistoryProveedorId] = useState<number | null>(null);
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [localProveedores, setLocalProveedores] = useState<any[]>(proveedores);
  const [quickCreateName, setQuickCreateName] = useState<string | null>(null);

  useEffect(() => {
    setLocalProveedores(proveedores);
  }, [proveedores]);

  const loadTariffs = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: dbErr } = await supabase
        .from("producto_proveedores")
        .select(`
          *,
          proveedores (id, ruc, razon_social, activo)
        `)
        .eq("producto_id", producto.id)
        .order("es_preferido", { ascending: false })
        .order("precio_con_igv", { ascending: true });

      if (dbErr) throw dbErr;
      setTariffs((data || []) as ProductoProveedor[]);
    } catch (err: any) {
      console.error("Error loading producto_proveedores:", err);
      setError(
        err.message ||
          "No se pudieron cargar las tarifas. Verifica que se haya ejecutado la migración SQL de precios."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTariffs();
  }, [producto.id]);

  const loadHistory = async (provId: number) => {
    if (historyProveedorId === provId) {
      setHistoryProveedorId(null);
      setHistoryRows([]);
      return;
    }
    setHistoryProveedorId(provId);
    setLoadingHistory(true);
    try {
      const { data, error: histErr } = await supabase
        .from("auditoria_precios")
        .select(`
          *,
          usuarios (id, nombres, apellidos, username),
          requerimientos (id, codigo)
        `)
        .eq("producto_id", producto.id)
        .eq("proveedor_id", provId)
        .order("creado_en", { ascending: false })
        .limit(30);

      if (histErr) throw histErr;
      setHistoryRows(data || []);
    } catch (err: any) {
      console.error("Error loading price history:", err);
      setError(err.message || "Error al cargar el historial de precios.");
    } finally {
      setLoadingHistory(false);
    }
  };

  const openAddForm = () => {
    setEditingTariff(null);
    setProveedorId("");
    setNombreProveedor(producto.nombre || "");
    setSkuProveedor("");
    setPrecioUnitario("");
    setIncluyeIgv(true);
    setEsPreferido(tariffs.length === 0);
    setActivo(true);
    setMotivoCambio("Registro inicial de tarifa de proveedor");
    setError(null);
    setSuccess(null);
    setShowForm(true);
  };

  const openEditForm = (t: ProductoProveedor) => {
    setEditingTariff(t);
    setProveedorId(String(t.proveedor_id));
    setNombreProveedor(t.nombre_producto_proveedor || producto.nombre || "");
    setSkuProveedor(t.sku_proveedor || "");
    setPrecioUnitario(String(Number(t.precio_unitario || 0)));
    setIncluyeIgv(t.incluye_igv !== false);
    setEsPreferido(!!t.es_preferido);
    setActivo(t.activo !== false);
    setMotivoCambio("");
    setError(null);
    setSuccess(null);
    setShowForm(true);
  };

  const priceChangedComparedToEditing = (() => {
    if (!editingTariff) return false;
    const newPrice = Number(precioUnitario);
    const oldPrice = Number(editingTariff.precio_unitario || 0);
    return (
      Math.abs(newPrice - oldPrice) > 0.0001 ||
      Boolean(incluyeIgv) !== Boolean(editingTariff.incluye_igv)
    );
  })();

  const previewPrices = calculateNormalizedPrices(
    Number(precioUnitario || 0),
    incluyeIgv,
    DEFAULT_IGV_RATE
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!proveedorId) {
      setError("Selecciona un proveedor.");
      return;
    }
    const parsedPrice = parseFloat(precioUnitario);
    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      setError("Ingresa un precio unitario válido mayor a 0.");
      return;
    }
    if (editingTariff && priceChangedComparedToEditing && !motivoCambio.trim()) {
      setError("Debes indicar el motivo del cambio de precio para la auditoría.");
      return;
    }

    setSaving(true);
    try {
      await upsertProductSupplierWithAudit({
        productoId: producto.id,
        proveedorId: Number(proveedorId),
        nombreProductoProveedor: nombreProveedor.trim() || producto.nombre,
        skuProveedor: skuProveedor.trim() || null,
        precioUnitario: parsedPrice,
        incluyeIgv,
        tasaIgv: DEFAULT_IGV_RATE,
        esPreferido,
        activo,
        origen: "CATALOGO",
        motivo:
          motivoCambio.trim() ||
          (editingTariff
            ? "Actualización de datos de proveedor"
            : "Registro inicial de tarifa de proveedor"),
        usuarioId: userId ?? null,
      });

      setShowForm(false);
      setEditingTariff(null);
      setSuccess("Tarifa guardada y auditada correctamente.");
      await loadTariffs();
      if (historyProveedorId === Number(proveedorId)) {
        setHistoryProveedorId(null);
        await loadHistory(Number(proveedorId));
      }
      onUpdated();
    } catch (err: any) {
      console.error("Error saving tariff:", err);
      setError(err.message || "Error al guardar la tarifa del proveedor.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTariff = async (t: ProductoProveedor) => {
    if (
      !window.confirm(
        `¿Quitar al proveedor "${t.proveedores?.razon_social || ""}" de este producto? El historial de auditoría se conservará intacto.`
      )
    ) {
      return;
    }
    try {
      const { error: delErr } = await supabase
        .from("producto_proveedores")
        .delete()
        .eq("id", t.id);
      if (delErr) throw delErr;
      await loadTariffs();
      onUpdated();
    } catch (err: any) {
      setError(err.message || "No se pudo eliminar la relación del proveedor.");
    }
  };

  const availableProveedores = localProveedores.filter(
    (prov) =>
      editingTariff?.proveedor_id === prov.id ||
      !tariffs.some((t) => t.proveedor_id === prov.id)
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-blue-600 block">
              Tarifario Multi-Proveedor y Equivalencias
            </span>
            <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-blue-600" />
              {producto.nombre}
              {producto.sku && (
                <span className="text-xs font-mono font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                  {producto.sku}
                </span>
              )}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* Top Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-slate-500">
              Registra cómo llama cada proveedor a este producto maestro y su precio vigente.
              Los cambios de precio se auditan automáticamente.
            </p>
            {canWrite && !showForm && (
              <button
                onClick={openAddForm}
                className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-blue-700 transition-colors shrink-0"
              >
                <Plus className="w-4 h-4" />
                Agregar Proveedor
              </button>
            )}
          </div>

          {/* Add / Edit Form */}
          {showForm && canWrite && (
            <form
              onSubmit={handleSubmit}
              className="bg-slate-50 border border-blue-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <h4 className="text-sm font-bold text-slate-800">
                  {editingTariff
                    ? `Editar tarifa: ${editingTariff.proveedores?.razon_social}`
                    : "Vincular nuevo proveedor"}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingTariff(null);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-700 font-semibold"
                >
                  Cancelar
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Proveedor *
                  </label>
                  <ProveedorSearchSelect
                    value={proveedorId}
                    disabled={!!editingTariff}
                    compact={false}
                    placeholder="Buscar proveedor por nombre o RUC..."
                    options={availableProveedores.map((prov) => ({
                      id: prov.id,
                      ruc: prov.ruc,
                      razon_social: prov.razon_social,
                    }))}
                    onChange={(nextId) => setProveedorId(nextId)}
                    onQuickCreate={
                      editingTariff ? undefined : (initialName) => setQuickCreateName(initialName || "")
                    }
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Nombre comercial en este proveedor
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Lejía Clorox Tradicional Galón"
                    value={nombreProveedor}
                    onChange={(e) => setNombreProveedor(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    SKU / Código del Proveedor (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. PRV-LEJ-01"
                    value={skuProveedor}
                    onChange={(e) => setSkuProveedor(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Precio Unitario (S/) *
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      value={precioUnitario}
                      onChange={(e) => setPrecioUnitario(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Condición IGV (18%)
                    </label>
                    <select
                      value={incluyeIgv ? "SI" : "NO"}
                      onChange={(e) => setIncluyeIgv(e.target.value === "SI")}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-semibold"
                    >
                      <option value="SI">Incluye IGV</option>
                      <option value="NO">Sin IGV (+18%)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Live IGV Normalization Preview */}
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 font-medium">
                  Cálculo normalizado automático (IGV 18%):
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  <span>
                    Sin IGV:{" "}
                    <strong className="text-slate-800">
                      {formatCurrencyPEN(previewPrices.precioSinIgv, 2)}
                    </strong>
                  </span>
                  <span>
                    IGV:{" "}
                    <strong className="text-slate-600">
                      {formatCurrencyPEN(previewPrices.montoIgv, 2)}
                    </strong>
                  </span>
                  <span>
                    Con IGV:{" "}
                    <strong className="text-blue-700">
                      {formatCurrencyPEN(previewPrices.precioConIgv, 2)}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                <div className="flex items-center gap-5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={esPreferido}
                      onChange={(e) => setEsPreferido(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Proveedor preferido (default)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activo}
                      onChange={(e) => setActivo(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    Tarifa activa
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Motivo del cambio{" "}
                    {editingTariff && priceChangedComparedToEditing ? (
                      <span className="text-red-600">* (Obligatorio para auditoría)</span>
                    ) : (
                      "(Opcional)"
                    )}
                  </label>
                  <input
                    type="text"
                    required={Boolean(editingTariff && priceChangedComparedToEditing)}
                    placeholder="Ej. Nueva cotización proveedor, ajuste de mercado..."
                    value={motivoCambio}
                    onChange={(e) => setMotivoCambio(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingTariff(null);
                  }}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  {saving ? "Guardando..." : "Guardar Tarifa"}
                </button>
              </div>
            </form>
          )}

          {/* Tariffs Table */}
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
              <span className="text-xs font-medium">Cargando proveedores y tarifas...</span>
            </div>
          ) : tariffs.length === 0 ? (
            <div className="py-12 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-2">
              <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-600">
                Este producto aún no tiene proveedores con tarifa registrada
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Agrega al menos un proveedor aquí o déjalo para que Logística lo complete
                automáticamente al aprobar el primer pedido (Modo Mes 1).
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="px-4 py-3">Proveedor</th>
                    <th className="px-4 py-3">Nombre en Proveedor</th>
                    <th className="px-4 py-3 text-right">Precio Origen</th>
                    <th className="px-4 py-3 text-right">Sin IGV</th>
                    <th className="px-4 py-3 text-right">Con IGV</th>
                    <th className="px-4 py-3 text-center">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tariffs.map((t) => (
                    <React.Fragment key={t.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-800 flex items-center gap-1.5">
                            {t.es_preferido && (
                              <Star
                                className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0"
                                title="Proveedor preferido"
                              />
                            )}
                            <span>{t.proveedores?.razon_social || `Prov #${t.proveedor_id}`}</span>
                          </div>
                          {t.proveedores?.ruc && (
                            <span className="text-[10px] font-mono text-slate-400">
                              RUC: {t.proveedores.ruc}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-700">
                            {t.nombre_producto_proveedor || producto.nombre}
                          </div>
                          {t.sku_proveedor && (
                            <span className="text-[10px] font-mono text-slate-400">
                              SKU Prov: {t.sku_proveedor}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="font-bold text-slate-900">
                            {formatCurrencyPEN(t.precio_unitario)}
                          </div>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                              t.incluye_igv
                                ? "bg-blue-50 text-blue-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {t.incluye_igv ? "Inc. IGV" : "+ IGV"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-600">
                          {formatCurrencyPEN(t.precio_sin_igv)}
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold text-indigo-700">
                          {formatCurrencyPEN(t.precio_con_igv)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              t.activo
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {t.activo ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => loadHistory(t.proveedor_id)}
                              className={`p-1.5 rounded transition-colors ${
                                historyProveedorId === t.proveedor_id
                                  ? "bg-indigo-100 text-indigo-700"
                                  : "text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                              }`}
                              title="Ver historial de precios"
                            >
                              <History className="w-4 h-4" />
                            </button>
                            {canWrite && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(t)}
                                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                                  title="Editar tarifa"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTariff(t)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                  title="Quitar proveedor"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Inline History Timeline */}
                      {historyProveedorId === t.proveedor_id && (
                        <tr>
                          <td colSpan={7} className="bg-slate-50/90 px-5 py-4 border-t border-slate-100">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider flex items-center gap-1.5">
                                <History className="w-3.5 h-3.5" />
                                Historial auditado de precios ({t.proveedores?.razon_social})
                              </span>
                            </div>
                            {loadingHistory ? (
                              <div className="text-xs text-slate-400 py-3">
                                Cargando historial...
                              </div>
                            ) : historyRows.length === 0 ? (
                              <div className="text-xs text-slate-400 py-2">
                                Sin registros de historial aún.
                              </div>
                            ) : (
                              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                                {historyRows.map((h) => {
                                  const varPct = Number(h.variacion_porcentaje || 0);
                                  const isUp = varPct > 0;
                                  const isDown = varPct < 0;
                                  return (
                                    <div
                                      key={h.id}
                                      className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px]"
                                    >
                                      <div className="space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-bold text-slate-700">
                                            {new Date(h.creado_en).toLocaleString("es-PE")}
                                          </span>
                                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                                            {h.origen}
                                          </span>
                                          {h.requerimientos?.codigo && (
                                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-mono text-[10px]">
                                              {h.requerimientos.codigo}
                                            </span>
                                          )}
                                          {h.vigente_hasta === null && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px]">
                                              VIGENTE
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-slate-500">
                                          {h.motivo || "Sin motivo especificado"}{" "}
                                          {h.usuarios && (
                                            <span className="text-slate-400">
                                              · por {h.usuarios.nombres} {h.usuarios.apellidos}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-3 shrink-0">
                                        <div className="text-right">
                                          {h.precio_con_igv_anterior != null ? (
                                            <span className="text-slate-400 line-through mr-1.5">
                                              {formatCurrencyPEN(h.precio_con_igv_anterior)}
                                            </span>
                                          ) : null}
                                          <span className="font-extrabold text-slate-900">
                                            {formatCurrencyPEN(h.precio_con_igv_nuevo)}
                                          </span>
                                          <span className="text-[10px] text-slate-400 ml-1">
                                            (c/IGV)
                                          </span>
                                        </div>
                                        {h.tipo_evento === "ACTUALIZACION" && (
                                          <span
                                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                              isUp
                                                ? "bg-red-50 text-red-700"
                                                : isDown
                                                ? "bg-emerald-50 text-emerald-700"
                                                : "bg-slate-100 text-slate-600"
                                            }`}
                                          >
                                            {isUp ? (
                                              <TrendingUp className="w-3 h-3" />
                                            ) : isDown ? (
                                              <TrendingDown className="w-3 h-3" />
                                            ) : null}
                                            {isUp ? "+" : ""}
                                            {varPct.toFixed(2)}%
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold hover:bg-slate-900 transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>

      {quickCreateName !== null && (
        <QuickCreateProveedorModal
          initialName={quickCreateName}
          onClose={() => setQuickCreateName(null)}
          onCreated={(created) => {
            setLocalProveedores((prev) => {
              const exists = prev.some((p) => p.id === created.id);
              const next = exists ? prev : [...prev, created];
              return next.sort((a, b) => a.razon_social.localeCompare(b.razon_social));
            });
            setProveedorId(String(created.id));
            setQuickCreateName(null);
            onUpdated();
          }}
        />
      )}
    </div>
  );
}

interface TarifarioExcelModalProps {
  productos: any[];
  proveedores: any[];
  userId?: number | null;
  canWrite: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function TarifarioExcelModal({
  productos,
  proveedores,
  userId,
  canWrite,
  onClose,
  onImported,
}: TarifarioExcelModalProps) {
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [errors, setErrors] = useState<string[]>([]);
  const [summary, setSummary] = useState<{ processed: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleDownloadTemplate = () => {
    const headers = [
      "SKU Producto Maestro",
      "Nombre Producto Maestro (Ref)",
      "Proveedor (RUC o Razón Social)",
      "Nombre en Proveedor",
      "SKU Proveedor",
      "Precio Unitario",
      "Incluye IGV (SI/NO)",
      "Es Preferido (SI/NO)",
      "Motivo Cambio",
    ];
    const sample1 = [
      productos[0]?.sku || "INS-LEJ-GAL",
      productos[0]?.nombre || "Lejía 1 Galón",
      proveedores[0]?.ruc || "20123456789",
      "Lejía Clorox Tradicional Galón",
      "CLX-001",
      "12.00",
      "SI",
      "SI",
      "Carga inicial lista de precios",
    ];
    const sample2 = [
      productos[0]?.sku || "INS-LEJ-GAL",
      productos[0]?.nombre || "Lejía 1 Galón",
      proveedores[1]?.razon_social || "Distribuidora B S.A.C.",
      "Hipoclorito de Sodio Industrial 1G",
      "HIP-GAL",
      "15.00",
      "NO",
      "NO",
      "Carga inicial lista de precios",
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, sample1, sample2]);
    XLSX.utils.book_append_sheet(wb, ws, "Tarifario_Proveedores");

    const refHeaders = ["SKU Maestro", "Producto Maestro", "RUC Proveedor", "Razón Social Proveedor"];
    const maxLen = Math.max(productos.length, proveedores.length);
    const refRows: any[][] = [];
    for (let i = 0; i < maxLen; i++) {
      refRows.push([
        productos[i]?.sku || "",
        productos[i]?.nombre || "",
        proveedores[i]?.ruc || "",
        proveedores[i]?.razon_social || "",
      ]);
    }
    const wsRef = XLSX.utils.aoa_to_sheet([refHeaders, ...refRows]);
    XLSX.utils.book_append_sheet(wb, wsRef, "Referencias");

    XLSX.writeFile(wb, "plantilla_tarifario_proveedores.xlsx");
  };

  const handleExportCurrentTariffs = async () => {
    try {
      const { data, error } = await supabase
        .from("producto_proveedores")
        .select(`
          *,
          productos (sku, nombre),
          proveedores (ruc, razon_social)
        `)
        .order("producto_id", { ascending: true });
      if (error) throw error;

      const headers = [
        "SKU Producto Maestro",
        "Nombre Producto Maestro (Ref)",
        "Proveedor (RUC o Razón Social)",
        "Nombre en Proveedor",
        "SKU Proveedor",
        "Precio Unitario",
        "Incluye IGV (SI/NO)",
        "Precio Sin IGV",
        "Precio Con IGV",
        "Es Preferido (SI/NO)",
        "Activo (SI/NO)",
      ];
      const rows = (data || []).map((row: any) => [
        row.productos?.sku || "",
        row.productos?.nombre || "",
        row.proveedores?.ruc || row.proveedores?.razon_social || "",
        row.nombre_producto_proveedor || "",
        row.sku_proveedor || "",
        Number(row.precio_unitario || 0).toFixed(2),
        row.incluye_igv ? "SI" : "NO",
        Number(row.precio_sin_igv || 0).toFixed(2),
        Number(row.precio_con_igv || 0).toFixed(2),
        row.es_preferido ? "SI" : "NO",
        row.activo ? "SI" : "NO",
      ]);

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      XLSX.utils.book_append_sheet(wb, ws, "Tarifario_Proveedores");
      XLSX.writeFile(wb, "tarifario_proveedores_vigente.xlsx");
    } catch (err: any) {
      setErrors([err.message || "Error al exportar tarifario vigente."]);
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excelFile) return;

    setImporting(true);
    setErrors([]);
    setSummary(null);

    try {
      const buffer = await excelFile.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const sheetName = wb.SheetNames[0];
      const sheet = wb.Sheets[sheetName];
      const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      if (rows.length === 0) {
        setErrors(["El archivo Excel no contiene filas para importar."]);
        setImporting(false);
        return;
      }

      const rowErrors: string[] = [];
      let processed = 0;
      setProgress({ current: 0, total: rows.length });

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const rowNum = idx + 2;
        setProgress({ current: idx + 1, total: rows.length });

        const skuVal = String(row["SKU Producto Maestro"] || "").trim();
        const prodNameVal = String(row["Nombre Producto Maestro (Ref)"] || "").trim();
        const provRef = String(row["Proveedor (RUC o Razón Social)"] || "").trim();
        const nombreProv = String(row["Nombre en Proveedor"] || "").trim();
        const skuProv = String(row["SKU Proveedor"] || "").trim();
        const precioRaw = String(row["Precio Unitario"] || "").replace(",", ".").trim();
        const igvStr = String(row["Incluye IGV (SI/NO)"] || "SI").trim().toUpperCase();
        const prefStr = String(row["Es Preferido (SI/NO)"] || "NO").trim().toUpperCase();
        const motivo =
          String(row["Motivo Cambio"] || "").trim() || "Importación masiva Excel de tarifario";

        if (!skuVal && !prodNameVal && !provRef) continue;

        const producto = productos.find(
          (p) =>
            (skuVal && String(p.sku || "").trim().toLowerCase() === skuVal.toLowerCase()) ||
            (prodNameVal && String(p.nombre || "").trim().toLowerCase() === prodNameVal.toLowerCase())
        );
        if (!producto) {
          rowErrors.push(`Fila ${rowNum}: No se encontró el producto maestro ("${skuVal || prodNameVal}").`);
          continue;
        }

        const proveedor = proveedores.find(
          (pr) =>
            String(pr.ruc || "").trim().toLowerCase() === provRef.toLowerCase() ||
            String(pr.razon_social || "").trim().toLowerCase() === provRef.toLowerCase()
        );
        if (!proveedor) {
          rowErrors.push(`Fila ${rowNum}: No se encontró el proveedor ("${provRef}").`);
          continue;
        }

        const precioNum = parseFloat(precioRaw);
        if (isNaN(precioNum) || precioNum <= 0) {
          rowErrors.push(`Fila ${rowNum}: Precio unitario inválido ("${precioRaw}").`);
          continue;
        }

        const incluyeIgv = igvStr !== "NO" && igvStr !== "FALSE" && igvStr !== "0";
        const esPreferido = prefStr === "SI" || prefStr === "SÍ" || prefStr === "TRUE" || prefStr === "1";

        try {
          await upsertProductSupplierWithAudit({
            productoId: producto.id,
            proveedorId: proveedor.id,
            nombreProductoProveedor: nombreProv || producto.nombre,
            skuProveedor: skuProv || null,
            precioUnitario: precioNum,
            incluyeIgv,
            esPreferido,
            activo: true,
            origen: "EXCEL",
            motivo,
            usuarioId: userId ?? null,
          });
          processed++;
        } catch (dbErr: any) {
          rowErrors.push(`Fila ${rowNum}: ${dbErr.message || "Error al guardar en BD."}`);
        }
      }

      setErrors(rowErrors);
      setSummary({ processed });
      if (processed > 0) {
        onImported();
      }
    } catch (err: any) {
      setErrors([err.message || "No se pudo leer el archivo Excel."]);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 block">
              Carga Masiva con Auditoría
            </span>
            <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
              Tarifarios por Proveedor (Excel)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-xl text-xs font-bold hover:bg-indigo-100 transition-colors"
            >
              <Download className="w-4 h-4" />
              Descargar Plantilla Tarifario
            </button>
            <button
              type="button"
              onClick={handleExportCurrentTariffs}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-bold hover:bg-emerald-100 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Exportar Tarifario Vigente
            </button>
          </div>

          {canWrite && (
            <form onSubmit={handleImport} className="space-y-4 border-t border-slate-100 pt-4">
              <p className="text-xs text-slate-500">
                Sube el Excel con las listas de precios de tus proveedores. Cada precio nuevo o
                modificado se registra automáticamente en <strong>Auditoría de Precios</strong> con
                origen <code>EXCEL</code>.
              </p>

              <div
                onClick={() => fileRef.current?.click()}
                className="border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-xl p-6 text-center cursor-pointer transition-colors bg-slate-50/50"
              >
                <Upload className="w-7 h-7 text-indigo-500 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">
                  {excelFile ? excelFile.name : "Haz clic para seleccionar un archivo .xlsx"}
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    setExcelFile(e.target.files?.[0] || null);
                    setErrors([]);
                    setSummary(null);
                  }}
                />
              </div>

              {importing && (
                <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3 text-xs font-bold text-indigo-800 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Importando tarifas y registrando auditoría...
                  </span>
                  <span>
                    {progress.current} / {progress.total}
                  </span>
                </div>
              )}

              {summary && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Se procesaron {summary.processed} tarifas correctamente.</span>
                </div>
              )}

              {errors.length > 0 && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-xs space-y-1 max-h-40 overflow-y-auto">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Observaciones ({errors.length}):
                  </div>
                  {errors.map((err, i) => (
                    <div key={i} className="pl-5">
                      • {err}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={!excelFile || importing}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  Importar Tarifario
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
