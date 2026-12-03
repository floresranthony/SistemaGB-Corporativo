import React, { useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building,
  Building2,
  CheckCircle2,
  Layers,
  Package,
  PieChart,
  TrendingUp,
} from "lucide-react";
import { formatCurrencyPEN } from "../utils/pricingUtils";

const CHART_COLORS = [
  "#4f46e5", // indigo-600
  "#059669", // emerald-600
  "#0284c7", // sky-600
  "#d97706", // amber-600
  "#7c3aed", // violet-600
  "#e11d48", // rose-600
  "#0d9488", // teal-600
  "#ea580c", // orange-600
  "#64748b", // slate-500
];

interface DonutSlice {
  key: string;
  label: string;
  sublabel?: string;
  value: number;
  pct: number;
  color: string;
  extraText?: string;
}

function InteractiveDonutChart({
  slices,
  centerTitle,
  centerValue,
  centerSub,
  formatVal,
  onSelectSlice,
}: {
  slices: DonutSlice[];
  centerTitle: string;
  centerValue: string;
  centerSub?: string;
  formatVal: (v: number) => string;
  onSelectSlice?: (key: string) => void;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const activeSlice = slices.find((s) => s.key === hoveredKey) || null;

  const radius = 74;
  const strokeWidth = 26;
  const circumference = 2 * Math.PI * radius;

  let cumulativePct = 0;
  const segments = slices.map((slice) => {
    const startPct = cumulativePct;
    cumulativePct += slice.pct;
    const dashLength = Math.max(0, (slice.pct / 100) * circumference);
    const dashOffset = -((startPct / 100) * circumference);
    return {
      ...slice,
      dashLength,
      dashOffset,
    };
  });

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      {/* SVG Donut */}
      <div className="relative w-48 h-48 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
          <circle
            cx="100"
            cy="100"
            r={radius}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => {
            const isHovered = hoveredKey === seg.key;
            const isDimmed = hoveredKey !== null && !isHovered;
            return (
              <circle
                key={seg.key}
                cx="100"
                cy="100"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={`${seg.dashLength} ${circumference}`}
                strokeDashoffset={seg.dashOffset}
                className="transition-all duration-200 cursor-pointer"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => onSelectSlice?.(seg.key)}
              />
            );
          })}
        </svg>

        {/* Center Info */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pointer-events-none">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate max-w-[115px]">
            {activeSlice ? activeSlice.label : centerTitle}
          </span>
          <span className="text-base font-black text-slate-900 font-mono leading-tight mt-0.5">
            {activeSlice ? `${activeSlice.pct.toFixed(1)}%` : centerValue}
          </span>
          <span className="text-[10px] font-bold text-indigo-600 truncate max-w-[120px] mt-0.5">
            {activeSlice ? formatVal(activeSlice.value) : centerSub || ""}
          </span>
        </div>
      </div>

      {/* Interactive Legend */}
      <div className="flex-1 w-full space-y-1.5 max-h-56 overflow-y-auto pr-1">
        {slices.map((slice) => {
          const isHovered = hoveredKey === slice.key;
          return (
            <div
              key={slice.key}
              onMouseEnter={() => setHoveredKey(slice.key)}
              onMouseLeave={() => setHoveredKey(null)}
              onClick={() => onSelectSlice?.(slice.key)}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                onSelectSlice ? "cursor-pointer" : ""
              } ${isHovered ? "bg-slate-100" : "hover:bg-slate-50"}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 truncate">{slice.label}</div>
                  {slice.sublabel && (
                    <div className="text-[10px] text-slate-400 truncate">{slice.sublabel}</div>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono font-extrabold text-slate-900">
                  {formatVal(slice.value)}
                </div>
                <div className="text-[10px] font-bold text-indigo-600">
                  {slice.pct.toFixed(1)}%
                  {slice.extraText ? ` · ${slice.extraText}` : ""}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface BudgetAlertItem {
  sedeId: number;
  sedeNombre: string;
  clienteId: number;
  clienteNombre: string;
  presupuesto: number;
  gastoAprobadoConIgv: number;
  execPct: number;
  exceso: number;
  saldo: number;
  reqCount: number;
  severity: "EXCEDIDO" | "RIESGO";
}

interface DashboardGastosVisualProps {
  analytics: {
    totalDisplayed: number;
    totalConIgv: number;
    totalSinIgv: number;
    clients: any[];
    allSedesRanked: any[];
    suppliers: any[];
    categories: any[];
    products: any[];
    monthly: any[];
    budgetAlerts: BudgetAlertItem[];
    totalBudgetedSedesCount: number;
  };
  showWithIgv: boolean;
  onJumpToDetailedSupplier: (supplierKey: string) => void;
  onJumpToDetailedClients: () => void;
  onJumpToDetailedProducts: () => void;
}

export function DashboardGastosVisual({
  analytics,
  showWithIgv,
  onJumpToDetailedSupplier,
  onJumpToDetailedClients,
  onJumpToDetailedProducts,
}: DashboardGastosVisualProps) {
  const [supplierMetric, setSupplierMetric] = useState<"monto" | "unidades">("monto");
  const [entityMode, setEntityMode] = useState<"clientes" | "sedes">("clientes");
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  const exceededAlerts = useMemo(
    () => analytics.budgetAlerts.filter((a) => a.severity === "EXCEDIDO"),
    [analytics.budgetAlerts]
  );
  const warningAlerts = useMemo(
    () => analytics.budgetAlerts.filter((a) => a.severity === "RIESGO"),
    [analytics.budgetAlerts]
  );

  // Build Donut slices for Suppliers (Top 7 + Otros)
  const supplierSlices = useMemo<DonutSlice[]>(() => {
    const list = [...analytics.suppliers].sort((a, b) =>
      supplierMetric === "monto" ? b.displayed - a.displayed : b.totalUnits - a.totalUnits
    );
    const totalVal = list.reduce(
      (sum, s) => sum + (supplierMetric === "monto" ? s.displayed : s.totalUnits),
      0
    );
    if (totalVal <= 0) return [];

    const top = list.slice(0, 7);
    const rest = list.slice(7);

    const slices: DonutSlice[] = top.map((s, idx) => {
      const val = supplierMetric === "monto" ? s.displayed : s.totalUnits;
      return {
        key: s.key,
        label: s.proveedorNombre,
        sublabel: `${s.reqCount} pedido(s) · ${s.productsList.length} prod.`,
        value: val,
        pct: (val / totalVal) * 100,
        color: CHART_COLORS[idx % CHART_COLORS.length],
        extraText:
          supplierMetric === "monto"
            ? `${s.totalUnits} und.`
            : formatCurrencyPEN(s.displayed),
      };
    });

    if (rest.length > 0) {
      const restVal = rest.reduce(
        (sum, s) => sum + (supplierMetric === "monto" ? s.displayed : s.totalUnits),
        0
      );
      slices.push({
        key: "__OTROS__",
        label: `Otros (${rest.length} proveedores)`,
        value: restVal,
        pct: (restVal / totalVal) * 100,
        color: "#94a3b8",
      });
    }

    return slices;
  }, [analytics.suppliers, supplierMetric]);

  const totalSupplierUnits = useMemo(
    () => analytics.suppliers.reduce((sum, s) => sum + (s.totalUnits || 0), 0),
    [analytics.suppliers]
  );

  // Build Donut slices for Categories
  const categorySlices = useMemo<DonutSlice[]>(() => {
    const totalVal = analytics.categories.reduce((sum, c) => sum + c.displayed, 0);
    if (totalVal <= 0) return [];
    const top = analytics.categories.slice(0, 7);
    const rest = analytics.categories.slice(7);

    const slices: DonutSlice[] = top.map((c, idx) => ({
      key: c.categoriaNombre,
      label: c.categoriaNombre,
      sublabel: `${c.qty} und. · ${c.lineCount} líneas`,
      value: c.displayed,
      pct: (c.displayed / totalVal) * 100,
      color: CHART_COLORS[(idx + 1) % CHART_COLORS.length],
    }));

    if (rest.length > 0) {
      const restVal = rest.reduce((sum, c) => sum + c.displayed, 0);
      slices.push({
        key: "__OTRAS_CAT__",
        label: `Otras categorías (${rest.length})`,
        value: restVal,
        pct: (restVal / totalVal) * 100,
        color: "#94a3b8",
      });
    }
    return slices;
  }, [analytics.categories]);

  // Entities bar ranking (Clients vs Sedes)
  const rankingBars = useMemo(() => {
    if (entityMode === "clientes") {
      const list = analytics.clients.slice(0, 10);
      const maxVal = Math.max(1, ...list.map((c) => c.displayed));
      return list.map((c) => {
        const execPct = c.totalBudget > 0 ? (c.totalConIgv / c.totalBudget) * 100 : null;
        return {
          key: `cli-${c.clienteId}`,
          title: c.clienteNombre,
          subtitle: `${c.sedes.length} sede(s) · ${c.reqCount} pedido(s)`,
          value: c.displayed,
          sharePct: c.sharePct,
          barPct: (c.displayed / maxVal) * 100,
          presupuesto: c.totalBudget,
          execPct,
        };
      });
    } else {
      const list = analytics.allSedesRanked.slice(0, 10);
      const maxVal = Math.max(1, ...list.map((s) => s.displayed));
      return list.map((s) => ({
        key: `sede-${s.sedeId}`,
        title: s.sedeNombre,
        subtitle: `${s.clienteNombre} · ${s.reqCount} pedido(s)`,
        value: s.displayed,
        sharePct: s.sharePct,
        barPct: (s.displayed / maxVal) * 100,
        presupuesto: s.presupuesto,
        execPct: s.presupuesto > 0 ? s.execPct : null,
      }));
    }
  }, [analytics.clients, analytics.allSedesRanked, entityMode]);

  const maxMonthlyVal = Math.max(1, ...analytics.monthly.map((m) => m.displayed));
  const topProducts = analytics.products.slice(0, 5);
  const maxProdVal = Math.max(1, ...topProducts.map((p) => p.displayed));

  if (analytics.totalDisplayed <= 0 && analytics.budgetAlerts.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-14 text-center space-y-2">
        <PieChart className="w-10 h-10 text-slate-300 mx-auto" />
        <p className="text-sm font-bold text-slate-600">
          Sin gastos costeados en el periodo seleccionado
        </p>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Prueba cambiando el rango de fechas (por ejemplo, "Mes anterior" o "Últimos 3 meses")
          o aprueba requerimientos con tarifa asignada para ver los gráficos.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. PANEL DE ALERTAS DE PRESUPUESTO (APROBADOS) */}
      {exceededAlerts.length > 0 || warningAlerts.length > 0 ? (
        <div
          className={`rounded-2xl border p-5 space-y-4 shadow-sm ${
            exceededAlerts.length > 0
              ? "bg-red-50/70 border-red-200"
              : "bg-amber-50/70 border-amber-200"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-xl ${
                  exceededAlerts.length > 0
                    ? "bg-red-100 text-red-700"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                {exceededAlerts.length > 0 ? (
                  <AlertOctagon className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
              </div>
              <div>
                <h3
                  className={`text-sm font-extrabold ${
                    exceededAlerts.length > 0 ? "text-red-900" : "text-amber-900"
                  }`}
                >
                  Alertas de Presupuesto en Pedidos Aprobados
                </h3>
                <p
                  className={`text-xs ${
                    exceededAlerts.length > 0 ? "text-red-700" : "text-amber-800"
                  }`}
                >
                  {exceededAlerts.length > 0 && (
                    <strong>{exceededAlerts.length} sede(s) ya superaron su presupuesto</strong>
                  )}
                  {exceededAlerts.length > 0 && warningAlerts.length > 0 && " · "}
                  {warningAlerts.length > 0 && (
                    <span>{warningAlerts.length} sede(s) están por encima del 85%</span>
                  )}
                  {" (comparado sobre gasto aprobado con IGV)."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onJumpToDetailedClients}
              className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50 self-start sm:self-auto"
            >
              Ver detalle por sede
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {[...exceededAlerts, ...warningAlerts].slice(0, 6).map((al) => {
              const isOver = al.severity === "EXCEDIDO";
              return (
                <div
                  key={al.sedeId}
                  className={`bg-white rounded-xl border p-3.5 space-y-2 shadow-xs ${
                    isOver ? "border-red-200" : "border-amber-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {al.sedeNombre}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 truncate">
                        {al.clienteNombre} · {al.reqCount} pedido(s)
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        isOver
                          ? "bg-red-100 text-red-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {al.execPct.toFixed(0)}% {isOver ? "Excedido" : "En riesgo"}
                    </span>
                  </div>

                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isOver ? "bg-red-500" : "bg-amber-500"}`}
                      style={{ width: `${Math.min(100, al.execPct)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">
                      Ppto: <strong className="text-slate-700">{formatCurrencyPEN(al.presupuesto)}</strong>
                    </span>
                    <span className="font-mono font-extrabold text-slate-900">
                      Gasto: {formatCurrencyPEN(al.gastoAprobadoConIgv)}
                    </span>
                  </div>

                  <div
                    className={`text-[10px] font-bold ${
                      isOver ? "text-red-600" : "text-amber-700"
                    }`}
                  >
                    {isOver
                      ? `Sobrepaso: +${formatCurrencyPEN(al.exceso)}`
                      : `Saldo disponible: ${formatCurrencyPEN(al.saldo)}`}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : analytics.totalBudgetedSedesCount > 0 ? (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl px-5 py-3.5 flex items-center gap-3 text-xs text-emerald-800">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>
            <strong>Presupuestos bajo control:</strong> Ninguna de las{" "}
            <strong>{analytics.totalBudgetedSedesCount}</strong> sede(s) con presupuesto configurado
            supera el 85% de ejecución en pedidos aprobados durante este periodo.
          </span>
        </div>
      ) : null}

      {/* 2. FILA PRINCIPAL: DONA PROVEEDORES + BARRAS CLIENTES / SEDES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Dona Proveedores */}
        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 block">
                Distribución de Abastecimiento
              </span>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-indigo-600" />
                Participación por Proveedor (%)
              </h3>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setSupplierMetric("monto")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  supplierMetric === "monto"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                Por Monto (S/)
              </button>
              <button
                type="button"
                onClick={() => setSupplierMetric("unidades")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  supplierMetric === "unidades"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                Por Unidades
              </button>
            </div>
          </div>

          {supplierSlices.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Sin datos de proveedores en este periodo.
            </div>
          ) : (
            <InteractiveDonutChart
              slices={supplierSlices}
              centerTitle={supplierMetric === "monto" ? "Total Compras" : "Total Unidades"}
              centerValue={
                supplierMetric === "monto"
                  ? formatCurrencyPEN(analytics.totalDisplayed, 0)
                  : `${totalSupplierUnits.toLocaleString("es-PE")}`
              }
              centerSub={`${analytics.suppliers.length} proveedor(es)`}
              formatVal={(v) =>
                supplierMetric === "monto"
                  ? formatCurrencyPEN(v)
                  : `${v.toLocaleString("es-PE")} und.`
              }
              onSelectSlice={(key) => {
                if (key !== "__OTROS__") onJumpToDetailedSupplier(key);
              }}
            />
          )}
          <p className="text-[10px] text-slate-400 pt-1">
            Pasa el mouse por la dona para ver el % exacto o haz clic en un proveedor para abrir su
            detalle de productos.
          </p>
        </div>

        {/* Barras Horizontales Clientes / Sedes */}
        <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block">
                Concentración de Gasto ({showWithIgv ? "Con IGV" : "Sin IGV"})
              </span>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Building className="w-4 h-4 text-blue-600" />
                Ranking de Gasto por {entityMode === "clientes" ? "Clientes" : "Sedes"}
              </h3>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setEntityMode("clientes")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  entityMode === "clientes"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                Por Clientes
              </button>
              <button
                type="button"
                onClick={() => setEntityMode("sedes")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  entityMode === "sedes"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                Por Sedes
              </button>
            </div>
          </div>

          {rankingBars.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Sin gastos registrados para graficar.
            </div>
          ) : (
            <div className="space-y-3 max-h-[290px] overflow-y-auto pr-1">
              {rankingBars.map((item, idx) => {
                const isOver = item.execPct !== null && item.execPct > 100;
                const isWarn = item.execPct !== null && item.execPct >= 85 && item.execPct <= 100;

                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-500 font-bold text-[10px] inline-flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 truncate">{item.title}</div>
                          <div className="text-[10px] text-slate-400 truncate">{item.subtitle}</div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-extrabold text-slate-900">
                          {formatCurrencyPEN(item.value)}
                        </div>
                        <div className="flex items-center justify-end gap-1.5 text-[10px]">
                          <span className="font-bold text-blue-600">
                            {item.sharePct.toFixed(1)}% del total
                          </span>
                          {item.execPct !== null && (
                            <span
                              className={`px-1.5 py-0.2 rounded font-bold ${
                                isOver
                                  ? "bg-red-100 text-red-700"
                                  : isWarn
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {item.execPct.toFixed(0)}% ppto.
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isOver
                            ? "bg-gradient-to-r from-red-500 to-rose-600"
                            : isWarn
                            ? "bg-gradient-to-r from-amber-400 to-orange-500"
                            : "bg-gradient-to-r from-blue-600 to-indigo-500"
                        }`}
                        style={{ width: `${Math.max(3, item.barPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 3. FILA SECUNDARIA: DONA CATEGORÍAS + COLUMNAS EVOLUCIÓN MENSUAL */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Dona por Categoría */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">
              Mezcla de Insumos y Materiales
            </span>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-600" />
              Gasto por Categoría (%)
            </h3>
          </div>

          {categorySlices.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">Sin datos por categoría.</div>
          ) : (
            <InteractiveDonutChart
              slices={categorySlices}
              centerTitle="Categorías"
              centerValue={`${analytics.categories.length}`}
              centerSub={formatCurrencyPEN(analytics.totalDisplayed, 0)}
              formatVal={(v) => formatCurrencyPEN(v)}
            />
          )}
        </div>

        {/* Gráfico de Columnas Verticales - Evolución Mensual */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600 block">
                Tendencia Histórica ({showWithIgv ? "Con IGV" : "Sin IGV"})
              </span>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-sky-600" />
                Evolución Mensual de Gastos
              </h3>
            </div>
            {analytics.monthly.length >= 2 && (() => {
              const prev = analytics.monthly[analytics.monthly.length - 2].displayed;
              const curr = analytics.monthly[analytics.monthly.length - 1].displayed;
              const deltaPct = prev > 0 ? ((curr - prev) / prev) * 100 : 0;
              return (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    deltaPct > 0
                      ? "bg-red-50 text-red-700"
                      : deltaPct < 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  {deltaPct > 0 ? "+" : ""}
                  {deltaPct.toFixed(1)}% vs mes ant.
                </span>
              );
            })()}
          </div>

          {analytics.monthly.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Sin periodos mensuales para graficar.
            </div>
          ) : (
            <div className="flex-1 flex items-end gap-3 sm:gap-5 pt-6 pb-2 px-2 min-h-[220px] overflow-x-auto">
              {analytics.monthly.map((m) => {
                const heightPct = Math.max(8, (m.displayed / maxMonthlyVal) * 100);
                const share =
                  analytics.totalDisplayed > 0
                    ? (m.displayed / analytics.totalDisplayed) * 100
                    : 0;
                const isHov = hoveredMonth === m.month;

                return (
                  <div
                    key={m.month}
                    onMouseEnter={() => setHoveredMonth(m.month)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    className="flex-1 min-w-[68px] flex flex-col items-center gap-1.5 h-full justify-end"
                  >
                    <div className="text-center space-y-0.5">
                      <div className="text-[11px] font-mono font-extrabold text-slate-800 whitespace-nowrap">
                        {formatCurrencyPEN(m.displayed, 0)}
                      </div>
                      <div className="text-[9px] font-bold text-sky-600">{share.toFixed(1)}%</div>
                    </div>
                    <div className="w-full max-w-[54px] h-36 bg-slate-100/80 rounded-t-xl flex items-end overflow-hidden p-0.5">
                      <div
                        className={`w-full rounded-t-lg transition-all duration-300 ${
                          isHov
                            ? "bg-gradient-to-t from-indigo-600 to-sky-400"
                            : "bg-gradient-to-t from-blue-600 to-emerald-400"
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-mono font-bold text-slate-600">
                      {m.month}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 4. TOP 5 PRODUCTOS CON MAYOR GASTO */}
      {topProducts.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 block">
                Productos de Mayor Impacto Económico
              </span>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-amber-600" />
                Top 5 Productos por Gasto Consolidado (%)
              </h3>
            </div>
            <button
              type="button"
              onClick={onJumpToDetailedProducts}
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
            >
              Ver todos y comparativa
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {topProducts.map((p, idx) => (
              <div
                key={p.productoId}
                className="bg-slate-50/70 border border-slate-100 rounded-xl p-3.5 flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                      #{idx + 1}
                    </span>
                    <span className="text-[11px] font-black text-emerald-700">
                      {p.sharePct.toFixed(1)}%
                    </span>
                  </div>
                  <div
                    className="text-xs font-extrabold text-slate-800 line-clamp-2"
                    title={p.productoNombre}
                  >
                    {p.productoNombre}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {p.qty} {p.unidad} · {p.supplierCount} prov.
                  </div>
                </div>

                <div className="space-y-1 pt-1">
                  <div className="text-sm font-mono font-black text-slate-900">
                    {formatCurrencyPEN(p.displayed)}
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full"
                      style={{ width: `${Math.max(8, (p.displayed / maxProdVal) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
