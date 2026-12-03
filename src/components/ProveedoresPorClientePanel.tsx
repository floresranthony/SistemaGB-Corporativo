import React, { useEffect, useMemo, useState } from "react";
import {
  Building2,
  Check,
  CheckCircle2,
  FolderKanban,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "../utils/supabase";
import {
  ProveedorSearchSelect,
  QuickCreateProveedorModal,
} from "./ProveedorSearchSelect";

interface ProveedoresPorClientePanelProps {
  clientes: any[];
  userId?: number | null;
  canWrite: boolean;
}

export function ProveedoresPorClientePanel({
  clientes,
  userId,
  canWrite,
}: ProveedoresPorClientePanelProps) {
  const [selectedClienteId, setSelectedClienteId] = useState<number | "">("");
  const [clienteSearch, setClienteSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [savingCatId, setSavingCatId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [categorias, setCategorias] = useState<any[]>([]);
  const [proveedores, setProveedores] = useState<any[]>([]);
  const [productos, setProductos] = useState<any[]>([]);
  const [catRules, setCatRules] = useState<any[]>([]);
  const [prodRules, setProdRules] = useState<any[]>([]);

  // Draft supplier selection per category
  const [catDrafts, setCatDrafts] = useState<Record<number, string>>({});

  // New product exception form
  const [newExProdId, setNewExProdId] = useState<string>("");
  const [newExProvId, setNewExProvId] = useState<string>("");
  const [savingEx, setSavingEx] = useState(false);
  const [quickCreateTarget, setQuickCreateTarget] = useState<{
    kind: "category" | "exception";
    categoriaId?: number;
    initialName?: string;
  } | null>(null);

  const filteredClientes = useMemo(() => {
    const q = clienteSearch.trim().toLowerCase();
    return clientes.filter(
      (c) =>
        !q ||
        String(c.razon_social || "").toLowerCase().includes(q) ||
        String(c.ruc || "").toLowerCase().includes(q)
    );
  }, [clientes, clienteSearch]);

  useEffect(() => {
    if (!selectedClienteId && clientes.length > 0) {
      setSelectedClienteId(clientes[0].id);
    }
  }, [clientes, selectedClienteId]);

  const loadLookups = async () => {
    try {
      const [catRes, provRes, prodRes] = await Promise.all([
        supabase.from("categorias_producto").select("*").eq("activo", true).order("nombre"),
        supabase.from("proveedores").select("*").eq("activo", true).order("razon_social"),
        supabase
          .from("productos")
          .select("id, sku, nombre, categoria_id")
          .eq("activo", true)
          .order("nombre"),
      ]);
      setCategorias(catRes.data || []);
      setProveedores(provRes.data || []);
      setProductos(prodRes.data || []);
    } catch (err: any) {
      console.error("Error loading lookups for client rules:", err);
      setError(err.message || "Error al cargar catálogos.");
    }
  };

  const loadRulesForClient = async (clienteId: number) => {
    setLoading(true);
    setError(null);
    try {
      const [catRulesRes, prodRulesRes] = await Promise.all([
        supabase
          .from("cliente_categoria_proveedores")
          .select("*, proveedores (id, razon_social, ruc)")
          .eq("cliente_id", clienteId),
        supabase
          .from("cliente_producto_proveedores")
          .select("*, productos (id, sku, nombre), proveedores (id, razon_social, ruc)")
          .eq("cliente_id", clienteId)
          .order("actualizado_en", { ascending: false }),
      ]);

      if (catRulesRes.error) throw catRulesRes.error;
      if (prodRulesRes.error) throw prodRulesRes.error;

      const loadedCatRules = catRulesRes.data || [];
      setCatRules(loadedCatRules);
      setProdRules(prodRulesRes.data || []);

      const draftMap: Record<number, string> = {};
      loadedCatRules.forEach((r: any) => {
        draftMap[r.categoria_id] = String(r.proveedor_id);
      });
      setCatDrafts(draftMap);
    } catch (err: any) {
      console.error("Error loading rules:", err);
      setError(
        err.message ||
          "No se pudieron cargar las reglas del cliente. Verifica que la migración SQL esté aplicada."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLookups();
  }, []);

  useEffect(() => {
    if (selectedClienteId) {
      loadRulesForClient(Number(selectedClienteId));
    }
  }, [selectedClienteId]);

  const handleSaveCategoryRule = async (categoriaId: number) => {
    if (!selectedClienteId || !canWrite) return;
    const provIdStr = catDrafts[categoriaId] || "";
    setSavingCatId(categoriaId);
    setError(null);
    setSuccessMsg(null);
    try {
      if (!provIdStr) {
        const { error: delErr } = await supabase
          .from("cliente_categoria_proveedores")
          .delete()
          .eq("cliente_id", Number(selectedClienteId))
          .eq("categoria_id", categoriaId);
        if (delErr) throw delErr;
      } else {
        const { error: upErr } = await supabase
          .from("cliente_categoria_proveedores")
          .upsert(
            {
              cliente_id: Number(selectedClienteId),
              categoria_id: categoriaId,
              proveedor_id: Number(provIdStr),
              activo: true,
              actualizado_por_id: userId ?? null,
              actualizado_en: new Date().toISOString(),
            },
            { onConflict: "cliente_id,categoria_id" }
          );
        if (upErr) throw upErr;
      }

      setSuccessMsg("Regla de categoría actualizada correctamente.");
      await loadRulesForClient(Number(selectedClienteId));
    } catch (err: any) {
      setError(err.message || "Error al guardar regla de categoría.");
    } finally {
      setSavingCatId(null);
    }
  };

  const handleAddProductException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClienteId || !newExProdId || !newExProvId || !canWrite) return;
    setSavingEx(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const { error: upErr } = await supabase
        .from("cliente_producto_proveedores")
        .upsert(
          {
            cliente_id: Number(selectedClienteId),
            producto_id: Number(newExProdId),
            proveedor_id: Number(newExProvId),
            origen: "MANUAL",
            actualizado_por_id: userId ?? null,
            actualizado_en: new Date().toISOString(),
          },
          { onConflict: "cliente_id,producto_id" }
        );
      if (upErr) throw upErr;

      setNewExProdId("");
      setNewExProvId("");
      setSuccessMsg("Excepción por producto guardada.");
      await loadRulesForClient(Number(selectedClienteId));
    } catch (err: any) {
      setError(err.message || "Error al guardar excepción por producto.");
    } finally {
      setSavingEx(false);
    }
  };

  const handleDeleteProductException = async (ruleId: number) => {
    if (!selectedClienteId || !canWrite) return;
    try {
      const { error: delErr } = await supabase
        .from("cliente_producto_proveedores")
        .delete()
        .eq("id", ruleId);
      if (delErr) throw delErr;
      await loadRulesForClient(Number(selectedClienteId));
    } catch (err: any) {
      setError(err.message || "Error al eliminar excepción.");
    }
  };

  const selectedClienteObj = clientes.find((c) => c.id === Number(selectedClienteId));

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
      <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-violet-600" />
            Matriz de Proveedores por Cliente (Asignación Automática)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Define qué proveedor atiende cada categoría en cada cliente. Al crear un pedido, el
            sistema asigna el proveedor y tarifa vigente automáticamente según esta matriz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Filtrar cliente..."
              value={clienteSearch}
              onChange={(e) => setClienteSearch(e.target.value)}
              className="pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs bg-white w-44"
            />
          </div>
          <select
            value={selectedClienteId}
            onChange={(e) => setSelectedClienteId(e.target.value ? Number(e.target.value) : "")}
            className="px-3 py-2 border border-violet-200 rounded-lg text-xs font-bold text-slate-800 bg-white min-w-[240px]"
          >
            {filteredClientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.razon_social} ({c.ruc})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {!selectedClienteObj ? (
          <div className="py-12 text-center text-slate-400 text-sm">
            Selecciona un cliente para configurar sus proveedores habituales.
          </div>
        ) : loading ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
            <RefreshCw className="w-6 h-6 animate-spin text-violet-600" />
            <span className="text-xs font-medium">Cargando reglas del cliente...</span>
          </div>
        ) : (
          <>
            {/* Sección 1: Proveedor por Categoría */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                  <FolderKanban className="w-4 h-4 text-violet-600" />
                  1. Proveedor por Defecto según Categoría ({selectedClienteObj.razon_social})
                </h3>
                <span className="text-[11px] text-slate-400">
                  {catRules.length} de {categorias.length} categorías asignadas
                </span>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      <th className="px-4 py-3">Categoría de Producto</th>
                      <th className="px-4 py-3">Proveedor Asignado por Defecto</th>
                      {canWrite && <th className="px-4 py-3 text-right w-32">Acción</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categorias.map((cat) => {
                      const currentRule = catRules.find((r) => r.categoria_id === cat.id);
                      const draftVal = catDrafts[cat.id] ?? "";
                      const isDirty = String(currentRule?.proveedor_id || "") !== draftVal;

                      return (
                        <tr key={cat.id} className="hover:bg-slate-50/50">
                          <td className="px-4 py-3 font-bold text-slate-800">{cat.nombre}</td>
                          <td className="px-4 py-3">
                            <div className="max-w-md">
                              <ProveedorSearchSelect
                                value={draftVal}
                                disabled={!canWrite}
                                compact={false}
                                placeholder="Sin asignar (buscar proveedor...)"
                                options={proveedores.map((prov) => ({
                                  id: prov.id,
                                  ruc: prov.ruc,
                                  razon_social: prov.razon_social,
                                }))}
                                onChange={(nextId) =>
                                  setCatDrafts((prev) => ({ ...prev, [cat.id]: nextId }))
                                }
                                onQuickCreate={
                                  canWrite
                                    ? (initialName) =>
                                        setQuickCreateTarget({
                                          kind: "category",
                                          categoriaId: cat.id,
                                          initialName,
                                        })
                                    : undefined
                                }
                              />
                            </div>
                          </td>
                          {canWrite && (
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                disabled={!isDirty || savingCatId === cat.id}
                                onClick={() => handleSaveCategoryRule(cat.id)}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                  isDirty
                                    ? "bg-violet-600 text-white hover:bg-violet-700 shadow-sm"
                                    : "bg-slate-100 text-slate-400 cursor-not-allowed"
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" />
                                {savingCatId === cat.id ? "..." : "Guardar"}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Sección 2: Excepciones / Memoria aprendida por Producto */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    2. Excepciones y Memoria Aprendida por Producto ({prodRules.length})
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Tienen prioridad sobre la categoría. Aquí también aparecen los proveedores que
                    el sistema aprendió automáticamente durante las aprobaciones (Mes 1).
                  </p>
                </div>
              </div>

              {canWrite && (
                <form
                  onSubmit={handleAddProductException}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col md:flex-row items-stretch md:items-end gap-3"
                >
                  <div className="flex-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Producto Maestro
                    </label>
                    <select
                      required
                      value={newExProdId}
                      onChange={(e) => setNewExProdId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
                    >
                      <option value="">-- Seleccionar producto --</option>
                      {productos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} {p.sku ? `(${p.sku})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Proveedor Exclusivo para este Cliente
                    </label>
                    <ProveedorSearchSelect
                      value={newExProvId}
                      compact={false}
                      placeholder="Buscar proveedor..."
                      options={proveedores.map((prov) => ({
                        id: prov.id,
                        ruc: prov.ruc,
                        razon_social: prov.razon_social,
                      }))}
                      onChange={(nextId) => setNewExProvId(nextId)}
                      onQuickCreate={(initialName) =>
                        setQuickCreateTarget({ kind: "exception", initialName })
                      }
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingEx}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold hover:bg-slate-900 disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    Agregar Excepción
                  </button>
                </form>
              )}

              {prodRules.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                  No hay excepciones por producto para este cliente. Todos los productos heredarán
                  el proveedor de su categoría.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        <th className="px-4 py-2.5">Producto</th>
                        <th className="px-4 py-2.5">Proveedor Recordado</th>
                        <th className="px-4 py-2.5 text-center">Origen</th>
                        {canWrite && <th className="px-4 py-2.5 text-right">Quitar</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {prodRules.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-2.5 font-semibold text-slate-800">
                            {r.productos?.nombre || `Producto #${r.producto_id}`}
                            {r.productos?.sku && (
                              <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                                {r.productos.sku}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 font-medium">
                            {r.proveedores?.razon_social || `Prov #${r.proveedor_id}`}
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                r.origen === "APRENDIDO"
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-blue-50 text-blue-700"
                              }`}
                            >
                              {r.origen === "APRENDIDO" ? "Aprendido (Mes 1)" : "Manual"}
                            </span>
                          </td>
                          {canWrite && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteProductException(r.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"
                                title="Eliminar excepción (volverá a heredar categoría)"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {quickCreateTarget && (
        <QuickCreateProveedorModal
          initialName={quickCreateTarget.initialName}
          onClose={() => setQuickCreateTarget(null)}
          onCreated={(created) => {
            setProveedores((prev) => {
              const exists = prev.some((p) => p.id === created.id);
              const next = exists ? prev : [...prev, created];
              return next.sort((a, b) => a.razon_social.localeCompare(b.razon_social));
            });
            if (quickCreateTarget.kind === "category" && quickCreateTarget.categoriaId != null) {
              setCatDrafts((prev) => ({
                ...prev,
                [quickCreateTarget.categoriaId!]: String(created.id),
              }));
            } else {
              setNewExProvId(String(created.id));
            }
            setQuickCreateTarget(null);
          }}
        />
      )}
    </div>
  );
}
