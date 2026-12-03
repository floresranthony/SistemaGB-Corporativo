import { supabase } from "./supabase";
import { DEFAULT_IGV_RATE, ProductoProveedor, roundTo } from "./pricingCore";

export * from "./pricingCore";

export interface UpsertTariffAuditParams {
  productoId: number;
  proveedorId: number;
  nombreProductoProveedor?: string | null;
  skuProveedor?: string | null;
  precioUnitario: number;
  incluyeIgv: boolean;
  tasaIgv?: number;
  esPreferido?: boolean;
  activo?: boolean;
  origen: "CATALOGO" | "EXCEL" | "APROBACION_REQUERIMIENTO";
  motivo?: string | null;
  usuarioId?: number | null;
  requerimientoId?: number | null;
}

export async function upsertProductSupplierWithAudit(
  params: UpsertTariffAuditParams
): Promise<ProductoProveedor> {
  const { data, error } = await supabase.rpc("upsert_producto_proveedor_con_auditoria", {
    p_producto_id: params.productoId,
    p_proveedor_id: params.proveedorId,
    p_nombre_producto_proveedor: params.nombreProductoProveedor ?? null,
    p_sku_proveedor: params.skuProveedor ?? null,
    p_precio_unitario: roundTo(params.precioUnitario, 4),
    p_incluye_igv: params.incluyeIgv,
    p_tasa_igv: params.tasaIgv ?? DEFAULT_IGV_RATE,
    p_es_preferido: params.esPreferido ?? false,
    p_activo: params.activo ?? true,
    p_origen: params.origen,
    p_motivo: params.motivo ?? null,
    p_usuario_id: params.usuarioId ?? null,
    p_requerimiento_id: params.requerimientoId ?? null,
  });

  if (error) {
    throw error;
  }

  return data as ProductoProveedor;
}

export async function learnClientSupplierRule(params: {
  clienteId: number;
  productoId: number;
  categoriaId?: number | null;
  proveedorId: number;
  scope: "PRODUCTO" | "CATEGORIA";
  usuarioId?: number | null;
}): Promise<void> {
  const nowIso = new Date().toISOString();

  if (params.scope === "CATEGORIA" && params.categoriaId) {
    const { error } = await supabase
      .from("cliente_categoria_proveedores")
      .upsert(
        {
          cliente_id: params.clienteId,
          categoria_id: params.categoriaId,
          proveedor_id: params.proveedorId,
          activo: true,
          actualizado_por_id: params.usuarioId ?? null,
          actualizado_en: nowIso,
        },
        { onConflict: "cliente_id,categoria_id" }
      );
    if (error) throw error;
    return;
  }

  const { error } = await supabase
    .from("cliente_producto_proveedores")
    .upsert(
      {
        cliente_id: params.clienteId,
        producto_id: params.productoId,
        proveedor_id: params.proveedorId,
        origen: "APRENDIDO",
        actualizado_por_id: params.usuarioId ?? null,
        actualizado_en: nowIso,
      },
      { onConflict: "cliente_id,producto_id" }
    );
  if (error) throw error;
}
