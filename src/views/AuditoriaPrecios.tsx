import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Download,
  History,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  User,
} from "lucide-react";
import { supabase } from "../utils/supabase";
import { formatCurrencyPEN } from "../utils/pricingUtils";

export function AuditoriaPrecios() {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any[]>([]);
  const [proveedores, setProveedores] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [filterProveedor, setFilterProveedor] = useState("");
  const [filterVariation, setFilterVariation] = useState<
    "ALL" | "UP" | "DOWN" | "ALTA" | "IGV"
  >("ALL");
  const [filterOrigen, setFilterOrigen] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [showWithIgv, setShowWithIgv] = useState(true);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [audRes, provRes] = await Promise.all([
        supabase
          .from("auditoria_precios")
          .select(`
            *,
            productos (id, sku, nombre),
            proveedores (id, ruc, razon_social),
            usuarios (id, nombres, apellidos, username),
            requerimientos (id, codigo)
          `)
          .order("creado_en", { ascending: false })
          .limit(1000),
        supabase.from("proveedores").select("id, razon_social, ruc").order("razon_social"),
      ]);

      if (audRes.error) throw audRes.error;
      setData(audRes.data || []);
      setProveedores(provRes.data || []);
    } catch (err: any) {
      console.error("Error loading auditoria_precios:", err);
      setError(
        err.message ||
          "No se pudo cargar la auditoría de precios. Verifica que la migración SQL esté aplicada."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.filter((row) => {
      const prodName = String(row.productos?.nombre || "").toLowerCase();
      const prodSku = String(row.productos?.sku || "").toLowerCase();
      const provName = String(row.proveedores?.razon_social || "").toLowerCase();
      const commercialName = String(row.nombre_producto_proveedor || "").toLowerCase();
      const motivo = String(row.motivo || "").toLowerCase();
      const userName = row.usuarios
        ? `${row.usuarios.nombres} ${row.usuarios.apellidos}`.toLowerCase()
        : "";
      const reqCode = String(row.requerimientos?.codigo || "").toLowerCase();

      const matchesSearch =
        !q ||
        prodName.includes(q) ||
        prodSku.includes(q) ||
        provName.includes(q) ||
        commercialName.includes(q) ||
        motivo.includes(q) ||
        userName.includes(q) ||
        reqCode.includes(q);

      const matchesProv = !filterProveedor || String(row.proveedor_id) === String(filterProveedor);
      const matchesOrigen = !filterOrigen || row.origen === filterOrigen;

      const varPct = Number(row.variacion_porcentaje || 0);
      let matchesVar = true;
      if (filterVariation === "UP") matchesVar = row.tipo_evento === "ACTUALIZACION" && varPct > 0;
      else if (filterVariation === "DOWN")
        matchesVar = row.tipo_evento === "ACTUALIZACION" && varPct < 0;
      else if (filterVariation === "ALTA")
        matchesVar = row.tipo_evento === "ALTA_INICIAL" || row.tipo_evento === "MIGRACION";
      else if (filterVariation === "IGV") matchesVar = row.tipo_evento === "CAMBIO_IGV";

      const rowDate = row.creado_en ? String(row.creado_en).slice(0, 10) : "";
      const matchesStart = !startDate || (rowDate && rowDate >= startDate);
      const matchesEnd = !endDate || (rowDate && rowDate <= endDate);

      return (
        matchesSearch &&
        matchesProv &&
        matchesOrigen &&
        matchesVar &&
        matchesStart &&
        matchesEnd
      );
    });
  }, [data, searchQuery, filterProveedor, filterVariation, filterOrigen, startDate, endDate]);

  const stats = useMemo(() => {
    const total = filteredData.length;
    const subidas = filteredData.filter(
      (r) => r.tipo_evento === "ACTUALIZACION" && Number(r.variacion_porcentaje || 0) > 0
    );
    const bajadas = filteredData.filter(
      (r) => r.tipo_evento === "ACTUALIZACION" && Number(r.variacion_porcentaje || 0) < 0
    );
    const maxAlza = subidas.reduce(
      (max, r) => Math.max(max, Number(r.variacion_porcentaje || 0)),
      0
    );
    return {
      total,
      subidas: subidas.length,
      bajadas: bajadas.length,
      maxAlza,
    };
  }, [filteredData]);

  const handleExportExcel = () => {
    const headers = [
      "Fecha y Hora",
      "Evento",
      "SKU",
      "Producto Maestro",
      "Proveedor",
      "Nombre en Proveedor",
      "Precio Anterior Sin IGV",
      "Precio Anterior Con IGV",
      "Precio Nuevo Sin IGV",
      "Precio Nuevo Con IGV",
      "Variación Sin IGV (S/)",
      "Variación (%)",
      "Origen",
      "Requerimiento",
      "Motivo",
      "Usuario",
      "Estado Vigencia",
    ];

    const rows = filteredData.map((r) => [
      r.creado_en ? new Date(r.creado_en).toLocaleString("es-PE") : "",
      r.tipo_evento,
      r.productos?.sku || "",
      r.productos?.nombre || "",
      r.proveedores?.razon_social || "",
      r.nombre_producto_proveedor || "",
      r.precio_sin_igv_anterior != null ? Number(r.precio_sin_igv_anterior).toFixed(2) : "",
      r.precio_con_igv_anterior != null ? Number(r.precio_con_igv_anterior).toFixed(2) : "",
      Number(r.precio_sin_igv_nuevo || 0).toFixed(2),
      Number(r.precio_con_igv_nuevo || 0).toFixed(2),
      Number(r.variacion_sin_igv || 0).toFixed(2),
      `${Number(r.variacion_porcentaje || 0).toFixed(2)}%`,
      r.origen,
      r.requerimientos?.codigo || "",
      r.motivo || "",
      r.usuarios ? `${r.usuarios.nombres} ${r.usuarios.apellidos}` : "Sistema",
      r.vigente_hasta === null ? "VIGENTE" : "HISTÓRICO",
    ]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    XLSX.utils.book_append_sheet(wb, ws, "Auditoria_Precios");
    XLSX.writeFile(wb, `auditoria_precios_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="flex flex-col h-full space-y-6 overflow-y-auto pr-1">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 flex-shrink-0">
        <div className="space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">
            Almacén / Control Financiero
          </span>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <History className="w-8 h-8 text-indigo-600" />
            Auditoría de Precios
          </h1>
          <p className="text-sm text-slate-500 max-w-2xl">
            Bitácora inmutable de todas las altas, alzas, bajas y cambios de IGV en los tarifarios
            por proveedor, con trazabilidad de usuario, fecha de vigencia y motivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setShowWithIgv(true)}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                showWithIgv ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Con IGV
            </button>
            <button
              type="button"
              onClick={() => setShowWithIgv(false)}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                !showWithIgv ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Sin IGV
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredData.length === 0}
            className="inline-flex items-center gap-2 bg-emerald-600 text-white px-4 py-2.5 rounded-lg text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2.5 rounded-lg text-xs font-bold hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
            <History className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase block">
              Eventos Auditados
            </span>
            <span className="text-2xl font-black text-slate-900">{stats.total}</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-red-50 text-red-600 rounded-xl">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase block">
              Subidas de Precio
            </span>
            <span className="text-2xl font-black text-red-600">{stats.subidas}</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <TrendingDown className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase block">
              Bajadas de Precio
            </span>
            <span className="text-2xl font-black text-emerald-600">{stats.bajadas}</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase block">
              Mayor Alza Detectada
            </span>
            <span className="text-2xl font-black text-amber-600">
              {stats.maxAlza > 0 ? `+${stats.maxAlza.toFixed(1)}%` : "0.0%"}
            </span>
          </div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden flex flex-col">
        <div className="p-4 border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar producto, SKU, proveedor, motivo, usuario o REQ..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
            />
          </div>

          <select
            value={filterProveedor}
            onChange={(e) => setFilterProveedor(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="">Todos los Proveedores</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.razon_social}
              </option>
            ))}
          </select>

          <select
            value={filterVariation}
            onChange={(e) => setFilterVariation(e.target.value as any)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="ALL">Todos los Eventos</option>
            <option value="UP">Solo Subidas</option>
            <option value="DOWN">Solo Bajadas</option>
            <option value="ALTA">Altas Iniciales / Migración</option>
            <option value="IGV">Cambio de IGV</option>
          </select>

          <select
            value={filterOrigen}
            onChange={(e) => setFilterOrigen(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="">Todos los Orígenes</option>
            <option value="CATALOGO">Catálogo</option>
            <option value="EXCEL">Excel Masivo</option>
            <option value="APROBACION_REQUERIMIENTO">Aprobación Pedido</option>
            <option value="MIGRACION">Migración Inicial</option>
            <option value="DIRECTO_BD">Directo BD</option>
          </select>

          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Calendar className="w-3.5 h-3.5" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
            />
            <span>a</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
            />
          </div>
        </div>

        {error && (
          <div className="m-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="overflow-x-auto max-h-[60vh]">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
              <RefreshCw className="w-7 h-7 animate-spin text-indigo-600" />
              <span className="text-xs font-medium">Cargando bitácora de precios...</span>
            </div>
          ) : filteredData.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-sm">
              No se encontraron movimientos de precios con los filtros actuales.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs min-w-[980px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider sticky top-0 z-10">
                  <th className="px-4 py-3">Fecha / Vigencia</th>
                  <th className="px-4 py-3">Producto Maestro</th>
                  <th className="px-4 py-3">Proveedor</th>
                  <th className="px-4 py-3 text-right">
                    Cambio de Precio ({showWithIgv ? "Con IGV" : "Sin IGV"})
                  </th>
                  <th className="px-4 py-3 text-center">Variación</th>
                  <th className="px-4 py-3">Origen / Motivo</th>
                  <th className="px-4 py-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredData.map((r) => {
                  const prevPrice = showWithIgv
                    ? r.precio_con_igv_anterior
                    : r.precio_sin_igv_anterior;
                  const newPrice = showWithIgv
                    ? r.precio_con_igv_nuevo
                    : r.precio_sin_igv_nuevo;
                  const varPct = Number(r.variacion_porcentaje || 0);
                  const isUp = r.tipo_evento === "ACTUALIZACION" && varPct > 0;
                  const isDown = r.tipo_evento === "ACTUALIZACION" && varPct < 0;

                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-bold text-slate-800">
                          {new Date(r.creado_en).toLocaleDateString("es-PE")}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(r.creado_en).toLocaleTimeString("es-PE", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                        {r.vigente_hasta === null ? (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[9px]">
                            VIGENTE
                          </span>
                        ) : (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-semibold text-[9px]">
                            Hasta {new Date(r.vigente_hasta).toLocaleDateString("es-PE")}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800">
                          {r.productos?.nombre || `Producto #${r.producto_id}`}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {r.productos?.sku || "—"}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-700">
                          {r.proveedores?.razon_social || `Prov #${r.proveedor_id}`}
                        </div>
                        {r.nombre_producto_proveedor && (
                          <div className="text-[10px] text-indigo-600 truncate max-w-[200px]">
                            {r.nombre_producto_proveedor}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5 font-mono">
                          {prevPrice != null ? (
                            <>
                              <span className="text-slate-400 line-through">
                                {formatCurrencyPEN(prevPrice)}
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-300" />
                            </>
                          ) : null}
                          <span className="font-extrabold text-slate-900">
                            {formatCurrencyPEN(newPrice)}
                          </span>
                        </div>
                        <span className="text-[9px] text-slate-400">
                          Cotizado {r.incluye_igv_nuevo ? "Inc. IGV" : "+ IGV"}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {r.tipo_evento === "ALTA_INICIAL" || r.tipo_evento === "MIGRACION" ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10px]">
                            {r.tipo_evento === "MIGRACION" ? "Migración" : "Alta Inicial"}
                          </span>
                        ) : r.tipo_evento === "CAMBIO_IGV" ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 font-bold text-[10px]">
                            Cambio IGV ({varPct > 0 ? "+" : ""}
                            {varPct.toFixed(1)}%)
                          </span>
                        ) : (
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
                      </td>

                      <td className="px-4 py-3 max-w-[260px]">
                        <div className="flex flex-wrap items-center gap-1 mb-0.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[9px]">
                            {r.origen}
                          </span>
                          {r.requerimientos?.codigo && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono font-bold text-[9px]">
                              {r.requerimientos.codigo}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 line-clamp-2">
                          {r.motivo || "—"}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          {r.usuarios
                            ? `${r.usuarios.nombres} ${r.usuarios.apellidos}`
                            : "Sistema"}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
