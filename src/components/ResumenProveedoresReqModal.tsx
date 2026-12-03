import React, { useMemo } from "react";
import * as XLSX from "xlsx";
import { Building2, Download, X } from "lucide-react";
import { formatCurrencyPEN } from "../utils/pricingUtils";

interface ResumenProveedoresReqModalProps {
  req: any;
  details: any[];
  onClose: () => void;
}

export function ResumenProveedoresReqModal({
  req,
  details,
  onClose,
}: ResumenProveedoresReqModalProps) {
  const groups = useMemo(() => {
    const map = new Map<
      string,
      {
        proveedorKey: string;
        proveedorNombre: string;
        proveedorRuc: string;
        items: any[];
        totalSinIgv: number;
        totalConIgv: number;
      }
    >();

    details.forEach((det) => {
      const qty =
        det.cantidad_aprobada !== undefined && det.cantidad_aprobada !== null
          ? Number(det.cantidad_aprobada)
          : Number(det.cantidad_solicitada || 0);
      if (qty <= 0) return;

      const provId = det.proveedor_id ? String(det.proveedor_id) : "SIN_PROVEEDOR";
      const provName = det.proveedores?.razon_social || "Sin proveedor asignado";
      const provRuc = det.proveedores?.ruc || "—";

      const pSin =
        det.precio_unitario_sin_igv != null
          ? Number(det.precio_unitario_sin_igv)
          : Number(det.productos?.precio_unitario || 0) / 1.18;
      const pCon =
        det.precio_unitario_con_igv != null
          ? Number(det.precio_unitario_con_igv)
          : Number(det.productos?.precio_unitario || 0);

      const subSin = qty * pSin;
      const subCon = qty * pCon;

      if (!map.has(provId)) {
        map.set(provId, {
          proveedorKey: provId,
          proveedorNombre: provName,
          proveedorRuc: provRuc,
          items: [],
          totalSinIgv: 0,
          totalConIgv: 0,
        });
      }

      const grp = map.get(provId)!;
      grp.items.push({
        sku: det.productos?.sku || "—",
        productoMaestro: det.productos?.nombre || "Producto",
        nombreProveedor: det.nombre_producto_proveedor || det.productos?.nombre || "Producto",
        unidad: det.productos?.unidades_medida?.codigo || "UND",
        cantidad: qty,
        incluyeIgv: det.incluye_igv !== false,
        precioOrigen:
          det.precio_unitario_origen != null
            ? Number(det.precio_unitario_origen)
            : Number(det.productos?.precio_unitario || 0),
        precioSinIgv: pSin,
        precioConIgv: pCon,
        subtotalSinIgv: subSin,
        subtotalConIgv: subCon,
        observacion: det.observacion || "",
      });
      grp.totalSinIgv += subSin;
      grp.totalConIgv += subCon;
    });

    return Array.from(map.values()).sort((a, b) => b.totalConIgv - a.totalConIgv);
  }, [details]);

  const grandTotalSin = groups.reduce((s, g) => s + g.totalSinIgv, 0);
  const grandTotalCon = groups.reduce((s, g) => s + g.totalConIgv, 0);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryHeaders = [
      "Requerimiento",
      "Cliente",
      "Sede",
      "Proveedor",
      "RUC",
      "Ítems",
      "Total Sin IGV (S/)",
      "IGV (S/)",
      "Total Con IGV (S/)",
    ];
    const summaryRows = groups.map((g) => [
      req.codigo,
      req.sedes?.clientes?.razon_social || "",
      req.sedes?.nombre || "",
      g.proveedorNombre,
      g.proveedorRuc,
      g.items.length,
      Number(g.totalSinIgv.toFixed(2)),
      Number((g.totalConIgv - g.totalSinIgv).toFixed(2)),
      Number(g.totalConIgv.toFixed(2)),
    ]);
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows]),
      "Resumen_Proveedores"
    );

    const detailHeaders = [
      "Proveedor",
      "RUC",
      "SKU Maestro",
      "Producto Maestro",
      "Nombre en Proveedor",
      "U.M.",
      "Cantidad",
      "Condición IGV",
      "P.U. Origen",
      "P.U. Sin IGV",
      "P.U. Con IGV",
      "Subtotal Sin IGV",
      "Subtotal Con IGV",
      "Observación",
    ];
    const detailRows: any[][] = [];
    groups.forEach((g) => {
      g.items.forEach((it) => {
        detailRows.push([
          g.proveedorNombre,
          g.proveedorRuc,
          it.sku,
          it.productoMaestro,
          it.nombreProveedor,
          it.unidad,
          it.cantidad,
          it.incluyeIgv ? "Incluye IGV" : "+ IGV",
          Number(it.precioOrigen.toFixed(2)),
          Number(it.precioSinIgv.toFixed(2)),
          Number(it.precioConIgv.toFixed(2)),
          Number(it.subtotalSinIgv.toFixed(2)),
          Number(it.subtotalConIgv.toFixed(2)),
          it.observacion,
        ]);
      });
    });
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]),
      "Detalle_Compras"
    );

    XLSX.writeFile(wb, `orden_proveedores_${req.codigo}.xlsx`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 block">
              Desglose de Compra por Proveedor
            </span>
            <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-indigo-600" />
              {req.codigo} · {req.sedes?.clientes?.razon_social} ({req.sedes?.nombre})
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700"
            >
              <Download className="w-4 h-4" />
              Exportar Excel OC
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {groups.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-400">
              No hay líneas aprobadas con cantidad mayor a cero.
            </div>
          ) : (
            groups.map((grp) => (
              <div
                key={grp.proveedorKey}
                className="border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-800">
                      {grp.proveedorNombre}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      RUC: {grp.proveedorRuc} · {grp.items.length} ítem(s)
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <span className="text-slate-500 mr-3">
                      Sin IGV: <strong>{formatCurrencyPEN(grp.totalSinIgv)}</strong>
                    </span>
                    <span className="text-indigo-700 font-extrabold text-sm">
                      Total c/IGV: {formatCurrencyPEN(grp.totalConIgv)}
                    </span>
                  </div>
                </div>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[10px] font-bold uppercase text-slate-400 bg-white">
                      <th className="px-4 py-2">Nombre para Proveedor</th>
                      <th className="px-4 py-2">Producto Maestro</th>
                      <th className="px-4 py-2 text-center">Cant.</th>
                      <th className="px-4 py-2 text-right">P.U. (c/IGV)</th>
                      <th className="px-4 py-2 text-right">Subtotal (c/IGV)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {grp.items.map((it, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50">
                        <td className="px-4 py-2.5 font-bold text-slate-800">
                          {it.nombreProveedor}
                          {it.observacion && (
                            <span className="block text-[10px] font-normal text-slate-400">
                              Obs: {it.observacion}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">
                          {it.productoMaestro}{" "}
                          <span className="font-mono text-[10px]">({it.unidad})</span>
                        </td>
                        <td className="px-4 py-2.5 text-center font-bold text-slate-800">
                          {it.cantidad}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-600">
                          {formatCurrencyPEN(it.precioConIgv)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-extrabold text-slate-900">
                          {formatCurrencyPEN(it.subtotalConIgv)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-500">
            Total en <strong>{groups.length}</strong> proveedor(es)
          </div>
          <div className="flex items-center gap-5 text-xs">
            <span>
              Base Sin IGV: <strong className="text-slate-800">{formatCurrencyPEN(grandTotalSin)}</strong>
            </span>
            <span>
              IGV (18%):{" "}
              <strong className="text-slate-700">
                {formatCurrencyPEN(grandTotalCon - grandTotalSin)}
              </strong>
            </span>
            <span className="text-sm font-black text-indigo-700">
              Total Con IGV: {formatCurrencyPEN(grandTotalCon)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
