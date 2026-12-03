import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertTriangle,
  Building,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  Info,
  Package,
  PieChart,
  RefreshCw,
  Table2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { supabase } from "../utils/supabase";
import { DEFAULT_IGV_RATE, formatCurrencyPEN } from "../utils/pricingUtils";
import { BudgetAlertItem, DashboardGastosVisual } from "../components/DashboardGastosVisual";

type ViewMode = "visual" | "detallado";
type TabKey = "clientes" | "proveedores" | "productos";
type QtyBase = "aprobada" | "entregada";

const SPEND_STATES = ["Aprobado", "Enviado", "Entregado", "Entregado Incompleto"];

function getMonthRange(offsetMonths = 0): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + offsetMonths;
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start: fmt(first), end: fmt(last) };
}

export function DashboardGastos() {
  const initialRange = useMemo(() => getMonthRange(0), []);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [filterEmpresa, setFilterEmpresa] = useState("");
  const [filterCliente, setFilterCliente] = useState("");
  const [filterSede, setFilterSede] = useState("");
  const [filterProveedor, setFilterProveedor] = useState("");
  const [filterCategoria, setFilterCategoria] = useState("");
  const [filterTipo, setFilterTipo] = useState<"all" | "Materiales_y_EPP" | "Uniformes_Almacen">("all");
  const [showWithIgv, setShowWithIgv] = useState(true);
  const [qtyBase, setQtyBase] = useState<QtyBase>("aprobada");
  const [viewMode, setViewMode] = useState<ViewMode>("visual");
  const [activeTab, setActiveTab] = useState<TabKey>("clientes");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Raw data
  const [requirements, setRequirements] = useState<any[]>([]);
  const [allTariffs, setAllTariffs] = useState<any[]>([]);
  const [recentHikes, setRecentHikes] = useState<any[]>([]);

  // UI drilldown states
  const [expandedClients, setExpandedClients] = useState<Record<number, boolean>>({});
  const [selectedSupplierKey, setSelectedSupplierKey] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const startIso = `${startDate}T00:00:00`;
      const endIso = `${endDate}T23:59:59`;

      const [reqRes, tariffsRes, hikesRes] = await Promise.all([
        supabase
          .from("requerimientos")
          .select(`
            id,
            codigo,
            tipo_solicitud,
            estado,
            fecha_solicitud,
            fecha_aprobacion,
            sede_id,
            sedes (
              id,
              nombre,
              presupuesto,
              cliente_id,
              clientes (
                id,
                razon_social,
                ruc,
                empresa_interna_id,
                empresas_internas (id, razon_social)
              )
            ),
            requerimiento_detalles (
              id,
              producto_id,
              proveedor_id,
              nombre_producto_proveedor,
              cantidad_solicitada,
              cantidad_aprobada,
              cantidad_entregada,
              incluye_igv,
              precio_unitario_origen,
              precio_unitario_sin_igv,
              precio_unitario_con_igv,
              proveedores (id, razon_social, ruc),
              productos (
                id,
                sku,
                nombre,
                categoria_id,
                precio_unitario,
                categorias_producto (id, nombre),
                unidades_medida (codigo)
              )
            )
          `)
          .in("estado", SPEND_STATES)
          .gte("fecha_solicitud", startIso)
          .lte("fecha_solicitud", endIso)
          .order("fecha_solicitud", { ascending: false }),
        supabase
          .from("producto_proveedores")
          .select(`
            id,
            producto_id,
            proveedor_id,
            nombre_producto_proveedor,
            precio_unitario,
            incluye_igv,
            precio_sin_igv,
            precio_con_igv,
            es_preferido,
            productos (id, sku, nombre, categorias_producto (nombre)),
            proveedores (id, razon_social)
          `)
          .eq("activo", true),
        supabase
          .from("auditoria_precios")
          .select(`
            id,
            creado_en,
            precio_sin_igv_anterior,
            precio_con_igv_anterior,
            precio_sin_igv_nuevo,
            precio_con_igv_nuevo,
            variacion_porcentaje,
            motivo,
            origen,
            productos (id, nombre, sku),
            proveedores (id, razon_social)
          `)
          .eq("tipo_evento", "ACTUALIZACION")
          .gt("variacion_porcentaje", 0)
          .order("creado_en", { ascending: false })
          .limit(15),
      ]);

      if (reqRes.error) throw reqRes.error;
      setRequirements(reqRes.data || []);
      setAllTariffs(tariffsRes.data || []);
      setRecentHikes(hikesRes.data || []);
    } catch (err: any) {
      console.error("Error loading DashboardGastos:", err);
      setError(
        err.message ||
          "Error al cargar el Dashboard de Gastos. Verifica que la migración SQL esté aplicada."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [startDate, endDate]);

  // Flatten all detail lines with enriched metadata
  const flatLines = useMemo(() => {
    const lines: any[] = [];
    requirements.forEach((req) => {
      const sede = req.sedes;
      const cliente = sede?.clientes;
      const empresa = cliente?.empresas_internas;
      const details = req.requerimiento_detalles || [];
      const monthKey = req.fecha_solicitud ? String(req.fecha_solicitud).slice(0, 7) : "Sin fecha";

      details.forEach((det: any) => {
        const approvedQty = Number(
          det.cantidad_aprobada !== undefined && det.cantidad_aprobada !== null
            ? det.cantidad_aprobada
            : det.cantidad_solicitada || 0
        );
        const qty =
          qtyBase === "entregada"
            ? Number(det.cantidad_entregada || 0)
            : approvedQty;

        const hasSnapshot =
          det.precio_unitario_con_igv != null || det.precio_unitario_sin_igv != null;
        const unitSin = hasSnapshot
          ? Number(det.precio_unitario_sin_igv ?? Number(det.precio_unitario_con_igv || 0) / (1 + DEFAULT_IGV_RATE))
          : 0;
        const unitCon = hasSnapshot
          ? Number(det.precio_unitario_con_igv ?? Number(det.precio_unitario_sin_igv || 0) * (1 + DEFAULT_IGV_RATE))
          : 0;

        lines.push({
          reqId: req.id,
          reqCodigo: req.codigo,
          fecha: req.fecha_solicitud,
          monthKey,
          tipoSolicitud: req.tipo_solicitud,
          estado: req.estado,
          empresaId: empresa?.id || 0,
          empresaNombre: empresa?.razon_social || "Sin empresa",
          clienteId: cliente?.id || 0,
          clienteNombre: cliente?.razon_social || "Sin cliente",
          sedeId: sede?.id || 0,
          sedeNombre: sede?.nombre || "Sin sede",
          sedePresupuesto: Number(sede?.presupuesto || 0),
          proveedorId: det.proveedor_id || 0,
          proveedorNombre: det.proveedores?.razon_social || "Sin proveedor asignado",
          proveedorRuc: det.proveedores?.ruc || "—",
          productoId: det.producto_id,
          productoSku: det.productos?.sku || "—",
          productoNombre: det.productos?.nombre || `Producto #${det.producto_id}`,
          nombreProveedor: det.nombre_producto_proveedor || det.productos?.nombre || "",
          categoriaId: det.productos?.categoria_id || det.productos?.categorias_producto?.id || 0,
          categoriaNombre: det.productos?.categorias_producto?.nombre || "Sin categoría",
          unidad: det.productos?.unidades_medida?.codigo || "UND",
          qty,
          approvedQty,
          hasSnapshot,
          unitSin,
          unitCon,
          subSin: qty * unitSin,
          subCon: qty * unitCon,
          approvedSubCon: approvedQty * unitCon,
        });
      });
    });
    return lines;
  }, [requirements, qtyBase]);

  // Filter options derived from loaded range
  const filterOptions = useMemo(() => {
    const empresasMap = new Map<number, string>();
    const clientesMap = new Map<number, { id: number; nombre: string; empresaId: number }>();
    const sedesMap = new Map<number, { id: number; nombre: string; clienteId: number }>();
    const provsMap = new Map<number, string>();
    const catsMap = new Map<number, string>();

    flatLines.forEach((l) => {
      if (l.empresaId) empresasMap.set(l.empresaId, l.empresaNombre);
      if (l.clienteId)
        clientesMap.set(l.clienteId, {
          id: l.clienteId,
          nombre: l.clienteNombre,
          empresaId: l.empresaId,
        });
      if (l.sedeId)
        sedesMap.set(l.sedeId, { id: l.sedeId, nombre: l.sedeNombre, clienteId: l.clienteId });
      if (l.proveedorId) provsMap.set(l.proveedorId, l.proveedorNombre);
      if (l.categoriaId) catsMap.set(l.categoriaId, l.categoriaNombre);
    });

    return {
      empresas: Array.from(empresasMap.entries()).sort((a, b) => a[1].localeCompare(b[1])),
      clientes: Array.from(clientesMap.values())
        .filter((c) => !filterEmpresa || String(c.empresaId) === filterEmpresa)
        .sort((a, b) => a.nombre.localeCompare(b.nombre)),
      sedes: Array.from(sedesMap.values())
        .filter((s) => !filterCliente || String(s.clienteId) === filterCliente)
        .sort((a, b) => a.nombre.localeCompare(b.nombre)),
      proveedores: Array.from(provsMap.entries()).sort((a, b) => a[1].localeCompare(b[1])),
      categorias: Array.from(catsMap.entries()).sort((a, b) => a[1].localeCompare(b[1])),
    };
  }, [flatLines, filterEmpresa, filterCliente]);

  // Filtered lines (base includes approvedQty > 0 for budget alerts even when viewing Cant. Entregada)
  const filteredLinesBase = useMemo(() => {
    return flatLines.filter((l) => {
      if (filterEmpresa && String(l.empresaId) !== filterEmpresa) return false;
      if (filterCliente && String(l.clienteId) !== filterCliente) return false;
      if (filterSede && String(l.sedeId) !== filterSede) return false;
      if (filterProveedor && String(l.proveedorId) !== filterProveedor) return false;
      if (filterCategoria && String(l.categoriaId) !== filterCategoria) return false;
      if (filterTipo !== "all" && l.tipoSolicitud !== filterTipo) return false;
      return true;
    });
  }, [
    flatLines,
    filterEmpresa,
    filterCliente,
    filterSede,
    filterProveedor,
    filterCategoria,
    filterTipo,
  ]);

  const filteredLines = useMemo(
    () => filteredLinesBase.filter((l) => l.qty > 0),
    [filteredLinesBase]
  );

  const uncostedCount = useMemo(
    () => filteredLines.filter((l) => !l.hasSnapshot).length,
    [filteredLines]
  );

  // Aggregations
  const analytics = useMemo(() => {
    const pickAmount = (l: any) => (showWithIgv ? l.subCon : l.subSin);

    let totalSinIgv = 0;
    let totalConIgv = 0;
    const reqSet = new Set<number>();

    const clientsMap = new Map<
      number,
      {
        clienteId: number;
        clienteNombre: string;
        totalSinIgv: number;
        totalConIgv: number;
        reqIds: Set<number>;
        sedes: Map<
          number,
          {
            sedeId: number;
            sedeNombre: string;
            presupuesto: number;
            totalSinIgv: number;
            totalConIgv: number;
            reqIds: Set<number>;
          }
        >;
      }
    >();

    const suppliersMap = new Map<
      string,
      {
        key: string;
        proveedorId: number;
        proveedorNombre: string;
        proveedorRuc: string;
        totalSinIgv: number;
        totalConIgv: number;
        reqIds: Set<number>;
        lineCount: number;
        totalUnits: number;
        products: Map<
          number,
          {
            productoId: number;
            productoNombre: string;
            nombreProveedor: string;
            unidad: string;
            qty: number;
            totalSinIgv: number;
            totalConIgv: number;
          }
        >;
        clients: Map<number, { clienteNombre: string; totalSinIgv: number; totalConIgv: number }>;
      }
    >();

    const productsMap = new Map<
      number,
      {
        productoId: number;
        sku: string;
        productoNombre: string;
        categoriaNombre: string;
        unidad: string;
        qty: number;
        totalSinIgv: number;
        totalConIgv: number;
        suppliers: Set<string>;
      }
    >();

    const monthlyMap = new Map<string, { month: string; totalSinIgv: number; totalConIgv: number }>();
    const categoriesMap = new Map<
      string,
      { categoriaNombre: string; totalSinIgv: number; totalConIgv: number; qty: number; lineCount: number }
    >();
    const approvedSedeMap = new Map<
      number,
      {
        sedeId: number;
        sedeNombre: string;
        clienteId: number;
        clienteNombre: string;
        presupuesto: number;
        gastoAprobadoConIgv: number;
        reqIds: Set<number>;
      }
    >();

    // Evaluar alertas de presupuesto siempre sobre gasto APROBADO (con IGV)
    filteredLinesBase.forEach((l) => {
      if (!l.hasSnapshot || l.approvedQty <= 0) return;
      if (!approvedSedeMap.has(l.sedeId)) {
        approvedSedeMap.set(l.sedeId, {
          sedeId: l.sedeId,
          sedeNombre: l.sedeNombre,
          clienteId: l.clienteId,
          clienteNombre: l.clienteNombre,
          presupuesto: l.sedePresupuesto,
          gastoAprobadoConIgv: 0,
          reqIds: new Set(),
        });
      }
      const asEntry = approvedSedeMap.get(l.sedeId)!;
      asEntry.gastoAprobadoConIgv += l.approvedSubCon;
      asEntry.reqIds.add(l.reqId);
    });

    filteredLines.forEach((l) => {
      if (!l.hasSnapshot) return;
      totalSinIgv += l.subSin;
      totalConIgv += l.subCon;
      reqSet.add(l.reqId);

      // Client & Sede
      if (!clientsMap.has(l.clienteId)) {
        clientsMap.set(l.clienteId, {
          clienteId: l.clienteId,
          clienteNombre: l.clienteNombre,
          totalSinIgv: 0,
          totalConIgv: 0,
          reqIds: new Set(),
          sedes: new Map(),
        });
      }
      const cEntry = clientsMap.get(l.clienteId)!;
      cEntry.totalSinIgv += l.subSin;
      cEntry.totalConIgv += l.subCon;
      cEntry.reqIds.add(l.reqId);

      if (!cEntry.sedes.has(l.sedeId)) {
        cEntry.sedes.set(l.sedeId, {
          sedeId: l.sedeId,
          sedeNombre: l.sedeNombre,
          presupuesto: l.sedePresupuesto,
          totalSinIgv: 0,
          totalConIgv: 0,
          reqIds: new Set(),
        });
      }
      const sEntry = cEntry.sedes.get(l.sedeId)!;
      sEntry.totalSinIgv += l.subSin;
      sEntry.totalConIgv += l.subCon;
      sEntry.reqIds.add(l.reqId);

      // Supplier
      const supKey = String(l.proveedorId || "SIN_PROVEEDOR");
      if (!suppliersMap.has(supKey)) {
        suppliersMap.set(supKey, {
          key: supKey,
          proveedorId: l.proveedorId,
          proveedorNombre: l.proveedorNombre,
          proveedorRuc: l.proveedorRuc,
          totalSinIgv: 0,
          totalConIgv: 0,
          reqIds: new Set(),
          lineCount: 0,
          totalUnits: 0,
          products: new Map(),
          clients: new Map(),
        });
      }
      const supEntry = suppliersMap.get(supKey)!;
      supEntry.totalSinIgv += l.subSin;
      supEntry.totalConIgv += l.subCon;
      supEntry.reqIds.add(l.reqId);
      supEntry.lineCount += 1;
      supEntry.totalUnits += l.qty;

      if (!supEntry.products.has(l.productoId)) {
        supEntry.products.set(l.productoId, {
          productoId: l.productoId,
          productoNombre: l.productoNombre,
          nombreProveedor: l.nombreProveedor,
          unidad: l.unidad,
          qty: 0,
          totalSinIgv: 0,
          totalConIgv: 0,
        });
      }
      const sp = supEntry.products.get(l.productoId)!;
      sp.qty += l.qty;
      sp.totalSinIgv += l.subSin;
      sp.totalConIgv += l.subCon;

      if (!supEntry.clients.has(l.clienteId)) {
        supEntry.clients.set(l.clienteId, {
          clienteNombre: l.clienteNombre,
          totalSinIgv: 0,
          totalConIgv: 0,
        });
      }
      const sc = supEntry.clients.get(l.clienteId)!;
      sc.totalSinIgv += l.subSin;
      sc.totalConIgv += l.subCon;

      // Consolidated Product
      if (!productsMap.has(l.productoId)) {
        productsMap.set(l.productoId, {
          productoId: l.productoId,
          sku: l.productoSku,
          productoNombre: l.productoNombre,
          categoriaNombre: l.categoriaNombre,
          unidad: l.unidad,
          qty: 0,
          totalSinIgv: 0,
          totalConIgv: 0,
          suppliers: new Set(),
        });
      }
      const prEntry = productsMap.get(l.productoId)!;
      prEntry.qty += l.qty;
      prEntry.totalSinIgv += l.subSin;
      prEntry.totalConIgv += l.subCon;
      prEntry.suppliers.add(l.proveedorNombre);

      // Monthly
      if (!monthlyMap.has(l.monthKey)) {
        monthlyMap.set(l.monthKey, { month: l.monthKey, totalSinIgv: 0, totalConIgv: 0 });
      }
      const mEntry = monthlyMap.get(l.monthKey)!;
      mEntry.totalSinIgv += l.subSin;
      mEntry.totalConIgv += l.subCon;

      // Category
      if (!categoriesMap.has(l.categoriaNombre)) {
        categoriesMap.set(l.categoriaNombre, {
          categoriaNombre: l.categoriaNombre,
          totalSinIgv: 0,
          totalConIgv: 0,
          qty: 0,
          lineCount: 0,
        });
      }
      const catEntry = categoriesMap.get(l.categoriaNombre)!;
      catEntry.totalSinIgv += l.subSin;
      catEntry.totalConIgv += l.subCon;
      catEntry.qty += l.qty;
      catEntry.lineCount += 1;
    });

    const totalDisplayed = showWithIgv ? totalConIgv : totalSinIgv;

    const clients = Array.from(clientsMap.values())
      .map((c) => {
        const sedesArr = Array.from(c.sedes.values())
          .map((s) => ({
            ...s,
            displayed: showWithIgv ? s.totalConIgv : s.totalSinIgv,
            reqCount: s.reqIds.size,
          }))
          .sort((a, b) => b.displayed - a.displayed);

        const displayed = showWithIgv ? c.totalConIgv : c.totalSinIgv;
        const totalBudget = sedesArr.reduce((sum, s) => sum + s.presupuesto, 0);
        return {
          ...c,
          displayed,
          reqCount: c.reqIds.size,
          sharePct: totalDisplayed > 0 ? (displayed / totalDisplayed) * 100 : 0,
          totalBudget,
          sedes: sedesArr,
        };
      })
      .sort((a, b) => b.displayed - a.displayed);

    const suppliers = Array.from(suppliersMap.values())
      .map((s) => {
        const displayed = showWithIgv ? s.totalConIgv : s.totalSinIgv;
        return {
          ...s,
          displayed,
          reqCount: s.reqIds.size,
          sharePct: totalDisplayed > 0 ? (displayed / totalDisplayed) * 100 : 0,
          productsList: Array.from(s.products.values())
            .map((p) => ({
              ...p,
              displayed: showWithIgv ? p.totalConIgv : p.totalSinIgv,
              avgUnit: p.qty > 0 ? (showWithIgv ? p.totalConIgv : p.totalSinIgv) / p.qty : 0,
            }))
            .sort((a, b) => b.displayed - a.displayed),
          clientsList: Array.from(s.clients.values())
            .map((c) => ({
              ...c,
              displayed: showWithIgv ? c.totalConIgv : c.totalSinIgv,
            }))
            .sort((a, b) => b.displayed - a.displayed),
        };
      })
      .sort((a, b) => b.displayed - a.displayed);

    const products = Array.from(productsMap.values())
      .map((p) => {
        const displayed = showWithIgv ? p.totalConIgv : p.totalSinIgv;
        return {
          ...p,
          displayed,
          avgUnit: p.qty > 0 ? displayed / p.qty : 0,
          supplierCount: p.suppliers.size,
          supplierNames: Array.from(p.suppliers),
          sharePct: totalDisplayed > 0 ? (displayed / totalDisplayed) * 100 : 0,
        };
      })
      .sort((a, b) => b.displayed - a.displayed);

    const monthly = Array.from(monthlyMap.values())
      .map((m) => ({
        ...m,
        displayed: showWithIgv ? m.totalConIgv : m.totalSinIgv,
      }))
      .sort((a, b) => a.month.localeCompare(b.month));

    const categories = Array.from(categoriesMap.values())
      .map((cat) => {
        const displayed = showWithIgv ? cat.totalConIgv : cat.totalSinIgv;
        return {
          ...cat,
          displayed,
          sharePct: totalDisplayed > 0 ? (displayed / totalDisplayed) * 100 : 0,
        };
      })
      .sort((a, b) => b.displayed - a.displayed);

    const allSedesRanked = clients
      .flatMap((c) =>
        c.sedes.map((s) => {
          const execPct = s.presupuesto > 0 ? (s.totalConIgv / s.presupuesto) * 100 : 0;
          return {
            ...s,
            clienteId: c.clienteId,
            clienteNombre: c.clienteNombre,
            sharePct: totalDisplayed > 0 ? (s.displayed / totalDisplayed) * 100 : 0,
            execPct,
            exceso: s.presupuesto > 0 ? Math.max(0, s.totalConIgv - s.presupuesto) : 0,
          };
        })
      )
      .sort((a, b) => b.displayed - a.displayed);

    let totalBudgetedSedesCount = 0;
    const budgetAlerts: BudgetAlertItem[] = [];
    approvedSedeMap.forEach((s) => {
      if (s.presupuesto <= 0) return;
      totalBudgetedSedesCount += 1;
      const execPct = (s.gastoAprobadoConIgv / s.presupuesto) * 100;
      if (execPct >= 85) {
        budgetAlerts.push({
          sedeId: s.sedeId,
          sedeNombre: s.sedeNombre,
          clienteId: s.clienteId,
          clienteNombre: s.clienteNombre,
          presupuesto: s.presupuesto,
          gastoAprobadoConIgv: s.gastoAprobadoConIgv,
          execPct,
          exceso: Math.max(0, s.gastoAprobadoConIgv - s.presupuesto),
          saldo: Math.max(0, s.presupuesto - s.gastoAprobadoConIgv),
          reqCount: s.reqIds.size,
          severity: execPct > 100 ? "EXCEDIDO" : "RIESGO",
        });
      }
    });
    budgetAlerts.sort((a, b) => b.execPct - a.execPct);

    // Ignore unused helper lint
    void pickAmount;

    return {
      totalSinIgv,
      totalConIgv,
      totalIgv: totalConIgv - totalSinIgv,
      totalDisplayed,
      reqCount: reqSet.size,
      ticketPromedio: reqSet.size > 0 ? totalDisplayed / reqSet.size : 0,
      topClient: clients[0] || null,
      topSupplier: suppliers[0] || null,
      clients,
      allSedesRanked,
      suppliers,
      categories,
      products,
      monthly,
      budgetAlerts,
      totalBudgetedSedesCount,
    };
  }, [filteredLines, filteredLinesBase, showWithIgv]);

  // Multi-supplier price comparison from current active tariffs
  const priceComparisons = useMemo(() => {
    const byProduct = new Map<number, any[]>();
    allTariffs.forEach((t) => {
      if (!byProduct.has(t.producto_id)) byProduct.set(t.producto_id, []);
      byProduct.get(t.producto_id)!.push(t);
    });

    const rows: any[] = [];
    byProduct.forEach((list) => {
      if (list.length < 2) return;
      const sorted = [...list].sort(
        (a, b) =>
          Number(showWithIgv ? a.precio_con_igv : a.precio_sin_igv) -
          Number(showWithIgv ? b.precio_con_igv : b.precio_sin_igv)
      );
      const minT = sorted[0];
      const maxT = sorted[sorted.length - 1];
      const minVal = Number(showWithIgv ? minT.precio_con_igv : minT.precio_sin_igv);
      const maxVal = Number(showWithIgv ? maxT.precio_con_igv : maxT.precio_sin_igv);
      const diffPct = minVal > 0 ? ((maxVal - minVal) / minVal) * 100 : 0;

      rows.push({
        productoId: minT.producto_id,
        sku: minT.productos?.sku || "—",
        productoNombre: minT.productos?.nombre || `Producto #${minT.producto_id}`,
        categoria: minT.productos?.categorias_producto?.nombre || "—",
        count: sorted.length,
        minSupplier: minT.proveedores?.razon_social || "—",
        minPrice: minVal,
        maxSupplier: maxT.proveedores?.razon_social || "—",
        maxPrice: maxVal,
        diffAmount: maxVal - minVal,
        diffPct,
      });
    });

    return rows.sort((a, b) => b.diffPct - a.diffPct);
  }, [allTariffs, showWithIgv]);

  // Auto-select first supplier when opening suppliers tab
  useEffect(() => {
    if (
      activeTab === "proveedores" &&
      analytics.suppliers.length > 0 &&
      (!selectedSupplierKey || !analytics.suppliers.some((s) => s.key === selectedSupplierKey))
    ) {
      setSelectedSupplierKey(analytics.suppliers[0].key);
    }
  }, [activeTab, analytics.suppliers, selectedSupplierKey]);

  const selectedSupplier =
    analytics.suppliers.find((s) => s.key === selectedSupplierKey) || null;

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Clientes y Sedes
    const cliRows: any[][] = [
      [
        "Cliente",
        "Sede",
        "Requerimientos",
        "Presupuesto Sede (S/)",
        "Gasto Sin IGV (S/)",
        "IGV (S/)",
        "Gasto Con IGV (S/)",
        "% Ejecución Presupuesto",
      ],
    ];
    analytics.clients.forEach((c) => {
      c.sedes.forEach((s) => {
        const execPct = s.presupuesto > 0 ? (s.totalConIgv / s.presupuesto) * 100 : 0;
        cliRows.push([
          c.clienteNombre,
          s.sedeNombre,
          s.reqCount,
          Number(s.presupuesto.toFixed(2)),
          Number(s.totalSinIgv.toFixed(2)),
          Number((s.totalConIgv - s.totalSinIgv).toFixed(2)),
          Number(s.totalConIgv.toFixed(2)),
          s.presupuesto > 0 ? `${execPct.toFixed(1)}%` : "Sin presupuesto",
        ]);
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cliRows), "Clientes_y_Sedes");

    // Sheet 2: Proveedores
    const supRows: any[][] = [
      [
        "Proveedor",
        "RUC",
        "Requerimientos",
        "Líneas",
        "Gasto Sin IGV (S/)",
        "IGV (S/)",
        "Gasto Con IGV (S/)",
        "% Participación",
      ],
    ];
    analytics.suppliers.forEach((s) => {
      supRows.push([
        s.proveedorNombre,
        s.proveedorRuc,
        s.reqCount,
        s.lineCount,
        Number(s.totalSinIgv.toFixed(2)),
        Number((s.totalConIgv - s.totalSinIgv).toFixed(2)),
        Number(s.totalConIgv.toFixed(2)),
        `${s.sharePct.toFixed(1)}%`,
      ]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(supRows), "Proveedores");

    // Sheet 3: Productos
    const prodRows: any[][] = [
      [
        "SKU",
        "Producto Maestro",
        "Categoría",
        "U.M.",
        "Cantidad Total",
        "Proveedores",
        "Gasto Sin IGV (S/)",
        "Gasto Con IGV (S/)",
        "% del Gasto",
      ],
    ];
    analytics.products.forEach((p) => {
      prodRows.push([
        p.sku,
        p.productoNombre,
        p.categoriaNombre,
        p.unidad,
        p.qty,
        p.supplierNames.join(", "),
        Number(p.totalSinIgv.toFixed(2)),
        Number(p.totalConIgv.toFixed(2)),
        `${p.sharePct.toFixed(1)}%`,
      ]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(prodRows), "Productos");

    // Sheet 4: Detalle
    const detRows: any[][] = [
      [
        "Fecha",
        "Código REQ",
        "Tipo",
        "Estado",
        "Empresa",
        "Cliente",
        "Sede",
        "Proveedor",
        "Categoría",
        "Producto Maestro",
        "Nombre en Proveedor",
        `Cantidad (${qtyBase})`,
        "P.U. Sin IGV",
        "P.U. Con IGV",
        "Subtotal Sin IGV",
        "Subtotal Con IGV",
      ],
    ];
    filteredLines
      .filter((l) => l.hasSnapshot)
      .forEach((l) => {
        detRows.push([
          l.fecha ? new Date(l.fecha).toLocaleDateString("es-PE") : "",
          l.reqCodigo,
          l.tipoSolicitud,
          l.estado,
          l.empresaNombre,
          l.clienteNombre,
          l.sedeNombre,
          l.proveedorNombre,
          l.categoriaNombre,
          l.productoNombre,
          l.nombreProveedor,
          l.qty,
          Number(l.unitSin.toFixed(2)),
          Number(l.unitCon.toFixed(2)),
          Number(l.subSin.toFixed(2)),
          Number(l.subCon.toFixed(2)),
        ]);
      });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detRows), "Detalle_Lineas");

    XLSX.writeFile(wb, `dashboard_gastos_360_${startDate}_a_${endDate}.xlsx`);
  };

  const applyPreset = (preset: "thisMonth" | "lastMonth" | "last3Months" | "thisYear") => {
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

    if (preset === "thisMonth") {
      const r = getMonthRange(0);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === "lastMonth") {
      const r = getMonthRange(-1);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === "last3Months") {
      const first = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      setStartDate(fmt(first));
      setEndDate(fmt(now));
    } else {
      setStartDate(`${now.getFullYear()}-01-01`);
      setEndDate(fmt(now));
    }
  };

  const maxMonthlyVal = Math.max(1, ...analytics.monthly.map((m) => m.displayed));

  return (
    <div className="flex flex-col h-full space-y-6 overflow-y-auto pr-1 pb-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">
            Dashboards / Control Financiero Logístico
          </span>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <Wallet className="w-8 h-8 text-emerald-600" />
            Dashboard de Gastos 360°
          </h1>
          <p className="text-sm text-slate-500 max-w-2xl">
            Monitorea cuánto gastas por cliente, sede (vs. presupuesto), proveedor y producto con
            precios históricos congelados a la fecha de cada requerimiento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* IGV Toggle */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold shadow-xs">
            <button
              type="button"
              onClick={() => setShowWithIgv(true)}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                showWithIgv ? "bg-emerald-600 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Con IGV
            </button>
            <button
              type="button"
              onClick={() => setShowWithIgv(false)}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                !showWithIgv ? "bg-emerald-600 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Sin IGV
            </button>
          </div>

          {/* Qty Base Toggle */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold shadow-xs">
            <button
              type="button"
              onClick={() => setQtyBase("aprobada")}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                qtyBase === "aprobada"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Cant. Aprobada
            </button>
            <button
              type="button"
              onClick={() => setQtyBase("entregada")}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                qtyBase === "entregada"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Cant. Entregada
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={analytics.reqCount === 0}
            className="inline-flex items-center gap-1.5 bg-emerald-600 text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Exportar Excel
          </button>

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 bg-white border border-slate-200 text-slate-700 px-3.5 py-2 rounded-lg text-xs font-bold hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Global Filters */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-500 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              Periodo:
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white font-semibold"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white font-semibold"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => applyPreset("thisMonth")}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              Este mes
            </button>
            <button
              type="button"
              onClick={() => applyPreset("lastMonth")}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              Mes anterior
            </button>
            <button
              type="button"
              onClick={() => applyPreset("last3Months")}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              Últimos 3 meses
            </button>
            <button
              type="button"
              onClick={() => applyPreset("thisYear")}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              Año actual
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
          <select
            value={filterEmpresa}
            onChange={(e) => {
              setFilterEmpresa(e.target.value);
              setFilterCliente("");
              setFilterSede("");
            }}
            className="px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="">Todas las Empresas</option>
            {filterOptions.empresas.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={filterCliente}
            onChange={(e) => {
              setFilterCliente(e.target.value);
              setFilterSede("");
            }}
            className="px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="">Todos los Clientes</option>
            {filterOptions.clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>

          <select
            value={filterSede}
            onChange={(e) => setFilterSede(e.target.value)}
            className="px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="">Todas las Sedes</option>
            {filterOptions.sedes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>

          <select
            value={filterProveedor}
            onChange={(e) => setFilterProveedor(e.target.value)}
            className="px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="">Todos los Proveedores</option>
            {filterOptions.proveedores.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={filterCategoria}
            onChange={(e) => setFilterCategoria(e.target.value)}
            className="px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="">Todas las Categorías</option>
            {filterOptions.categorias.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={filterTipo}
            onChange={(e) => setFilterTipo(e.target.value as any)}
            className="px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="all">Materiales + Uniformes</option>
            <option value="Materiales_y_EPP">Solo Materiales y EPP</option>
            <option value="Uniformes_Almacen">Solo Uniformes Almacén</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {uncostedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2.5 rounded-xl text-xs flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />
          <span>
            En el periodo seleccionado existen <strong>{uncostedCount}</strong> línea(s) de
            requerimientos antiguos sin tarifa histórica congelada; fueron excluidas del cálculo
            para no distorsionar los totales.
          </span>
        </div>
      )}

      {/* Executive KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Gasto Total ({showWithIgv ? "Con IGV" : "Sin IGV"})
          </span>
          <div className="text-2xl font-black text-emerald-700 font-mono">
            {formatCurrencyPEN(analytics.totalDisplayed)}
          </div>
          <div className="text-[11px] text-slate-500">
            {showWithIgv
              ? `Base: ${formatCurrencyPEN(analytics.totalSinIgv)} · IGV: ${formatCurrencyPEN(analytics.totalIgv)}`
              : `Con IGV: ${formatCurrencyPEN(analytics.totalConIgv)}`}
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Requerimientos Costeados
          </span>
          <div className="text-2xl font-black text-slate-900">{analytics.reqCount}</div>
          <div className="text-[11px] text-slate-500">
            Ticket promedio: <strong>{formatCurrencyPEN(analytics.ticketPromedio)}</strong>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Cliente con Mayor Gasto
          </span>
          <div
            className="text-base font-extrabold text-slate-900 truncate"
            title={analytics.topClient?.clienteNombre}
          >
            {analytics.topClient ? analytics.topClient.clienteNombre : "—"}
          </div>
          <div className="text-[11px] text-blue-700 font-bold">
            {analytics.topClient
              ? `${formatCurrencyPEN(analytics.topClient.displayed)} (${analytics.topClient.sharePct.toFixed(1)}%)`
              : "Sin datos"}
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Proveedor Principal
          </span>
          <div
            className="text-base font-extrabold text-slate-900 truncate"
            title={analytics.topSupplier?.proveedorNombre}
          >
            {analytics.topSupplier ? analytics.topSupplier.proveedorNombre : "—"}
          </div>
          <div className="text-[11px] text-indigo-700 font-bold">
            {analytics.topSupplier
              ? `${formatCurrencyPEN(analytics.topSupplier.displayed)} (${analytics.topSupplier.sharePct.toFixed(1)}%)`
              : "Sin datos"}
          </div>
        </div>
      </div>

      {/* Selector Principal: Gráficos y % vs Detallado */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
          <button
            type="button"
            onClick={() => setViewMode("visual")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-extrabold transition-all ${
              viewMode === "visual"
                ? "bg-white text-indigo-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <PieChart className="w-4 h-4" />
            Gráficos y %
            {analytics.budgetAlerts.filter((a) => a.severity === "EXCEDIDO").length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-black">
                {analytics.budgetAlerts.filter((a) => a.severity === "EXCEDIDO").length} alerta(s)
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewMode("detallado")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-extrabold transition-all ${
              viewMode === "detallado"
                ? "bg-white text-blue-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Table2 className="w-4 h-4" />
            Detallado (Tablas)
          </button>
        </div>

        <span className="text-[11px] text-slate-400 px-2">
          {viewMode === "visual"
            ? "Vista ejecutiva: alertas de presupuesto, participación % por proveedor, cliente/sede y categoría."
            : "Vista detallada: desglose completo por cliente, sede, proveedor, producto y comparativa de tarifas."}
        </span>
      </div>

      {viewMode === "visual" ? (
        <DashboardGastosVisual
          analytics={analytics}
          showWithIgv={showWithIgv}
          onJumpToDetailedSupplier={(supplierKey) => {
            setSelectedSupplierKey(supplierKey);
            setActiveTab("proveedores");
            setViewMode("detallado");
          }}
          onJumpToDetailedClients={() => {
            setActiveTab("clientes");
            setViewMode("detallado");
          }}
          onJumpToDetailedProducts={() => {
            setActiveTab("productos");
            setViewMode("detallado");
          }}
        />
      ) : (
        <>
      {/* Tabs Vista Detallada */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-1">
        <button
          type="button"
          onClick={() => setActiveTab("clientes")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-extrabold transition-colors ${
            activeTab === "clientes"
              ? "bg-white border border-b-white border-slate-200 text-blue-700 -mb-[5px]"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          <Building className="w-4 h-4" />
          Clientes y Sedes ({analytics.clients.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("proveedores")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-extrabold transition-colors ${
            activeTab === "proveedores"
              ? "bg-white border border-b-white border-slate-200 text-indigo-700 -mb-[5px]"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          <Building2 className="w-4 h-4" />
          Proveedores ({analytics.suppliers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("productos")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-extrabold transition-colors ${
            activeTab === "productos"
              ? "bg-white border border-b-white border-slate-200 text-emerald-700 -mb-[5px]"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          <Package className="w-4 h-4" />
          Productos y Variación de Precios ({analytics.products.length})
        </button>
      </div>

      {/* TAB 1: CLIENTES Y SEDES */}
      {activeTab === "clientes" && (
        <div className="space-y-6">
          {/* Monthly Trend Bar Strip */}
          {analytics.monthly.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Evolución Mensual del Gasto ({showWithIgv ? "Con IGV" : "Sin IGV"})
              </h3>
              <div className="space-y-2.5">
                {analytics.monthly.map((m) => (
                  <div key={m.month} className="flex items-center gap-3 text-xs">
                    <span className="font-mono font-bold text-slate-600 w-20 shrink-0">
                      {m.month}
                    </span>
                    <div className="flex-1 bg-slate-100 h-5 rounded-lg overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-600 to-emerald-500 rounded-lg transition-all"
                        style={{ width: `${Math.max(2, (m.displayed / maxMonthlyVal) * 100)}%` }}
                      />
                    </div>
                    <span className="font-mono font-extrabold text-slate-800 w-28 text-right shrink-0">
                      {formatCurrencyPEN(m.displayed)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Expandable Client -> Sedes Table */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            {analytics.clients.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                No hay gastos costeados en el periodo y filtros seleccionados.
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3.5">Cliente / Sede</th>
                    <th className="px-4 py-3.5 text-center">Requerimientos</th>
                    <th className="px-4 py-3.5 text-right">Presupuesto</th>
                    <th className="px-4 py-3.5 text-right">
                      Gasto ({showWithIgv ? "Con IGV" : "Sin IGV"})
                    </th>
                    <th className="px-4 py-3.5 w-48">Ejecución / Participación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.clients.map((c) => {
                    const isExpanded = !!expandedClients[c.clienteId];
                    const cliExecPct = c.totalBudget > 0 ? (c.totalConIgv / c.totalBudget) * 100 : 0;

                    return (
                      <React.Fragment key={c.clienteId}>
                        <tr
                          onClick={() =>
                            setExpandedClients((prev) => ({
                              ...prev,
                              [c.clienteId]: !prev[c.clienteId],
                            }))
                          }
                          className="hover:bg-blue-50/30 cursor-pointer font-semibold"
                        >
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-blue-600 shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <div>
                                <div className="font-extrabold text-slate-900">{c.clienteNombre}</div>
                                <div className="text-[10px] text-slate-400">
                                  {c.sedes.length} sede(s) con consumo · {c.sharePct.toFixed(1)}% del gasto total
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-center font-bold text-slate-700">
                            {c.reqCount}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-slate-600">
                            {c.totalBudget > 0 ? formatCurrencyPEN(c.totalBudget) : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-black text-slate-900">
                            {formatCurrencyPEN(c.displayed)}
                          </td>
                          <td className="px-4 py-3.5">
                            {c.totalBudget > 0 ? (
                              <div className="space-y-1">
                                <div className="flex justify-between text-[10px] font-bold">
                                  <span className="text-slate-400">vs. Presupuesto</span>
                                  <span
                                    className={
                                      cliExecPct > 100
                                        ? "text-red-600"
                                        : cliExecPct >= 80
                                        ? "text-amber-600"
                                        : "text-emerald-600"
                                    }
                                  >
                                    {cliExecPct.toFixed(1)}%
                                  </span>
                                </div>
                                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      cliExecPct > 100
                                        ? "bg-red-500"
                                        : cliExecPct >= 80
                                        ? "bg-amber-500"
                                        : "bg-emerald-500"
                                    }`}
                                    style={{ width: `${Math.min(100, cliExecPct)}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="text-[10px] text-slate-400 font-bold">
                                  {c.sharePct.toFixed(1)}% del total
                                </div>
                                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-blue-500 rounded-full"
                                    style={{ width: `${Math.min(100, c.sharePct)}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>

                        {isExpanded &&
                          c.sedes.map((s) => {
                            const execPct = s.presupuesto > 0 ? (s.totalConIgv / s.presupuesto) * 100 : 0;
                            const saldo = s.presupuesto - s.totalConIgv;
                            return (
                              <tr key={s.sedeId} className="bg-slate-50/70">
                                <td className="pl-12 pr-5 py-2.5 text-slate-700 font-semibold">
                                  ↳ {s.sedeNombre}
                                </td>
                                <td className="px-4 py-2.5 text-center text-slate-500">
                                  {s.reqCount}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                                  {s.presupuesto > 0 ? formatCurrencyPEN(s.presupuesto) : "Sin ppto."}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-800">
                                  {formatCurrencyPEN(s.displayed)}
                                </td>
                                <td className="px-4 py-2.5">
                                  {s.presupuesto > 0 ? (
                                    <div className="text-[10px]">
                                      <span
                                        className={`font-bold ${
                                          execPct > 100
                                            ? "text-red-600"
                                            : execPct >= 80
                                            ? "text-amber-600"
                                            : "text-emerald-600"
                                        }`}
                                      >
                                        {execPct.toFixed(1)}%
                                      </span>
                                      <span className="text-slate-400 ml-1.5">
                                        ({saldo >= 0 ? `Saldo ${formatCurrencyPEN(saldo)}` : `Exceso ${formatCurrencyPEN(Math.abs(saldo))}`})
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="text-[10px] text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PROVEEDORES */}
      {activeTab === "proveedores" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Ranked Suppliers */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/50">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Ranking de Compras por Proveedor
              </h3>
            </div>
            {analytics.suppliers.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                Sin compras costeables en este periodo.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                {analytics.suppliers.map((sup) => {
                  const isSelected = selectedSupplierKey === sup.key;
                  return (
                    <button
                      key={sup.key}
                      type="button"
                      onClick={() => setSelectedSupplierKey(sup.key)}
                      className={`w-full text-left px-5 py-3.5 transition-colors space-y-1.5 ${
                        isSelected ? "bg-indigo-50/70 border-l-4 border-indigo-600" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-slate-900">
                            {sup.proveedorNombre}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            RUC: {sup.proveedorRuc} · {sup.reqCount} pedido(s) · {sup.productsList.length} prod.
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-black text-indigo-700 font-mono">
                            {formatCurrencyPEN(sup.displayed)}
                          </div>
                          <div className="text-[10px] font-bold text-slate-400">
                            {sup.sharePct.toFixed(1)}%
                          </div>
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-600 rounded-full"
                          style={{ width: `${Math.min(100, sup.sharePct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Drilldown into selected supplier */}
          <div className="lg:col-span-7 space-y-4">
            {!selectedSupplier ? (
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-12 text-center text-slate-400 text-xs">
                Selecciona un proveedor a la izquierda para ver en qué productos y clientes se
                distribuyó el gasto.
              </div>
            ) : (
              <>
                <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-indigo-600 block">
                        Detalle de Productos Comprados
                      </span>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {selectedSupplier.proveedorNombre}
                      </h3>
                    </div>
                    <span className="text-sm font-black text-indigo-700 font-mono">
                      {formatCurrencyPEN(selectedSupplier.displayed)}
                    </span>
                  </div>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-bold uppercase text-slate-400">
                        <th className="px-4 py-2.5">Producto (Maestro / Proveedor)</th>
                        <th className="px-4 py-2.5 text-center">Cant.</th>
                        <th className="px-4 py-2.5 text-right">P.U. Prom.</th>
                        <th className="px-4 py-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedSupplier.productsList.map((p) => (
                        <tr key={p.productoId} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5">
                            <div className="font-bold text-slate-800">{p.productoNombre}</div>
                            {p.nombreProveedor && p.nombreProveedor !== p.productoNombre && (
                              <div className="text-[10px] text-indigo-600">
                                Nombre Prov: {p.nombreProveedor}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-center font-bold text-slate-700">
                            {p.qty}{" "}
                            <span className="text-[10px] font-mono text-slate-400">{p.unidad}</span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-600">
                            {formatCurrencyPEN(p.avgUnit)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-extrabold text-slate-900">
                            {formatCurrencyPEN(p.displayed)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Clients served by this supplier */}
                <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-3">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Clientes atendidos por {selectedSupplier.proveedorNombre}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {selectedSupplier.clientsList.map((cl, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50 rounded-xl border border-slate-100 text-xs"
                      >
                        <span className="font-bold text-slate-700 truncate pr-2">
                          {cl.clienteNombre}
                        </span>
                        <span className="font-mono font-extrabold text-indigo-700 shrink-0">
                          {formatCurrencyPEN(cl.displayed)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PRODUCTOS Y VARIACIÓN DE PRECIOS */}
      {activeTab === "productos" && (
        <div className="space-y-6">
          {/* Top Products Consolidated */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/50">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Top Productos Consolidados (Sumando todos los proveedores)
              </h3>
            </div>
            {analytics.products.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                Sin productos costeados en el periodo.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[380px]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 sticky top-0">
                      <th className="px-5 py-3">Producto Maestro</th>
                      <th className="px-4 py-3">Categoría</th>
                      <th className="px-4 py-3 text-center">Cant. Total</th>
                      <th className="px-4 py-3 text-right">P.U. Prom.</th>
                      <th className="px-4 py-3">Proveedores Usados</th>
                      <th className="px-5 py-3 text-right">Gasto Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.products.slice(0, 40).map((p) => (
                      <tr key={p.productoId} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-900">{p.productoNombre}</div>
                          <div className="text-[10px] font-mono text-slate-400">{p.sku}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{p.categoriaNombre}</td>
                        <td className="px-4 py-3 text-center font-bold text-slate-800">
                          {p.qty} <span className="text-[10px] text-slate-400">{p.unidad}</span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {formatCurrencyPEN(p.avgUnit)}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-500 max-w-[220px] truncate">
                          {p.supplierNames.join(", ")}
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-black text-emerald-700">
                          {formatCurrencyPEN(p.displayed)}
                          <span className="block text-[10px] font-semibold text-slate-400">
                            {p.sharePct.toFixed(1)}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Multi-Supplier Price Comparison */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/50">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Comparativa de Tarifas Vigentes (Mismo Producto, Varios Proveedores)
                </h3>
              </div>
              {priceComparisons.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Aún no hay productos vinculados a 2 o más proveedores para comparar brechas de
                  precio.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                  {priceComparisons.slice(0, 15).map((cmp) => (
                    <div key={cmp.productoId} className="px-5 py-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">{cmp.productoNombre}</span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold text-[10px]">
                          Brecha +{cmp.diffPct.toFixed(1)}% ({formatCurrencyPEN(cmp.diffAmount)})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-emerald-700 font-semibold">
                          Más económico: {cmp.minSupplier} ({formatCurrencyPEN(cmp.minPrice)})
                        </span>
                        <span className="text-red-600 font-semibold">
                          Más caro: {cmp.maxSupplier} ({formatCurrencyPEN(cmp.maxPrice)})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Price Hikes from auditoria_precios */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-red-600" />
                  Últimas Alzas de Precio Auditadas
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("navigate-to", { detail: { path: "/almacen/auditoria-precios" } })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  <History className="w-3.5 h-3.5" />
                  Ver auditoría completa
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              {recentHikes.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Sin alzas de precio registradas en la bitácora.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                  {recentHikes.map((h) => {
                    const prev = showWithIgv ? h.precio_con_igv_anterior : h.precio_sin_igv_anterior;
                    const curr = showWithIgv ? h.precio_con_igv_nuevo : h.precio_sin_igv_nuevo;
                    return (
                      <div key={h.id} className="px-5 py-3 text-xs flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 truncate">
                            {h.productos?.nombre || "Producto"}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {h.proveedores?.razon_social} ·{" "}
                            {new Date(h.creado_en).toLocaleDateString("es-PE")}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-[11px]">
                            <span className="text-slate-400 line-through mr-1">
                              {formatCurrencyPEN(prev)}
                            </span>
                            <strong className="text-slate-900">{formatCurrencyPEN(curr)}</strong>
                          </div>
                          <span className="inline-block px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-bold text-[10px]">
                            +{Number(h.variacion_porcentaje || 0).toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
